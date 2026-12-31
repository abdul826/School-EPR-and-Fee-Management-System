import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { randomToken, sha256 } from '../lib/tokens.js';

/** Refresh-session schema shared by school users (`refresh_sessions`) and platform admins (`platform_sessions`). */
export function buildRefreshSessionSchema(subjectField, collection) {
  const schema = new mongoose.Schema(
    {
      [subjectField]: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
      tokenHash: { type: String, required: true, unique: true },
      familyId: { type: String, required: true, index: true },
      sessionVersion: { type: Number, required: true, default: 0 },
      expiresAt: { type: Date, required: true },
      revokedAt: { type: Date, default: null },
      revokeReason: { type: String, maxlength: 40 },
      replacedAt: Date,
      ip: { type: String, maxlength: 64 },
      userAgent: { type: String, maxlength: 300 },
    },
    { timestamps: { createdAt: true, updatedAt: false }, collection }
  );
  // Expired sessions are removed by MongoDB; revoked ones stay until expiry for reuse detection.
  schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  return schema;
}

/**
 * Opaque refresh tokens stored only as SHA-256 hashes. Each refresh rotates the
 * token; presenting an already-rotated token (outside a short grace window for
 * parallel tabs) is treated as theft and revokes the whole session family.
 */
export class RefreshSessionStore {
  constructor({ model, subjectField, ttlMs, graceMs }) {
    this.model = model;
    this.subjectField = subjectField;
    this.ttlMs = ttlMs;
    this.graceMs = graceMs;
  }

  async create(subjectId, { sessionVersion = 0, familyId = randomUUID(), ip, userAgent } = {}) {
    const token = randomToken(48);
    const doc = await this.model.create({
      [this.subjectField]: subjectId,
      tokenHash: sha256(token),
      familyId,
      sessionVersion,
      expiresAt: new Date(Date.now() + this.ttlMs),
      ip,
      userAgent: userAgent?.slice(0, 300),
    });
    return { token, doc };
  }

  async rotate(token, meta = {}) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) return { status: 'INVALID' };
    const tokenHash = sha256(token);
    const now = new Date();

    // The successor is written before the old token is revoked, so the family is never
    // momentarily without an active session (a parallel refresh then sees RACE, not theft).
    const current = await this.model.findOne({ tokenHash, revokedAt: null, expiresAt: { $gt: now } }).lean();
    if (current) {
      const next = await this.create(current[this.subjectField], {
        sessionVersion: current.sessionVersion,
        familyId: current.familyId,
        ...meta,
      });
      const revoked = await this.model.findOneAndUpdate(
        { _id: current._id, revokedAt: null },
        { $set: { revokedAt: now, revokeReason: 'ROTATED', replacedAt: now } },
        { returnDocument: 'before' }
      );
      if (revoked) {
        return { status: 'ROTATED', token: next.token, session: next.doc, subjectId: current[this.subjectField] };
      }
      // Lost the race to another request (or a revocation): discard our successor and fall through.
      await this.model.deleteOne({ _id: next.doc._id });
    }

    const existing = await this.model.findOne({ tokenHash }).lean();
    if (!existing || existing.expiresAt <= now || existing.revokeReason !== 'ROTATED') return { status: 'INVALID' };

    const withinGrace = now - existing.replacedAt <= this.graceMs;
    if (withinGrace) {
      const familyActive = await this.model.exists({ familyId: existing.familyId, revokedAt: null, expiresAt: { $gt: now } });
      if (familyActive) return { status: 'RACE' };
    }
    await this.revokeFamily(existing.familyId, 'REUSE_DETECTED');
    return { status: 'REUSED', subjectId: existing[this.subjectField], familyId: existing.familyId };
  }

  async findActive(token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
    return this.model.findOne({ tokenHash: sha256(token), revokedAt: null, expiresAt: { $gt: new Date() } }).lean();
  }

  async revokeFamily(familyId, reason) {
    await this.model.updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: new Date(), revokeReason: reason } });
  }

  /** Returns the revoked session's subject id (if the token belonged to an active session). */
  async revokeByToken(token, reason) {
    const session = await this.findActive(token);
    if (!session) return null;
    await this.revokeFamily(session.familyId, reason);
    return session[this.subjectField];
  }

  async revokeAllForSubject(subjectId, reason) {
    await this.model.updateMany(
      { [this.subjectField]: subjectId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokeReason: reason } }
    );
  }
}
