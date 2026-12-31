import { Errors } from '../lib/errors.js';

/**
 * Fixed-window counter in Redis. Throws `429 RATE_LIMITED` once `limit` is exceeded.
 * The caller builds a namespaced key (tenantKey / platformKey).
 */
export async function consumeRateLimit(redis, key, { limit, windowSeconds }) {
  const results = await redis.multi().incr(key).expire(key, windowSeconds, 'NX').ttl(key).exec();
  const count = results[0][1];
  const ttl = results[2][1];
  if (count > limit) throw Errors.rateLimited(ttl > 0 ? ttl : windowSeconds);
  return { count, remaining: limit - count };
}

export async function resetRateLimit(redis, key) {
  await redis.del(key);
}
