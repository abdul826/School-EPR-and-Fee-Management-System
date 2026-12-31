import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AppError, Errors } from '../lib/errors.js';
import { isValidSlug, normalizeSlug, tenantDbNameFor } from '../tenancy/slug.js';

const BCRYPT_COST = 12;

const onboardSchema = z.object({
  slug: z
    .string()
    .transform(normalizeSlug)
    .refine(isValidSlug, 'Slug must be 3-30 chars: lowercase letters, digits, hyphens (not reserved)'),
  name: z.string().trim().min(2).max(150),
  contact: z
    .object({
      name: z.string().trim().max(120).optional(),
      email: z.email().optional(),
      phone: z.string().trim().max(20).optional(),
    })
    .default({}),
  admin: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.email().transform((e) => e.toLowerCase()),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(128)
      .regex(/[A-Za-z]/, 'Password must contain a letter')
      .regex(/[0-9]/, 'Password must contain a digit'),
  }),
  actor: z.string().trim().min(1).max(120),
});

async function databaseHasData(connection, dbName) {
  const collections = await connection.getClient().db(dbName).listCollections({}, { nameOnly: true }).toArray();
  return collections.length > 0;
}

/**
 * Provisions a new school: platform record → dedicated DB + indexes →
 * default settings + first SCHOOL_SUPER_ADMIN (one transaction) → ACTIVE.
 * Any failure rolls back the platform record and the new database.
 */
export async function onboardSchool(ctx, input) {
  const parsed = onboardSchema.safeParse(input);
  if (!parsed.success) {
    throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  const { slug, name, contact, admin, actor } = parsed.data;
  const { School, PlatformAuditLog } = ctx.platformModels;
  const dbName = tenantDbNameFor(slug, ctx.config.mongo.tenantDbPrefix);

  if (await School.exists({ $or: [{ slug }, { dbName }] })) {
    throw Errors.conflict('A school with this slug already exists');
  }
  if (await databaseHasData(ctx.platformConnection, dbName)) {
    throw new AppError(409, 'TENANT_DB_EXISTS', `Database ${dbName} already contains data; refusing to adopt it`);
  }

  const school = await School.create({ slug, name, dbName, contact, status: 'PROVISIONING', onboardedBy: actor });
  const tenant = ctx.connections.getContext(school);

  try {
    await ctx.connections.syncIndexes(tenant);
    const passwordHash = await bcrypt.hash(admin.password, BCRYPT_COST);
    const { SchoolSettings, User, AuditLog } = tenant.models;

    let adminUser;
    const session = await ctx.platformConnection.startSession();
    try {
      await session.withTransaction(async () => {
        await SchoolSettings.create([{ branding: { name, email: contact.email, phone: contact.phone } }], { session });
        [adminUser] = await User.create(
          [{ fullName: admin.fullName, email: admin.email, passwordHash, role: 'SCHOOL_SUPER_ADMIN', mustChangePassword: true }],
          { session }
        );
        await AuditLog.create(
          [{ action: 'SCHOOL_ONBOARDED', actorRole: 'PLATFORM', metadata: { actor, slug } }],
          { session }
        );
      });
    } finally {
      await session.endSession();
    }

    school.status = 'ACTIVE';
    school.activatedAt = new Date();
    await school.save();
    await PlatformAuditLog.create({ actor, action: 'SCHOOL_ONBOARDED', tenantId: school._id, metadata: { slug, dbName } });
    ctx.directory.invalidate(slug);

    return { school: school.toObject(), adminUserId: String(adminUser._id) };
  } catch (err) {
    ctx.connections.evict(school._id);
    await tenant.db.dropDatabase().catch(() => {});
    await School.deleteOne({ _id: school._id }).catch(() => {});
    throw err;
  }
}

const statusSchema = z.object({
  schoolId: z.string().regex(/^[a-f0-9]{24}$/),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
  reason: z.string().trim().max(500).optional(),
  actor: z.string().trim().min(1).max(120),
});

export async function setSchoolStatus(ctx, input) {
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) {
    throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  const { schoolId, status, reason, actor } = parsed.data;
  const { School, PlatformAuditLog } = ctx.platformModels;

  const school = await School.findById(schoolId);
  if (!school) throw Errors.tenantNotFound();
  if (school.status === 'PROVISIONING') throw Errors.conflict('School is still provisioning');

  const previous = school.status;
  school.status = status;
  school.suspendedReason = status === 'SUSPENDED' ? reason : undefined;
  await school.save();

  ctx.directory.invalidate(school.slug);
  if (status !== 'ACTIVE') ctx.connections.evict(school._id);
  await PlatformAuditLog.create({ actor, action: 'SCHOOL_STATUS_CHANGED', tenantId: school._id, metadata: { previous, status, reason } });

  return school.toObject();
}
