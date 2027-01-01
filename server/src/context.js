import mongoose from 'mongoose';
import { createLogger } from './lib/logger.js';
import { createRedisClient } from './lib/redis.js';
import { buildPlatformModels } from './db/platform/models.js';
import { TenantConnectionManager } from './db/tenant/connectionManager.js';
import { TenantDirectory } from './tenancy/tenantDirectory.js';
import { createRazorpayClient } from './integrations/razorpay/client.js';
import './db/tenant/models/index.js';

/**
 * Builds every long-lived dependency (DB, Redis, tenancy services) once.
 * The app, CLI scripts and tests all share this so behaviour is identical.
 */
export async function createContext(config, { logger } = {}) {
  const log = logger ?? createLogger({ level: config.logLevel, pretty: config.env === 'development' });

  const platformConnection = await mongoose
    .createConnection(config.mongo.uri, {
      dbName: config.mongo.platformDbName,
      maxPoolSize: 50,
      serverSelectionTimeoutMS: 10_000,
      // Collections/indexes are created explicitly (onboarding, syncIndexes), never as a side effect of model compilation.
      autoIndex: false,
      autoCreate: false,
    })
    .asPromise();

  const platformModels = buildPlatformModels(platformConnection);
  await Promise.all(Object.values(platformModels).map((m) => m.syncIndexes()));

  const connections = new TenantConnectionManager({
    baseConnection: platformConnection,
    dbPrefix: config.mongo.tenantDbPrefix,
    max: config.tenancy.connectionCacheMax,
    ttlMs: config.tenancy.connectionIdleTtlMs,
    logger: log,
  });

  const directory = new TenantDirectory({
    School: platformModels.School,
    ttlMs: config.tenancy.directoryTtlMs,
  });

  const redis = createRedisClient(config.redis.url);
  redis.on('error', (err) => log.error({ err }, 'redis error'));

  return {
    config,
    logger: log,
    platformConnection,
    platformModels,
    connections,
    directory,
    redis,
    razorpay: createRazorpayClient(config),
    async close() {
      connections.clear();
      await Promise.allSettled([platformConnection.close(), redis.quit()]);
    },
  };
}
