import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(projectRoot, 'data');

// Node 22+ can load .env without an extra dependency.
try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(path.join(projectRoot, '.env'));
  }
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const serverKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serverKey) {
  console.error('Missing VITE_SUPABASE_URL or a server key in .env.');
  console.error('Add SUPABASE_SECRET_KEY=sb_secret_... (or SUPABASE_SERVICE_ROLE_KEY=... for legacy keys).');
  console.error('Never use a VITE_ prefix for the server key.');
  process.exit(1);
}

// CSVs are converted to typed JSON before being sent to PostgREST.
const datasets = [
  {
    file: 'supervisors.csv', table: 'demo_supervisor_directory', conflict: 'supervisor_id', expectedRows: 20,
    bool: ['synthetic_record'], number: [], integer: [],
  },
  {
    file: 'workers.csv', table: 'demo_worker_directory', conflict: 'worker_id', expectedRows: 270,
    bool: ['synthetic_record'], number: ['base_monthly_salary_bdt'], integer: ['primary_skill_level'],
  },
  {
    file: 'support_users.csv', table: 'demo_support_users', conflict: 'account_id', expectedRows: 10,
    bool: ['synthetic_record'], number: [], integer: [],
  },
  {
    file: 'supervisor_task_performance.csv', table: 'demo_supervisor_task_performance', conflict: 'task_id', expectedRows: 1200,
    bool: ['completed_on_time', 'synthetic_record'],
    number: ['planned_hours', 'worker_absence_rate', 'historical_team_efficiency', 'historical_team_dhu', 'supervisor_prior_on_time_rate', 'target_achievement_rate', 'quality_acceptance_rate', 'actual_completion_hours', 'completion_delay_hours'],
    integer: ['team_size', 'supervisor_tenure_months', 'assignment_backlog', 'order_urgency_days'],
  },
  {
    file: 'supervisor_summary.csv', table: 'demo_supervisor_summary', conflict: 'supervisor_id', expectedRows: 20,
    bool: ['synthetic_record'],
    number: ['on_time_rate', 'avg_completion_delay_hours', 'avg_quality_acceptance_rate', 'avg_target_achievement_rate'],
    integer: ['tasks_assigned', 'tasks_completed', 'tasks_on_time'],
  },
  {
    file: 'worker_performance.csv', table: 'demo_worker_performance', conflict: 'performance_record_id', expectedRows: 8100,
    bool: ['attendance', 'synthetic_record'],
    number: ['hours_worked', 'efficiency_pct', 'dhu', 'rft_pct', 'quality_score_0_to_100', 'performance_bonus_bdt'],
    integer: ['skill_level_1_to_5', 'late_minutes', 'target_units', 'actual_units', 'defect_count'],
  },
  {
    file: 'remuneration_history.csv', table: 'demo_remuneration_history', conflict: 'remuneration_record_id', expectedRows: 810,
    bool: ['synthetic_record'],
    number: ['previous_monthly_salary_bdt', 'performance_score_0_to_100', 'attendance_score_0_to_100', 'quality_score_0_to_100', 'output_score_pct', 'increment_pct', 'increment_amount_bdt', 'revised_monthly_salary_bdt'],
    integer: [],
  },
];

function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field.replace(/\r$/, ''));
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (inQuotes) throw new Error('CSV contains an unclosed quoted field.');
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ''));
    if (row.some((value) => value !== '')) rows.push(row);
  }
  if (rows.length < 2) throw new Error('CSV is empty or has no data rows.');

  const headers = rows[0].map((header) => header.trim());
  if (headers.some((header) => !header)) throw new Error('CSV contains an empty column name.');
  if (new Set(headers).size !== headers.length) throw new Error('CSV contains duplicate column names.');

  return rows.slice(1).map((values, index) => {
    if (values.length !== headers.length) {
      throw new Error(`CSV row ${index + 2} has ${values.length} fields; expected ${headers.length}.`);
    }
    return Object.fromEntries(headers.map((header, columnIndex) => [header, values[columnIndex]]));
  });
}

function convertRows(rows, config) {
  const bools = new Set(config.bool);
  const numbers = new Set(config.number);
  const integers = new Set(config.integer);

  return rows.map((row, rowIndex) => {
    const output = {};
    for (const [key, rawValue] of Object.entries(row)) {
      const value = rawValue.trim();
      if (value === '') {
        output[key] = null;
      } else if (bools.has(key)) {
        if (value.toLowerCase() !== 'true' && value.toLowerCase() !== 'false') {
          throw new Error(`${config.file}, row ${rowIndex + 2}: ${key} must be true or false.`);
        }
        output[key] = value.toLowerCase() === 'true';
      } else if (numbers.has(key) || integers.has(key)) {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || (integers.has(key) && !Number.isInteger(parsed))) {
          throw new Error(`${config.file}, row ${rowIndex + 2}: ${key} is not a valid ${integers.has(key) ? 'integer' : 'number'}.`);
        }
        output[key] = parsed;
      } else {
        output[key] = value;
      }
    }
    if (!output[config.conflict]) throw new Error(`${config.file}, row ${rowIndex + 2}: missing ${config.conflict}.`);
    return output;
  });
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
try {
  const answer = process.env.RMGFLOW_DEMO_IMPORT_CONFIRM === 'YES'
    ? 'IMPORT 7 DEMO DATASETS'
    : await rl.question('This will upsert synthetic demo records into seven demo_* tables in the Supabase project configured in .env.\nRun the SQL migration first.\nType IMPORT 7 DEMO DATASETS to continue: ');
  if (answer.trim() !== 'IMPORT 7 DEMO DATASETS') {
    console.log('Cancelled. No dataset rows were imported.');
    process.exit(0);
  }
} finally {
  rl.close();
}

const supabase = createClient(supabaseUrl, serverKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const batchSize = 400;
let totalImported = 0;
const summary = [];

for (const dataset of datasets) {
  const filePath = path.join(dataDir, dataset.file);
  if (!fs.existsSync(filePath)) {
    console.error(`Missing CSV: ${filePath}`);
    process.exit(1);
  }

  let rows;
  try {
    rows = convertRows(parseCsv(fs.readFileSync(filePath, 'utf8')), dataset);
  } catch (error) {
    console.error(`Could not read ${dataset.file}: ${error.message}`);
    process.exit(1);
  }

  if (rows.length !== dataset.expectedRows) {
    console.error(`${dataset.file}: expected ${dataset.expectedRows} records, found ${rows.length}. No import attempted for this file.`);
    process.exit(1);
  }

  let imported = 0;
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize);
    const { error } = await supabase
      .from(dataset.table)
      .upsert(batch, { onConflict: dataset.conflict, ignoreDuplicates: false });

    if (error) {
      console.error(`Import failed for ${dataset.file} at row batch ${offset + 1}-${offset + batch.length}: ${error.message}`);
      console.error('Check that supabase_demo_ml_tables.sql has been run successfully and that .env points to the intended development Supabase project.');
      process.exit(1);
    }
    imported += batch.length;
    totalImported += batch.length;
    console.log(`${dataset.table}: ${imported}/${rows.length}`);
  }
  summary.push({ table: dataset.table, rows: imported });
}

console.log('\nDemo data import complete.');
for (const item of summary) console.log(`${item.table}: ${item.rows} rows`);
console.log(`Total imported/upserted: ${totalImported} rows.`);
console.log('All rows are synthetic. The ML model and dashboard integration remain a separate later phase.');
