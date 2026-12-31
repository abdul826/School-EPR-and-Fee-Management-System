import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { loadConfig } from '../src/config/env.js';
import { createContext } from '../src/context.js';
import { onboardSchool } from '../src/services/onboarding.service.js';

const usage = `Usage: npm run tenant:create -w server -- --slug <slug> --name "<School Name>" \\
  --admin-name "<Full Name>" --admin-email <email> [--contact-phone <phone>]
The admin password is read from TENANT_ADMIN_PASSWORD or prompted (never pass it as an argument).`;

const { values } = parseArgs({
  options: {
    slug: { type: 'string' },
    name: { type: 'string' },
    'admin-name': { type: 'string' },
    'admin-email': { type: 'string' },
    'contact-phone': { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || !values.slug || !values.name || !values['admin-name'] || !values['admin-email']) {
  console.log(usage);
  process.exit(values.help ? 0 : 1);
}

let password = process.env.TENANT_ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('Initial admin password (min 10 chars, letters + digits): ');
  rl.close();
}

const ctx = await createContext(loadConfig(), {});
try {
  const { school, adminUserId } = await onboardSchool(ctx, {
    slug: values.slug,
    name: values.name,
    contact: { phone: values['contact-phone'], email: values['admin-email'] },
    admin: { fullName: values['admin-name'], email: values['admin-email'], password },
    actor: 'cli',
  });
  console.log(`School onboarded: ${school.name} (${school.slug}) → db ${school.dbName}, status ${school.status}`);
  console.log(`School Super Admin user id: ${adminUserId} (must change password on first login)`);
} catch (err) {
  console.error(`Onboarding failed: ${err.code ?? ''} ${err.message}`);
  if (err.details) console.error(err.details);
  process.exitCode = 1;
} finally {
  await ctx.close();
}
