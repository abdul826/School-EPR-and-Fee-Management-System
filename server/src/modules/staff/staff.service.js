import { z } from 'zod';
import { Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { OBJECT_ID_PATTERN, parseWith } from '../../lib/validate.js';
import { withTransaction } from '../../lib/transaction.js';
import { generateTemporaryPassword, hashPassword, strongPasswordSchema } from '../../lib/password.js';
import { escapeRegex, keyOf, optionalEmail, optionalGender, optionalIsoDate, optionalMobile, optionalPaise, optionalText, requiredText } from '../../lib/fields.js';
import { nextSequence } from '../../db/tenant/models/Counter.js';
import { STAFF_TYPES } from '../../db/tenant/models/Staff.js';
import { revokeAllUserSessions } from '../auth/auth.service.js';

const isDuplicate = (err) => err?.code === 11000;

const baseFields = {
  fullName: requiredText(120, 'Enter the full name'),
  designation: optionalText(80),
  phone: optionalMobile,
  email: optionalEmail,
  gender: optionalGender,
  joiningDate: optionalIsoDate,
  address: optionalText(300),
  monthlySalaryPaise: optionalPaise,
};
const OPTIONAL_KEYS = ['designation', 'phone', 'email', 'gender', 'joiningDate', 'address', 'monthlySalaryPaise'];

const createSchema = z.object({ ...baseFields, staffType: z.enum(STAFF_TYPES), employeeCode: optionalText(30) });
const updateSchema = z.object({
  ...baseFields,
  fullName: baseFields.fullName.optional(),
  staffType: z.enum(STAFF_TYPES).optional(),
  employeeCode: optionalText(30),
  isActive: z.boolean().optional(),
});
const listSchema = z.object({
  staffType: z.enum(STAFF_TYPES).optional(),
  q: z.string().trim().max(100).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
});
const accessSchema = z.object({ password: strongPasswordSchema.optional() });

export function staffView(s, user) {
  return {
    id: String(s._id),
    employeeCode: s.employeeCode,
    fullName: s.fullName,
    staffType: s.staffType,
    designation: s.designation ?? null,
    phone: s.phone ?? null,
    email: s.email ?? null,
    gender: s.gender ?? null,
    joiningDate: s.joiningDate ?? null,
    address: s.address ?? null,
    monthlySalaryPaise: s.monthlySalaryPaise ?? null,
    isActive: Boolean(s.isActive),
    access: user
      ? { hasLogin: true, isActive: Boolean(user.isActive), mustChangePassword: Boolean(user.mustChangePassword), lastLoginAt: user.lastLoginAt ?? null }
      : { hasLogin: false, isActive: false, mustChangePassword: false, lastLoginAt: null },
  };
}

function audit(tenant, actor, meta, action, entityId, metadata) {
  return auditTenant(tenant, meta, { action, actorId: actor.userId, actorRole: actor.role, entityType: 'Staff', entityId, metadata });
}

async function loadStaff(tenant, id) {
  if (!OBJECT_ID_PATTERN.test(String(id))) throw Errors.notFound('Staff member not found');
  const staff = await tenant.models.Staff.findById(id).lean();
  if (!staff) throw Errors.notFound('Staff member not found');
  return staff;
}

export async function getStaff(tenant, id) {
  const staff = await loadStaff(tenant, id);
  const user = staff.userId ? await tenant.models.User.findById(staff.userId).lean() : null;
  return staffView(staff, user);
}

export async function listStaff(tenant, query) {
  const { staffType, q, includeInactive } = parseWith(listSchema, query);
  const filter = {};
  if (staffType) filter.staffType = staffType;
  if (includeInactive !== 'true') filter.isActive = true;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ fullName: pattern }, { employeeCode: pattern }, { designation: pattern }];
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 4) filter.$or.push({ phone: new RegExp(escapeRegex(digits)) });
  }
  const staff = await tenant.models.Staff.find(filter).sort({ fullName: 1 }).limit(1000).lean();
  const userIds = staff.map((s) => s.userId).filter(Boolean);
  const users = new Map((await tenant.models.User.find({ _id: { $in: userIds } }).lean()).map((u) => [String(u._id), u]));
  return staff.map((s) => staffView(s, s.userId ? users.get(String(s.userId)) : null));
}

export async function createStaff(ctx, tenant, actor, input, meta) {
  const data = parseWith(createSchema, input);
  const employeeCode = data.employeeCode ?? `EMP-${String(await nextSequence(tenant, 'staff')).padStart(4, '0')}`;
  let staff;
  try {
    staff = await tenant.models.Staff.create({ ...data, employeeCode, employeeCodeKey: keyOf(employeeCode), createdBy: actor.userId });
  } catch (err) {
    if (isDuplicate(err)) throw Errors.conflict(`Employee code ${employeeCode} is already used`);
    throw err;
  }
  await audit(tenant, actor, meta, 'STAFF_CREATED', staff._id, { fullName: staff.fullName, staffType: staff.staffType, employeeCode });
  return staffView(staff.toObject(), null);
}

