import { loadConfig } from '../src/config/env.js';
import { createContext } from '../src/context.js';

const ctx = await createContext(loadConfig(), {});
try {
  const schools = await ctx.platformModels.School.find().select('slug name dbName status createdAt').sort({ createdAt: 1 }).lean();
  if (!schools.length) console.log('No schools onboarded yet.');
  console.table(schools.map((s) => ({ slug: s.slug, name: s.name, dbName: s.dbName, status: s.status })));
} finally {
  await ctx.close();
}
