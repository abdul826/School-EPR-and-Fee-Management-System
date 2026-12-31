import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

/** Atomic per-school sequences, e.g. `admission:2026` → APP-2026-00001. */
export const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { collection: 'counters', versionKey: false }
);

registerTenantModel('Counter', counterSchema);

export async function nextSequence(tenant, key, { session } = {}) {
  const doc = await tenant.models.Counter.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session }
  ).lean();
  return doc.seq;
}

/** Reserves `count` consecutive numbers at once and returns the first (use inside the transaction that uses them). */
export async function reserveSequence(tenant, key, count, { session } = {}) {
  const doc = await tenant.models.Counter.findOneAndUpdate({ _id: key }, { $inc: { seq: count } }, { upsert: true, returnDocument: 'after', session }).lean();
  return doc.seq - count + 1;
}
