import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const accountsPath = path.join(projectRoot, 'data', 'demo_accounts.json');

// Node 22+ supports process.loadEnvFile. Load .env for this one-time local script.
try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(path.join(projectRoot, '.env'));
  }
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing VITE_SUPABASE_URL or a server key (SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY) in the project .env file.');
  console.error('Keep the service key server-side: never name it VITE_SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

if (!fs.existsSync(accountsPath)) {
  console.error(`Could not find ${accountsPath}. Restore data/demo_accounts.json from the supplied package.`);
  process.exit(1);
}

const accounts = JSON.parse(fs.readFileSync(accountsPath, 'utf8'));
if (!Array.isArray(accounts) || accounts.length !== 300) {
  console.error(`Expected exactly 300 synthetic demo accounts; found ${accounts?.length ?? 'invalid data'}.`);
  process.exit(1);
}

if (accounts.some((account) => !account.email?.endsWith('@example.com') || !account.password || !account.role)) {
  console.error('The account seed file contains an unexpected email domain or missing credentials.');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
try {
  const answer = process.env.RMGFLOW_DEMO_SEED_CONFIRM === 'YES'
    ? 'SEED 300 DEMO ACCOUNTS'
    : await rl.question('This will create/update 300 SYNTHETIC users in the Supabase project configured in .env.\nType SEED 300 DEMO ACCOUNTS to continue: ');
  if (answer.trim() !== 'SEED 300 DEMO ACCOUNTS') {
    console.log('Cancelled. No accounts were changed.');
    process.exit(0);
  }
} finally {
  rl.close();
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const usersByEmail = new Map();
for (let page = 1; ; page += 1) {
  const pageResult = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
  if (pageResult.error) {
    console.error(`Could not list existing Auth users (page ${page}): ${pageResult.error.message}`);
    process.exit(1);
  }
  const pageUsers = pageResult.data.users ?? [];
  for (const user of pageUsers) {
    if (user.email) usersByEmail.set(user.email.toLowerCase(), user);
  }
  if (pageUsers.length < 1000) break;
}
let created = 0;
let updated = 0;
let profilesUpserted = 0;
const failures = [];

for (let index = 0; index < accounts.length; index += 1) {
  const account = accounts[index];
  const userMetadata = {
    name: account.full_name,
    requested_role: account.role,
    employee_code: account.employee_code,
    synthetic_demo_account: true,
  };

  let user = usersByEmail.get(account.email.toLowerCase());
  if (user) {
    const result = await supabase.auth.admin.updateUserById(user.id, {
      password: account.password,
      email_confirm: true,
      user_metadata: userMetadata,
    });
    if (result.error) {
      failures.push(`${account.email}: Auth update failed — ${result.error.message}`);
      continue;
    }
    user = result.data.user;
    updated += 1;
  } else {
    const result = await supabase.auth.admin.createUser({
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: userMetadata,
    });
    if (result.error) {
      failures.push(`${account.email}: Auth creation failed — ${result.error.message}`);
      continue;
    }
    user = result.data.user;
    created += 1;
    usersByEmail.set(account.email.toLowerCase(), user);
  }

  // The project's auth trigger may create this row first; upsert makes the operation repeatable.
  const profileResult = await supabase.from('profiles').upsert({
    id: user.id,
    full_name: account.full_name,
    email: account.email,
    requested_role: account.role,
    role: account.role,
    is_active: true,
    approval_status: 'approved',
  }, { onConflict: 'id' });

  if (profileResult.error) {
    failures.push(`${account.email}: profile upsert failed — ${profileResult.error.message}`);
  } else {
    profilesUpserted += 1;
  }

  if ((index + 1) % 25 === 0) {
    console.log(`Processed ${index + 1}/${accounts.length} accounts...`);
  }
  await delay(60);
}

console.log('\nDemo account seed finished.');
console.log(`Created Auth users: ${created}`);
console.log(`Updated Auth users: ${updated}`);
console.log(`Profiles upserted: ${profilesUpserted}`);
console.log(`Failures: ${failures.length}`);
if (failures.length) {
  console.error('\nReview these errors:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('All 300 accounts are ready. Use the development-only Demo Account Quick Login on the sign-in screen.');
}
