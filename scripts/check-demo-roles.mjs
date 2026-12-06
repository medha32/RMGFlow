import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const accountsPath = path.join(root, 'data', 'demo_accounts.json');
const emailMapPath = path.join(root, 'src', 'demoAccountEmails.ts');
const appPath = path.join(root, 'src', 'App.tsx');

for (const file of [accountsPath, emailMapPath, appPath]) {
  if (!fs.existsSync(file)) {
    console.error(`Missing required project file: ${path.relative(root, file)}`);
    process.exit(1);
  }
}

const accounts = JSON.parse(fs.readFileSync(accountsPath, 'utf8'));
const source = fs.readFileSync(emailMapPath, 'utf8');
const app = fs.readFileSync(appPath, 'utf8');
const emailMap = Object.fromEntries([...source.matchAll(/\s+([A-Z]{2,3}\d{3}):\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
const expectedRoles = new Set(['supervisor', 'operator', 'production_manager', 'qc_inspector', 'merchandiser', 'hr', 'freight_forwarder', 'c_and_f_agent']);
const roleCounts = {};
const emails = new Set();
const errors = [];

if (accounts.length !== 300) errors.push(`Expected 300 accounts; found ${accounts.length}.`);
for (const account of accounts) {
  roleCounts[account.role] = (roleCounts[account.role] ?? 0) + 1;
  if (!expectedRoles.has(account.role)) errors.push(`${account.account_id}: unsupported role ${account.role}`);
  if (emails.has(account.email.toLowerCase())) errors.push(`Duplicate email: ${account.email}`);
  emails.add(account.email.toLowerCase());
  if (emailMap[account.account_id] !== account.email) errors.push(`${account.account_id}: quick-login email does not match the account CSV`);
  if (!account.password || account.password.length < 12) errors.push(`${account.account_id}: demo password is missing or too short`);
}

const requiredQuickLoginRoles = ['supervisor', 'operator', 'production_manager', 'qc_inspector', 'merchandiser', 'hr', 'freight_forwarder', 'c_and_f_agent'];
for (const role of requiredQuickLoginRoles) {
  if (!app.includes(`value: "${role}"`)) errors.push(`App quick-login role missing: ${role}`);
}
if (!emailMap.CUS001 || emailMap.CUS001 !== 'customs.authority001@example.com') errors.push('Customs Authority quick-login email mapping is missing.');
if (!app.includes('value: "customs_authority"') || !app.includes('profile.role === "customs_authority"')) errors.push('Customs Authority quick-login or dashboard route is missing.');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (packageJson.scripts?.['seed:customs-authority'] !== 'node scripts/seed-customs-authority-demo.mjs') errors.push('Customs Authority demo seed command is missing from package.json.');
if (!fs.existsSync(path.join(root, 'src', 'pages', 'CustomsAuthorityDashboard.tsx'))) errors.push('Customs Authority dashboard source file is missing.');
if (!fs.existsSync(path.join(root, 'supabase', 'customs_authority_setup.sql'))) errors.push('Customs Authority setup migration is missing.');
if (!app.includes('profile.role === "admin"') || !app.includes('profile.role === "merchandiser"') || !app.includes('profile.role === "supervisor"')) {
  errors.push('One or more dedicated role dashboard routes are missing in App.tsx.');
}

if (errors.length) {
  console.error(`Demo role validation failed (${errors.length} issue(s)):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log('Demo role/account file validation passed.');
console.log(`Unique demo email mappings: ${emails.size}`);
console.log('Account counts by role:');
for (const [role, count] of Object.entries(roleCounts).sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`  ${role}: ${count}`);
}
console.log('\nThis check validates local files and route declarations only. It does not sign in to Supabase or verify a live browser session.');
