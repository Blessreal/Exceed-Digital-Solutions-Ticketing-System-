# EXCEED Ticket Management System

EXCEED is a React and TypeScript service desk. A fresh browser workspace starts with an active Admin, an active test Staff account, and zero tickets.

## Run locally

```sh
npm run dev
```

Open the local URL printed by Vite. Use `npm run typecheck` to check TypeScript and `npm run build` to create the production bundle.

## Initial browser test accounts

| Role | Work email | Password |
| --- | --- | --- |
| Admin | admin@exceed.example | Exceed!Admin2026 |
| Staff | staff@exceed.example | Exceed!Staff2026 |

Admin manages the ticket lifecycle, staff accounts, departments, categories, and workspace reports. Staff can view and work on tickets assigned to them. Navigation, direct routes, and mock service operations enforce those role rules.

These accounts are available when the current browser and origin have no saved workspace. This includes opening a forwarded development URL for the first time on another device. Each browser and origin has its own workspace. Saved records and preferences take precedence, and attachments use IndexedDB. Browser-based authentication and permissions are suitable for prototype testing.

The default Staff login is available on a fresh origin. Custom browser-mode accounts belong to the browser and origin where they were created. Use the hosted workspace for accounts that need to work across devices. Email matching ignores case and surrounding spaces. Passwords must match the saved value exactly.

## Project structure

- `src/app/` contains routing and the application shell.
- `src/features/` contains the existing authentication, dashboard, ticket, and administration screens.
- `src/components/` and `src/styles/` contain shared UI and styling.
- `src/lib/service-desk.ts` defines shared roles and ticket rules.
- `src/mock/` contains seed data, local authentication and storage, and the workspace service used by the screens.

## Connect a Supabase workspace

Use a staging Supabase project first. The browser workspace and hosted workspace have separate accounts and records.

1. Apply the SQL files in `supabase/migrations/` in order. With the Supabase CLI, link the staging project, inspect `supabase db push --dry-run`, then run `supabase db push`. For an existing deployment, reconcile its migration history before pushing. The SQL creates the private `ticket-attachments` bucket and policies. Confirm the bucket is private and capped at 10 MiB in Storage. The test fixture is outside the migration directory.
2. In Supabase Auth, disable public signup and configure the app's site URL and allowed recovery redirect URLs, including `https://your-app.example/reset-password` or `http://localhost:5173/reset-password`. Configure email delivery if you plan to use Forgot password.
3. Create the first Admin in **Authentication → Users** with a confirmed email and a password. The database trigger creates the corresponding profile. On the staging project, activate that specific profile in the SQL editor, substituting the Auth user's UUID.

   ```sql
   update public.profiles
   set role = 'admin', active = true
   where id = 'your-auth-user-uuid';
   ```

4. Set the Edge Function `APP_ORIGINS` secret to a comma-separated list of the exact app origins allowed to manage accounts. Deploy `provision-user` from this repository with `supabase functions deploy provision-user`. Its config delegates caller verification to the function, which validates the bearer token and active Admin profile. Use the platform-provided Supabase URL, anon key and service-role key in the function environment. Keep the service-role key on the server.
5. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the staging project URL and browser-safe anon or publishable key. Restart Vite or rebuild for deployment. With both values blank, the browser adapter is active. A partial configuration or hosted request failure produces an error rather than switching data sources.
6. Sign in as the hosted Admin and create Staff in **Users** with an initial password. Verify the credentials in a second browser. Local test credentials belong to browser mode. Provision hosted accounts separately with Auth credentials.

### Staging verification

- Create a private Space with zero members, add Staff, and verify that an unrelated Staff account cannot open its Space, ticket, or attachment. Verify that membership and assignment changes take effect on the next read. Open hosted pages refresh periodically.
- Create an Individual Ticket and a group ticket. Confirm the group option is disabled when there are no Spaces. Move a ticket from TO DO to IN PROGRESS without remarks. As Staff, submit for review with remarks, a PDF, and a WebP file. Verify those files appear beneath Submitted remarks after reload, with Preview and Download, while initial attachments stay in the main list.
- As Admin, request a revision with a note or complete with a resolution summary and actions. Verify Staff cannot enter those states directly and completed tickets cannot be reopened. Change availability in one browser and verify the new status in another after polling.
- Test an expired session, a failed upload, and account deactivation. Run `npm run typecheck`, `npm run build`, and `npm run test:database`. The database harness checks Auth claims, RLS and Storage policy predicates using test schemas. Use staging to verify actual Supabase Auth emails, Edge provisioning and Storage API behavior.

Hosted activation does not copy or clear `exceed.mock.workspace.v1`, its browser sessions, or the `exceed.mock.attachments` IndexedDB database. Plan export, identity mapping and attachment import separately before moving operational data. To return to the browser workspace, remove both Vite variables and restart or rebuild. Hosted writes stay in Supabase. Inbox triage preferences and presentation settings still use browser preferences.

Hosted permanent deletion queues file removal for the Storage API. If cleanup is interrupted, an Admin can retry the `provision-user` function with `{"p_operation":"cleanup_attachments"}` and an Admin bearer token. A bulk archive purge rolls back if a retained record still references a record being purged.
