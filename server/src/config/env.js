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

  JWT_SCHOOL_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_PLATFORM_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  REFRESH_REUSE_GRACE_MS: z.coerce.number().int().min(0).max(60_000).default(10_000),
  COOKIE_SECURE: booleanFromString.optional(),
  BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
  LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  LOGIN_RATE_LIMIT_PER_IP: z.coerce.number().int().min(1).default(30),
  LOGIN_RATE_LIMIT_PER_IDENTIFIER: z.coerce.number().int().min(1).default(10),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(10).default(15 * 60),

  // Integrations (Phase 6). Secrets of a school's payment gateway are encrypted with this key (AES-256-GCM).
  INTEGRATION_ENCRYPTION_KEY: z.string().min(32, 'must be at least 32 characters').optional(),
  // Razorpay TEST MODE only (Q-11): live keys are refused unless the platform owner sets this flag; school admins cannot.
  RAZORPAY_ALLOW_LIVE: booleanFromString.default(false),
  RAZORPAY_API_BASE: z.string().url().default('https://api.razorpay.com'),
  RAZORPAY_AUTH_BASE: z.string().url().default('https://auth.razorpay.com'),
  RAZORPAY_OAUTH_CLIENT_ID: z.string().min(1).optional(),
  RAZORPAY_OAUTH_CLIENT_SECRET: z.string().min(1).optional(),
  RAZORPAY_OAUTH_REDIRECT_URI: z.string().url().optional(),
  // Webhook secret of the platform's Razorpay partner application (schools linked through OAuth).
  RAZORPAY_WEBHOOK_SECRET: z.string().min(8).optional(),
  // How often pending online payments are reconciled with Razorpay; 0 turns the job off.
  RECONCILE_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(3600).default(300),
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
  if (env.JWT_SCHOOL_SECRET === env.JWT_PLATFORM_SECRET) {
    throw new Error('JWT_SCHOOL_SECRET and JWT_PLATFORM_SECRET must be different');
  }
  if (env.NODE_ENV === 'production' && env.BCRYPT_COST < 12) {
    throw new Error('BCRYPT_COST must be at least 12 in production');
  }
  if (env.NODE_ENV === 'production' && !env.INTEGRATION_ENCRYPTION_KEY) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY is required in production');
  }
  if (env.NODE_ENV === 'production' && env.COOKIE_SECURE === false) {
    throw new Error('COOKIE_SECURE cannot be disabled in production');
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
    integrations: Object.freeze({
      // A fixed development key keeps local setups working; production must provide its own.
      encryptionKey: env.INTEGRATION_ENCRYPTION_KEY ?? 'dev-only-integration-encryption-key-change-me',
      razorpay: Object.freeze({
        allowLive: env.RAZORPAY_ALLOW_LIVE,
        apiBase: env.RAZORPAY_API_BASE.replace(/\/$/, ''),
        authBase: env.RAZORPAY_AUTH_BASE.replace(/\/$/, ''),
        oauth: Object.freeze({ clientId: env.RAZORPAY_OAUTH_CLIENT_ID, clientSecret: env.RAZORPAY_OAUTH_CLIENT_SECRET, redirectUri: env.RAZORPAY_OAUTH_REDIRECT_URI }),
        webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
        reconcileIntervalSeconds: env.RECONCILE_INTERVAL_SECONDS,
      }),
    }),
    auth: Object.freeze({
      schoolSecret: env.JWT_SCHOOL_SECRET,
      platformSecret: env.JWT_PLATFORM_SECRET,
      accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTtlMs: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      refreshReuseGraceMs: env.REFRESH_REUSE_GRACE_MS,
      cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
      bcryptCost: env.BCRYPT_COST,
      maxFailedLogins: env.LOGIN_MAX_FAILURES,
      lockMs: env.LOGIN_LOCK_MINUTES * 60 * 1000,
      rateLimit: Object.freeze({
        perIp: env.LOGIN_RATE_LIMIT_PER_IP,
        perIdentifier: env.LOGIN_RATE_LIMIT_PER_IDENTIFIER,
        windowSeconds: env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
      }),
    }),
  });
}
