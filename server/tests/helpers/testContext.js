import { randomBytes } from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import { createContext } from '../../src/context.js';
import { createLogger } from '../../src/lib/logger.js';
import { TEST_SECRETS } from './secrets.js';

/** Creates an isolated context: unique platform DB, tenant DB prefix and Redis prefix per test file. */
export async function createTestContext(overrides = {}) {
  const run = randomBytes(3).toString('hex');
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    MONGO_URI: process.env.TEST_MONGO_URI ?? 'mongodb://127.0.0.1:27017/?replicaSet=rs0',
    REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379',
    PLATFORM_DB_NAME: `tst${run}_platform`,
    TENANT_DB_PREFIX: `tst${run}_t_`,
    REDIS_KEY_PREFIX: `tst${run}`,
    APP_BASE_DOMAIN: 'localhost',
    ALLOW_TENANT_HEADER: 'false',
    // Lower cost keeps the suite fast; production enforces >= 12 in loadConfig.
    BCRYPT_COST: '10',
    // Many logins share one test IP; the per-IP limit itself is tested with a lower override.
    LOGIN_RATE_LIMIT_PER_IP: '500',
    ...TEST_SECRETS,
    ...overrides,
  });
  const ctx = await createContext(config, { logger: createLogger({ level: 'silent' }) });

  ctx.withConfig = (extra) => ({ ...ctx, config: loadConfig({ ...configToEnv(config), ...extra }) });

  ctx.cleanup = async () => {
    const admin = ctx.platformConnection.getClient().db().admin();
    const { databases } = await admin.listDatabases({ nameOnly: true });
    for (const { name } of databases) {
      if (name.startsWith(`tst${run}_`)) await ctx.platformConnection.getClient().db(name).dropDatabase();
    }
    let cursor = '0';
    do {
      const [next, keys] = await ctx.redis.scan(cursor, 'MATCH', `tst${run}:*`, 'COUNT', 500);
      cursor = next;
      if (keys.length) await ctx.redis.del(...keys);
    } while (cursor !== '0');
    await ctx.close();
  };
  return ctx;
}

function configToEnv(config) {
  return {
    NODE_ENV: config.env,
    LOG_LEVEL: 'silent',
    MONGO_URI: config.mongo.uri,
    REDIS_URL: config.redis.url,
    PLATFORM_DB_NAME: config.mongo.platformDbName,
    TENANT_DB_PREFIX: config.mongo.tenantDbPrefix,
    REDIS_KEY_PREFIX: config.redis.keyPrefix,
    APP_BASE_DOMAIN: config.tenancy.baseDomain,
    ALLOW_TENANT_HEADER: String(config.tenancy.allowTenantHeader),
    BCRYPT_COST: String(config.auth.bcryptCost),
    LOGIN_RATE_LIMIT_PER_IP: String(config.auth.rateLimit.perIp),
    JWT_SCHOOL_SECRET: config.auth.schoolSecret,
    JWT_PLATFORM_SECRET: config.auth.platformSecret,
  };
}

export const ADMIN_PASSWORD = 'Str0ngPassw0rd!';

export function schoolInput(slug, name) {
  return {
    slug,
    name,
    contact: { email: `office@${slug}.test`, phone: '9800000000' },
    admin: { fullName: `${name} Owner`, email: `owner@${slug}.test`, password: ADMIN_PASSWORD },
    actor: 'test-suite',
  };
}
