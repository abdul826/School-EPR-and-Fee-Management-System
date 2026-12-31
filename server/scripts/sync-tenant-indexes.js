import { loadConfig } from '../src/config/env.js';
import { createContext } from '../src/context.js';

/**
 * Creates any missing collections/indexes in every school database.
 * Run after deploying a version that adds tenant models (idempotent).
 */
const ctx = await createContext(loadConfig(), {});
try {
  const schools = await ctx.platformModels.School.find({ status: { $in: ['ACTIVE', 'SUSPENDED'] } }).lean();
  for (const school of schools) {
    const tenant = ctx.connections.getContext(school);
    await ctx.connections.syncIndexes(tenant);
    console.log(`Synced indexes: ${school.slug} (${school.dbName})`);
  }
  console.log(`Done. ${schools.length} school database(s) processed.`);
} catch (err) {
  console.error(`Index sync failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await ctx.close();
}
