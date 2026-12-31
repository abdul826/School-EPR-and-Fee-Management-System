import { Redis } from 'ioredis';

const SEGMENT = /^[A-Za-z0-9_.@+-]{1,128}$/;
const OBJECT_ID = /^[a-f0-9]{24}$/;

function assertSegments(parts) {
  if (parts.length === 0) throw new Error('Redis key requires at least one segment');
  for (const part of parts) {
    const value = String(part);
    if (!SEGMENT.test(value)) throw new Error(`Invalid redis key segment: ${value}`);
  }
}

/** Builds a key namespaced to one school: `<prefix>:t:<tenantId>:<parts...>` */
export function tenantKey(prefix, tenantId, ...parts) {
  const tid = String(tenantId);
  if (!OBJECT_ID.test(tid)) throw new Error('tenantKey requires a valid tenant id');
  assertSegments(parts);
  return [prefix, 't', tid, ...parts].join(':');
}

/** Builds a platform-level key: `<prefix>:p:<parts...>` */
export function platformKey(prefix, ...parts) {
  assertSegments(parts);
  return [prefix, 'p', ...parts].join(':');
}

/**
 * Redis facade bound to one tenant. Callers pass logical key parts only,
 * so they can never read or write another school's keys.
 */
export class TenantRedis {
  constructor(client, prefix, tenantId) {
    const tid = String(tenantId);
    if (!OBJECT_ID.test(tid)) throw new Error('TenantRedis requires a valid tenant id');
    this.client = client;
    this.prefix = prefix;
    this.tenantId = tid;
  }

  key(...parts) {
    return tenantKey(this.prefix, this.tenantId, ...parts);
  }

  get(...parts) {
    return this.client.get(this.key(...parts));
  }

  set(parts, value, ttlSeconds) {
    const key = this.key(...parts);
    return ttlSeconds ? this.client.set(key, value, 'EX', ttlSeconds) : this.client.set(key, value);
  }

  del(...parts) {
    return this.client.del(this.key(...parts));
  }

  async incrWithTtl(parts, ttlSeconds) {
    const key = this.key(...parts);
    const results = await this.client.multi().incr(key).expire(key, ttlSeconds, 'NX').exec();
    return results[0][1];
  }

  /** Deletes every key of this tenant (used by offboarding and tests). */
  async purge() {
    const pattern = `${this.prefix}:t:${this.tenantId}:*`;
    let cursor = '0';
    let removed = 0;
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
      cursor = next;
      if (keys.length) removed += await this.client.del(...keys);
    } while (cursor !== '0');
    return removed;
  }
}

export function createRedisClient(url, { lazyConnect = false } = {}) {
  return new Redis(url, { lazyConnect, maxRetriesPerRequest: 3, enableReadyCheck: true });
}
