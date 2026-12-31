import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: booleanFromString.default(false),

  MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/?replicaSet=rs0'),
  PLATFORM_DB_NAME: z
    .string()
    .regex(/^[a-z][a-z0-9_]{2,40}$/)
    .default('erp_platform'),
  TENANT_DB_PREFIX: z
    .string()
    .regex(/^[a-z][a-z0-9_]{1,30}_$/)
    .default('erp_t_'),
  TENANT_CONNECTION_CACHE_MAX: z.coerce.number().int().min(1).max(1000).default(50),
  TENANT_CONNECTION_IDLE_TTL_MS: z.coerce.number().int().min(1000).default(30 * 60 * 1000),
  TENANT_DIRECTORY_TTL_MS: z.coerce.number().int().min(0).default(30 * 1000),

  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  REDIS_KEY_PREFIX: z
    .string()
    .regex(/^[a-z0-9_-]{1,20}$/)
    .default('erp'),

  APP_BASE_DOMAIN: z
    .string()
    .regex(/^[a-z0-9.-]+$/)
    .default('localhost'),
  ALLOW_TENANT_HEADER: booleanFromString.default(false),
  CORS_ORIGINS: z.string().default(''),
});

export function loadConfig(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const env = parsed.data;

  if (env.NODE_ENV === 'production' && env.ALLOW_TENANT_HEADER) {
    throw new Error('ALLOW_TENANT_HEADER must be false in production');
  }
  if (env.PLATFORM_DB_NAME.startsWith(env.TENANT_DB_PREFIX)) {
    throw new Error('PLATFORM_DB_NAME must not start with TENANT_DB_PREFIX (platform DB could be addressed as a school DB)');
  }

  return Object.freeze({
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY,
    mongo: Object.freeze({
      uri: env.MONGO_URI,
      platformDbName: env.PLATFORM_DB_NAME,
      tenantDbPrefix: env.TENANT_DB_PREFIX,
    }),
    tenancy: Object.freeze({
      baseDomain: env.APP_BASE_DOMAIN,
      allowTenantHeader: env.ALLOW_TENANT_HEADER,
      connectionCacheMax: env.TENANT_CONNECTION_CACHE_MAX,
      connectionIdleTtlMs: env.TENANT_CONNECTION_IDLE_TTL_MS,
      directoryTtlMs: env.TENANT_DIRECTORY_TTL_MS,
    }),
    redis: Object.freeze({
      url: env.REDIS_URL,
      keyPrefix: env.REDIS_KEY_PREFIX,
    }),
    cors: Object.freeze({
      origins: env.CORS_ORIGINS.split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    }),
  });
}
