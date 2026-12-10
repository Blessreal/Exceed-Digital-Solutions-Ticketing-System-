# Exceed Support Desk integration

The browser demo runs at `/support/index.html` from the existing Vite server, or from any static web server serving `public/support/`. It uses HTML, CSS, and vanilla JavaScript modules. Sample ticket, account, and attachment changes are saved in local storage. The current demo session is held in session storage. Browser storage is inspectable and editable, so use sample information only.

Use the quick sign-in controls for the administrator, support staff, and requester. Use separate browser tabs or profiles if you want to show the roles side by side. New demo accounts use the same public demo password as the original local preview.

## PHP and MySQL starting point

Apply [the schema](mysql/schema.sql) to MySQL 8.0.16 or newer. Create a department and a test account in a disposable database using PHP `password_hash` to generate the password hash. Configure PHP 8.1 or newer with PDO MySQL, the `EXCEED_DB_DSN`, `EXCEED_DB_USER`, and `EXCEED_DB_PASSWORD` secrets, and an HTTPS origin. Deploy `php/api.php` and `php/authorization.php` together outside the static demo. Route requests to the entry point over HTTPS so the secure session cookie is available.

| Method | Resource query | Behavior |
| --- | --- | --- |
| POST | `resource=login` | Checks the active account and password, then rotates the session ID |
| POST | `resource=logout` | Destroys the current session |
| GET | `resource=profile` | Returns the active session account |
| GET | `resource=tickets` | Returns up to 100 records within the caller’s role scope |
| GET | `resource=tickets&id=123` | Returns an accessible ticket with role-scoped messages, events, and attachment metadata |

The PHP authorization checks derive the account from the server session and reload its role and activation status from MySQL. Requesters can read their own tickets and public conversation data. Staff can read their assigned tickets. Administrators can read the complete queue. Attachment storage keys are omitted from response payloads.

The PHP API is an integration foundation. The demo still uses its browser data adapter. Future integration should replace the adapter with same-origin API requests and add transactional create, assign, status, reply, account, settings, and notification endpoints. Apply the same server-side role and ticket scope to every mutation and attachment download. Use an InnoDB-generated ticket ID for unique human-readable references. Use private file storage and stream files only after checking the ticket and attachment visibility. Add server-side rate limiting and deployment-specific session and CSRF testing before production.

## Verification

Headless Chrome verified manual demo sign-in, all three dashboards, role-aware navigation, ticket filtering, reports, category creation, ticket submission, assignment, staff acceptance and resolution, requester-visible replies, and private note visibility. The mobile check confirmed that the dashboard fits a 390-pixel viewport and the sidebar opens on demand. PHP and MySQL executables were unavailable in the implementation workspace, so the server integration was not run there.
