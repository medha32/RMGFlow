# RMGFlow synthetic demo datasets

All records and people are fictional. Email addresses use personal-name-style usernames with the reserved `example.com` domain (for example, `farzana.roy001@example.com`). They are deliberately not `@gmail.com` addresses and are not real personal inboxes. This avoids accidentally assigning a fabricated address to a real Gmail user. Salary and increment figures are illustrative only.

## Separate CSV files

| CSV file | Rows | Purpose | Import destination |
|---|---:|---|---|
| `demo_accounts.csv` | 300 | Account identities, login role and demo passwords | **Do not import directly.** Use `npm run seed:demo` to create Supabase Auth users and profiles. |
| `supervisors.csv` | 20 | Supervisor master directory | `demo_supervisor_directory` |
| `workers.csv` | 270 | Worker directory, assigned supervisor, skill and base salary | `demo_worker_directory` |
| `support_users.csv` | 10 | Other demo staff roles | `demo_support_users` |
| `supervisor_task_performance.csv` | 1,200 | Supervisor assignments, deadlines and completion outcomes | `demo_supervisor_task_performance` |
| `supervisor_summary.csv` | 20 | Supervisor aggregate metrics | `demo_supervisor_summary` |
| `worker_performance.csv` | 8,100 | Daily worker attendance, output, efficiency and quality | `demo_worker_performance` |
| `remuneration_history.csv` | 810 | Three illustrative pay reviews per worker | `demo_remuneration_history` |

The account distribution is 20 supervisors, 270 workers and 10 support users. All email links are consistent across the directory, task, worker and remuneration files.

## 1. Create the login accounts

1. Keep `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in your local `.env`.
2. Add `SUPABASE_SECRET_KEY=sb_secret_...` (or, for an older project, `SUPABASE_SERVICE_ROLE_KEY=...`) to `.env`. Never use a `VITE_` prefix for this key, and never put it in frontend code or commit `.env`.
3. From the project root, run `npm run seed:demo`.
4. Type `SEED 300 DEMO ACCOUNTS` when asked. The script creates Auth users and upserts matching approved rows in `public.profiles`.
5. Use the development-only Demo Account Quick Login to fill a demo email and password.

The credentials in `demo_accounts.csv` are local testing credentials, not a password import file. Do not upload that CSV to a public database table or GitHub.

## 2. Create the database tables

Open Supabase Dashboard → SQL Editor and run `supabase_demo_ml_tables.sql` once. It creates seven separate `public.demo_*` tables and read policies for authenticated users. It does not alter the app's normal operational tables.

## 3. Import the data CSVs (recommended: one command)

After the SQL file has run successfully and the server key is present in `.env`, open PowerShell in the project root and run:

```powershell
npm run import:demo-data
```

Type `IMPORT 7 DEMO DATASETS` to confirm. The script reads the seven CSVs, converts boolean/numeric fields, and upserts rows in batches of 400. Re-running the script updates the same synthetic records rather than duplicating them. It uses the server key locally and does not expose that key to the React frontend.

Manual alternative: open Database → Table Editor, choose the destination table, then use Insert → Import Data from CSV and select its matching CSV. Repeat for all seven importable files. Verify the preview columns align with the table names before confirming.

| CSV file | Table | Rows |
|---|---|---:|
| `supervisors.csv` | `demo_supervisor_directory` | 20 |
| `workers.csv` | `demo_worker_directory` | 270 |
| `support_users.csv` | `demo_support_users` | 10 |
| `supervisor_task_performance.csv` | `demo_supervisor_task_performance` | 1,200 |
| `supervisor_summary.csv` | `demo_supervisor_summary` | 20 |
| `worker_performance.csv` | `demo_worker_performance` | 8,100 |
| `remuneration_history.csv` | `demo_remuneration_history` | 810 |

Do not import `demo_accounts.csv`; the seed script is required because Supabase Auth users need Auth IDs.

### If you imported the older dataset already

The new addresses are name-based, but the data records keep the same synthetic IDs. If you need to replace old rows rather than append them, clear only the prior demo tables before re-importing. Run this only when you are sure you do not need the old demo rows:

```sql
TRUNCATE TABLE
  public.demo_supervisor_task_performance,
  public.demo_supervisor_summary,
  public.demo_worker_performance,
  public.demo_remuneration_history,
  public.demo_supervisor_directory,
  public.demo_worker_directory,
  public.demo_support_users;
```

This affects only the `demo_*` tables shown above, not your operational production tables. The Auth seeding script does not delete old test accounts; if you previously created the older `rmgflow.*@example.com` users, those accounts remain until you remove them separately from Supabase Authentication.

## What is and is not connected yet

This update creates the demo Auth accounts and stores the separate synthetic datasets. The performance tables are **not yet connected to the existing dashboard screens**, which currently use operational tables such as `workers`, `production_records` and `profiles`. The ML model, predictions and supervisor analysis dashboard will be added later.

## Later ML phase

For a future task-completion model, `completed_on_time` is the target label. Candidate features available at assignment time include task type, priority, line, planned hours, team size, worker absence rate, historical team efficiency/DHU, supervisor tenure and prior on-time rate, assignment backlog and order urgency. Do not use post-completion fields (`completed_at`, `actual_completion_hours`, `completion_delay_hours`, final status, target achievement or quality acceptance) as predictors for a prediction made when the assignment is created; those fields would leak the outcome. Model predictions should be decision support, not the sole basis for employment or pay decisions.
