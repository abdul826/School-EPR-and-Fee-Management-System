import { LRUCache } from 'lru-cache';
import { isValidSlug } from './slug.js';

/**
 * Looks up schools in the platform DB by slug with a short TTL cache.
 * Status changes call `invalidate` so suspension takes effect immediately
 * on this instance (other instances converge within the TTL).
 */
export class TenantDirectory {
  constructor({ School, ttlMs = 30_000, max = 1000 }) {
    this.School = School;
    this.cache = ttlMs > 0 ? new LRUCache({ max, ttl: ttlMs }) : null;
  }

  async findBySlug(slug) {
    if (!isValidSlug(slug)) return null;
    const cached = this.cache?.get(slug);
    if (cached) return cached.record;
    const school = await this.School.findOne({ slug })
      .select('_id slug name dbName status')
      .lean();
    const record = school ?? null;
    if (this.cache) this.cache.set(slug, { record }, record ? {} : { ttl: 5_000 });
    return record;
  }

  async findById(id) {
    return this.School.findById(id).select('_id slug name dbName status').lean();
  }

  invalidate(slug) {
    this.cache?.delete(slug);
  }
}
