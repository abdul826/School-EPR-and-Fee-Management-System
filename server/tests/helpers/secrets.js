import { randomBytes } from 'node:crypto';

/** Random per-process signing secrets so tests never depend on real secrets. */
export const TEST_SECRETS = Object.freeze({
  JWT_SCHOOL_SECRET: randomBytes(32).toString('base64url'),
  JWT_PLATFORM_SECRET: randomBytes(32).toString('base64url'),
});
