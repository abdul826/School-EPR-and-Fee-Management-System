import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { loadConfig } from '../src/config/env.js';
import { createContext } from '../src/context.js';
import { createPlatformAdmin } from '../src/modules/platform/platformAuth.service.js';

const usage = `Usage: npm run platform:create-admin -w server -- --name "<Full Name>" --email <email>
The password is read from PLATFORM_ADMIN_PASSWORD or prompted (never pass it as an argument).
Sign in at http://platform.<APP_BASE_DOMAIN>:5173 once the client is running.`;

const { values } = parseArgs({
  options: {
    name: { type: 'string' },
    email: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help || !values.name || !values.email) {
  console.log(usage);
  process.exit(values.help ? 0 : 1);
}

let password = process.env.PLATFORM_ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('Password (min 10 chars, letters + digits): ');
  rl.close();
}

const ctx = await createContext(loadConfig(), {});
try {
  const admin = await createPlatformAdmin(ctx, { fullName: values.name, email: values.email, password });
  console.log(`Platform Super Admin created: ${admin.fullName} <${admin.email}> (id ${admin.id})`);
} catch (err) {
  console.error(`Failed: ${err.code ?? ''} ${err.message}`);
  if (err.details) console.error(err.details);
  process.exitCode = 1;
} finally {
  await ctx.close();
}
