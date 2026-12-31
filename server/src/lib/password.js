import bcrypt from 'bcryptjs';
import { z } from 'zod';

/** Policy for passwords chosen by the account owner (and for initial admin passwords). */
export const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a digit');

export function hashPassword(plain, cost) {
  return bcrypt.hash(plain, cost);
}

export function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

// Compared against when the account does not exist, so response time does not reveal valid identifiers.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', 10);

export async function burnPasswordCheck(plain) {
  await bcrypt.compare(String(plain ?? ''), DUMMY_HASH);
  return false;
}