/** Updates a staff record; a teacher's login follows the name, contact details and active state. */
export async function updateStaff(ctx, tenant, actor, id, input, meta) {
  const raw = input ?? {};
  const data = parseWith(updateSchema, raw);
  const staff = await loadStaff(tenant, id);
  const { Staff, User } = tenant.models;

  const $set = {};
  const $unset = {};
  for (const key of ['fullName', 'staffType', 'isActive', 'employeeCode', ...OPTIONAL_KEYS]) {
    if (!(key in raw)) continue;
    if (data[key] !== undefined) $set[key] = data[key];
    else if (OPTIONAL_KEYS.includes(key)) $unset[key] = 1;
  }
  if ($set.employeeCode) $set.employeeCodeKey = keyOf($set.employeeCode);
  if (!Object.keys($set).length && !Object.keys($unset).length) throw Errors.validation([{ path: '', message: 'Nothing to update' }]);

  const user = staff.userId ? await User.findById(staff.userId).lean() : null;
  const nextPhone = 'phone' in raw ? data.phone : staff.phone;
  const nextEmail = 'email' in raw ? data.email : staff.email;
  if (user && !nextPhone && !nextEmail) throw Errors.validation([{ path: 'phone', message: 'A teacher with a login needs a mobile number or email' }]);
  if ($set.staffType === 'NON_TEACHING' && user?.isActive) throw Errors.conflict('Remove the login before changing this teacher to non-teaching staff');

  const deactivating = raw.isActive === false && staff.isActive;
  let updated;
  try {
    updated = await withTransaction(ctx, async (session) => {
      const doc = await Staff.findOneAndUpdate({ _id: staff._id }, { $set, $unset }, { returnDocument: 'after', session }).lean();
      if (user) {
        const userSet = { fullName: doc.fullName };
        const userUnset = {};
        if ('phone' in raw) {
          if (doc.phone) userSet.phone = doc.phone;
          else userUnset.phone = 1;
        }
        if ('email' in raw) {
          if (doc.email) userSet.email = doc.email;
          else userUnset.email = 1;
        }
        const update = { $set: userSet, $unset: userUnset };
        if (deactivating) {
          userSet.isActive = false;
          update.$inc = { sessionVersion: 1 };
        }
        await User.updateOne({ _id: user._id }, update, { session });
      }
      return doc;
    });
  } catch (err) {
    if (isDuplicate(err)) throw Errors.conflict('This employee code, mobile number or email is already used by another record');
    throw err;
  }
  if (user && deactivating) await revokeAllUserSessions(ctx, tenant, user._id, 'STAFF_DEACTIVATED');

  await audit(tenant, actor, meta, 'STAFF_UPDATED', staff._id, { changed: Object.keys({ ...$set, ...$unset }).filter((k) => k !== 'employeeCodeKey') });
  return getStaff(tenant, updated._id);
}

/**
 * Give Access for teachers (FR-005 / FR-028): creates — or re-issues — a TEACHER login
 * on the teacher's mobile number / email. Always `mustChangePassword` (Q-03).
 */
export async function grantTeacherAccess(ctx, tenant, actor, id, input, meta) {
  const { password } = parseWith(accessSchema, input);
  const staff = await loadStaff(tenant, id);
  if (staff.staffType !== 'TEACHING') throw Errors.conflict('Only teaching staff can be given a login');
  if (!staff.isActive) throw Errors.conflict('Reactivate this teacher before giving access');
  if (!staff.phone && !staff.email) throw Errors.validation([{ path: 'phone', message: 'Add a mobile number or email first' }]);

  const { Staff, User } = tenant.models;
  const temporaryPassword = password ? null : generateTemporaryPassword();
  const passwordHash = await hashPassword(password ?? temporaryPassword, ctx.config.auth.bcryptCost);
  const existing = staff.userId ? await User.findById(staff.userId).lean() : null;

  let userId;
  try {
    userId = await withTransaction(ctx, async (session) => {
      if (existing) {
        await User.updateOne(
          { _id: existing._id },
          {
            $set: { passwordHash, mustChangePassword: true, isActive: true, failedLogins: 0, passwordChangedAt: new Date(), fullName: staff.fullName },
            $unset: { lockedUntil: 1 },
            $inc: { sessionVersion: 1 },
          },
          { session }
        );
        return existing._id;
      }
      const [user] = await User.create(
        [{ fullName: staff.fullName, phone: staff.phone, email: staff.email, role: 'TEACHER', passwordHash, mustChangePassword: true, staffId: staff._id, createdBy: actor.userId }],
        { session }
      );
      await Staff.updateOne({ _id: staff._id }, { $set: { userId: user._id } }, { session });
      return user._id;
    });
  } catch (err) {
    if (isDuplicate(err)) throw Errors.conflict('Another login already uses this mobile number or email');
    throw err;
  }
  if (existing) await revokeAllUserSessions(ctx, tenant, existing._id, 'PASSWORD_RESET');

  await audit(tenant, actor, meta, existing ? 'TEACHER_ACCESS_RESET' : 'TEACHER_ACCESS_GRANTED', staff._id, { userId: String(userId) });
  return { staff: await getStaff(tenant, staff._id), temporaryPassword };
}

export async function revokeTeacherAccess(ctx, tenant, actor, id, meta) {
  const staff = await loadStaff(tenant, id);
  if (!staff.userId) throw Errors.conflict('This teacher has no login');
  await tenant.models.User.updateOne({ _id: staff.userId }, { $set: { isActive: false }, $inc: { sessionVersion: 1 } });
  await revokeAllUserSessions(ctx, tenant, staff.userId, 'ACCESS_REVOKED');
  await audit(tenant, actor, meta, 'TEACHER_ACCESS_REVOKED', staff._id, { userId: String(staff.userId) });
  return getStaff(tenant, staff._id);
}
