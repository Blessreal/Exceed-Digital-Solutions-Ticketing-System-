# Exceed Ticketing System

**One Platform. Every Concern. Faster Resolution.**

The separate vanilla JavaScript Support Desk demo is available at `/support/index.html`. Its three role dashboards run entirely in the browser. See the [PHP and MySQL integration notes](integration/README.md).

Exceed is a React and TypeScript help desk using Vite, Tailwind CSS, Supabase Auth, PostgreSQL, and private Supabase Storage. It includes four role dashboards, submission and assignment, status history, conversations, resolutions, notifications, reports, user invitations, department administration, and audit logs.

## Local sign-in preview

Run `npm ci` and `npm run dev`, then open the localhost URL printed by Vite. With no Supabase configuration, the local browser preview accepts the previously supplied demo administrator credentials. Use the workspace selector to preview Administrator, Support Staff, Department Head, and Employee dashboards against sample records. Sample tickets, reports, and search are read-only. Live ticket mutations, account management, and notifications use the connected setup below.

## Run with local Supabase

Install Node.js 22 or newer, npm, Git, a Docker-compatible runtime, and the Supabase CLI. Start Docker before running Supabase. [Supabase local development](https://supabase.com/docs/guides/local-development)

```powershell
npm ci
supabase start
supabase status
Copy-Item .env.example .env.local
```

Copy the API URL and publishable key from the CLI output into `.env.local`. The local URL defaults to `http://127.0.0.1:54321`. Use the local anon key if the CLI shows an anon key instead of a publishable key. Keep service-role keys out of Vite configuration.

```powershell
npm run dev
```

Visit `http://localhost:5173`. In a second terminal, run `supabase functions serve provision-user --no-verify-jwt` to test invitations. The function validates the caller's session with Supabase Auth and checks the caller's active administrator profile before inviting anyone.

### Demonstration data

On a fresh local stack, `supabase/seed.sql` creates three departments, six Auth users, and 24 tickets across all priorities and statuses, with assignment, status, notification, audit, and resolution records. Use the local dashboard or the Auth Admin SDK on a trusted machine to set a unique password for each demo account. The seed contains no reusable passwords. Local database reset deletes existing local data. Reserve the demo fixtures for a disposable environment.

| Email | Role | Department |
| --- | --- | --- |
| admin@exceed.example | Administrator | Information Technology |
| support@exceed.example | Support Staff | Information Technology |
| support2@exceed.example | Support Staff | Information Technology |
| head@exceed.example | Department Head | Operations |
| employee@exceed.example | Employee | Operations |
| employee2@exceed.example | Employee | Finance |

For the full demonstration, submit a new ticket as the employee. Open the unassigned ticket as the administrator and assign it. As the assigned staff member, move it to In Progress, add a comment and a private note, then resolve it with a description and actions taken. Close it as administrator. Sign back in as the employee to inspect the status history and notifications. The Operations head can see the employee's department tickets. The Finance employee and unassigned support staff cannot access that ticket.

## Configure a hosted Supabase project

1. Create a dedicated project and link the CLI with `supabase link --project-ref YOUR_PROJECT_REF`. Apply the migrations to the linked project. Current CLI versions use `supabase db push --remote`. For versions where `db push` targets the linked project by default, use `supabase db push`. Check the target with `supabase db push --help` and omit seed inclusion. [Supabase CLI target and seed behavior](https://supabase.com/docs/guides/local-development/local-and-hosted-projects)
2. Disable public signup under Authentication. Set the site's HTTPS origin and allow its exact `/reset-password` redirect URL. Configure SMTP for invitations and recovery and set a minimum password length of at least 12. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
3. Set the Edge Function secret `APP_ORIGINS` to the HTTPS origin, with the primary origin first if there are several. Deploy with `supabase functions deploy provision-user --no-verify-jwt`. The function uses its own validated user token and profile checks and uses the Edge runtime's service-role key only for trusted administrative calls. [Supabase Edge Function authentication](https://supabase.com/docs/guides/functions/auth)
4. Create the first user in Supabase Auth after applying the migrations. Activate that user's profile with the following SQL as the project owner, replacing the email with the verified administrator email.

```sql
update public.profiles
set role = 'admin', active = true
where email = 'verified-admin@example.com';
```

5. Supply the hosted URL and publishable key at Vite build time, run `npm run build`, and serve `dist/` over HTTPS. Configure the static host to fall back to `index.html` for client routes such as `/reset-password` and `/tickets/:id`.
6. For recurring SLA notifications, enable Supabase Cron and schedule the following SQL as the database owner. Dashboard and ticket deadline indicators work independently of this job. [Supabase Cron quickstart](https://supabase.com/docs/guides/cron/quickstart)

```sql
select cron.schedule('exceed-sla-alerts', '*/15 * * * *',
  'select public.enqueue_sla_alerts()');
```

### Environment variables

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Browser build | Supabase project API URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser build | Supabase publishable key or local anon key |
| `APP_ORIGINS` | Edge Function secret | Comma-separated approved browser origins, primary first |
| `SUPABASE_URL` | Edge runtime | Supabase-provided API URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge runtime | Supabase-provided administrative credential |
| `EXCEED_TEST_<ACCOUNT>_PASSWORD` | Local test process | Demo account password for the optional live API smoke test |

## Verification

```powershell
npm run build
npm run test:database
```

The production build and database suite passed. The database suite runs the migrations and seed in embedded PostgreSQL via PGlite, with minimal Supabase Auth and Storage schema fixtures. It verifies the 24 seeded tickets, all four role scopes, direct SQL write denial, attachment access and cleanup, the full ticket lifecycle, restricted notes, notifications, SLA alert deduplication, configurable reopening, and immediate RLS denial when an employee is deactivated.

Headless Chrome verified that a protected ticket URL redirects to sign-in at 1440 × 900 and that the forgot-password page and reset-link fallback render at 390 × 844.

On an initialized demo project with passwords set, run `node --env-file=.env.local scripts/test-supabase.mjs`. Set process-only password variables for `ADMIN`, `HEAD`, `SUPPORT`, `EMPLOYEE`, and `EMPLOYEE2`. This smoke test authenticates against real Auth and makes direct scoped API requests for each role. Separately verify invitation delivery, password recovery, actual Storage upload and download, and the complete browser workflow against the demo project before stakeholder rollout.

## Workflow decisions and limits

- Employees submit requests for their own account and active department. Administrators assign, reassign, and close tickets. Assigned support staff and administrators can move active tickets through handling and resolution. Department heads have department-scoped reads and commenting.
- Private notes and their audit events are limited to administrators, assigned support staff, and the relevant department head. Assignment remarks, status remarks, and resolution descriptions are visible to the requester.
- Reopening starts a fresh SLA cycle, clears the current assignee for review, and retains prior assignments, resolutions, and status history. Reopening defaults to disabled pending stakeholder approval.
- SLA targets are elapsed calendar hours. The first In Progress transition counts as the response, and On Hold does not suspend deadlines. New settings apply to future submissions and reopening. Reports display elapsed time from original submission to the latest resolution.
- Reports use the current ticket snapshot for status and assignment counts. Date filters use the Manila submission date. The activity report uses that same ticket submission window.
- The application reads RLS-scoped records in batches and filters, paginates, and aggregates them in the browser. For large production volumes, use server-side filters and aggregated report queries. Notifications refresh on navigation, when the bell opens, and once a minute while the page is visible.
- Each submission accepts one optional attachment up to 10 MB. The private bucket accepts PDF, PNG, JPEG, and plain text. Failed submissions attempt to remove staged files. A browser interruption during upload or submission can leave staged files for project maintenance.
- The delivery includes the application and deployment configuration. A live Supabase URL, hosted environment, and Docker runtime were unavailable in the implementation workspace, so hosted Auth email, Storage transfer, Edge Function deployment, and complete browser workflow were not verified there.
