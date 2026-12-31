import { Errors } from '../lib/errors.js';
import { burnPasswordCheck, verifyPassword } from '../lib/password.js';

/**
 * Shared password check for school users and platform admins:
 * uniform error for unknown/inactive accounts (with equalised timing),
 * lockout after repeated failures, counters reset on success.
 *
 * @param {object} opts
 * @param {import('mongoose').Model} opts.Model account model (has passwordHash, isActive, failedLogins, lockedUntil)
 * @param {object|null} opts.filter account lookup filter, or null when the identifier is invalid
 * @param {(account, { locked: boolean }) => Promise<void>} opts.onFailure audit hook
 */
export async function verifyLoginAttempt({ Model, filter, password, authConfig, onFailure }) {
  const account = filter ? await Model.findOne(filter).select('+passwordHash') : null;
  if (!account || !account.isActive) {
    await burnPasswordCheck(password);
    throw Errors.invalidCredentials();
  }

  const now = new Date();
  if (account.lockedUntil && account.lockedUntil > now) {
    // Same response and timing as a wrong password, so lockout does not reveal which accounts exist.
    await burnPasswordCheck(password);
    throw Errors.invalidCredentials();
  }

  if (!(await verifyPassword(password, account.passwordHash))) {
    const updated = await Model.findOneAndUpdate(
      { _id: account._id },
      { $inc: { failedLogins: 1 } },
      { returnDocument: 'after' }
    );
    const locked = updated.failedLogins >= authConfig.maxFailedLogins;
    if (locked) {
      await Model.updateOne(
        { _id: account._id },
        { $set: { lockedUntil: new Date(now.getTime() + authConfig.lockMs), failedLogins: 0 } }
      );
    }
    await onFailure(account, { locked });
    throw Errors.invalidCredentials();
  }

  await Model.updateOne({ _id: account._id }, { $set: { failedLogins: 0, lastLoginAt: now }, $unset: { lockedUntil: 1 } });
  const result = account.toObject();
  delete result.passwordHash;
  return { ...result, lastLoginAt: now };
}
