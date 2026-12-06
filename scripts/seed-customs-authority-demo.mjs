import process from 'node:process';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  if (typeof process.loadEnvFile === 'function') process.loadEnvFile(path.join(projectRoot, '.env'));
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = 'customs.authority001@example.com';
const password = process.env.CUSTOMS_AUTHORITY_DEMO_PASSWORD;
if (!password) throw new Error('Set CUSTOMS_AUTHORITY_DEMO_PASSWORD in your local .env file.');
const fullName = 'Customs Authority Demo';

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY in .env.');
  console.error('Never expose the service-role key in a VITE_ variable or browser code.');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
try {
  const answer = process.env.RMGFLOW_CUSTOMS_DEMO_CONFIRM === 'YES'
    ? 'CREATE CUSTOMS AUTHORITY DEMO ACCOUNT'
    : await rl.question('This creates or updates one SYNTHETIC Customs Authority demo login in the Supabase project in .env.\nType CREATE CUSTOMS AUTHORITY DEMO ACCOUNT to continue: ');
  if (answer.trim() !== 'CREATE CUSTOMS AUTHORITY DEMO ACCOUNT') {
    console.log('Cancelled. No account was changed.');
    process.exit(0);
  }
} finally {
  rl.close();
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let user;
const { data: listed, error: listError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listError) {
  console.error(`Could not list Auth users: ${listError.message}`);
  process.exit(1);
}
user = listed.users.find((candidate) => candidate.email?.toLowerCase() === email);
if (user) {
  const { data, error } = await supabase.auth.admin.updateUserById(user.id, {
    password, email_confirm: true,
    user_metadata: { name: fullName, requested_role: 'customs_authority', synthetic_demo_account: true },
  });
  if (error) { console.error(`Could not update demo user: ${error.message}`); process.exit(1); }
  user = data.user;
} else {
  const { data, error } = await supabase.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { name: fullName, requested_role: 'customs_authority', synthetic_demo_account: true },
  });
  if (error) { console.error(`Could not create demo user: ${error.message}`); process.exit(1); }
  user = data.user;
}

const { error: profileError } = await supabase.from('profiles').upsert({
  id: user.id, full_name: fullName, email,
  requested_role: 'customs_authority', role: 'customs_authority',
  is_active: true, approval_status: 'approved',
}, { onConflict: 'id' });
if (profileError) {
  console.error(`Auth account exists but profile setup failed: ${profileError.message}`);
  process.exit(1);
}

console.log('\nCustoms Authority demo account is ready (synthetic/local demonstration only).');
console.log(`Email: ${email}`);
console.log("Password is configured locally; it is not displayed.");
console.log('Open Demo Account Quick Login â†’ Customs Authority (Demo) â†’ Account 1.');
