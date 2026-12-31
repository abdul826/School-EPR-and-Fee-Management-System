import { LRUCache } from 'lru-cache';
import { buildTenantModels } from './registry.js';
import { isValidTenantDbName } from '../../tenancy/slug.js';

/**
 * Hands out per-school DB handles that share the base connection's pool.
 * Handles are cached in a bounded LRU; evicted handles are detached from
 * mongoose's internal `otherDbs` list so the cache bound really limits memory.
 */
export class TenantConnectionManager {
  constructor({ baseConnection, dbPrefix, max = 50, ttlMs = 30 * 60 * 1000, logger }) {
    if (!baseConnection) throw new Error('baseConnection is required');
    this.base = baseConnection;
    this.dbPrefix = dbPrefix;
    this.logger = logger;
    this.cache = new LRUCache({
      max,
      ttl: ttlMs,
      updateAgeOnGet: true,
      dispose: (entry, tenantId) => this.#detach(entry, tenantId),
    });
  }

  #detach(entry, tenantId) {
    this.base.otherDbs = this.base.otherDbs.filter((db) => db !== entry.db);
    this.logger?.debug({ tenantId, dbName: entry.dbName }, 'tenant db handle evicted');
  }

  /**
   * @param {{ _id: any, slug: string, dbName: string, status: string }} school platform record
   */
  getContext(school) {
    if (!school?._id || !school.dbName) throw new Error('A platform school record is required');
    if (!isValidTenantDbName(school.dbName, this.dbPrefix)) {
      throw new Error(`Refusing tenant db name outside prefix: ${school.dbName}`);
    }
    const tenantId = String(school._id);
    let entry = this.cache.get(tenantId);
    if (entry && entry.dbName !== school.dbName) {
      this.cache.delete(tenantId);
      entry = undefined;
    }
    if (!entry) {
      const db = this.base.useDb(school.dbName, { useCache: false });
      entry = { db, dbName: school.dbName, models: buildTenantModels(db) };
      this.cache.set(tenantId, entry);
    }
    return Object.freeze({
      id: tenantId,
      slug: school.slug,
      dbName: entry.dbName,
      status: school.status,
      db: entry.db,
      models: entry.models,
    });
  }

  /** Ensures all registered indexes exist in a school's DB (used at onboarding). */
  async syncIndexes(context) {
    for (const model of Object.values(context.models)) {
      await model.createCollection().catch((err) => {
        if (err?.codeName !== 'NamespaceExists') throw err;
      });
      await model.syncIndexes();
    }
  }

  evict(tenantId) {
    this.cache.delete(String(tenantId));
  }

  get size() {
    return this.cache.size;
  }

  clear() {
    this.cache.clear();
  }
}
