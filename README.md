# Daily Journal and Habit Dashboard

This Next.js app stores each account's hobbies, dated hobby check-ins, memorable moments, and sleep records in MySQL.

## Local MySQL setup with XAMPP

1. Start **MySQL** from the XAMPP control panel.
2. From the project root, import the schema:

   ```sh
   /Applications/XAMPP/xamppfiles/bin/mysql -u root < database/schema.sql
   ```

   If your MySQL root account requires a password, add `-p` and enter it at the prompt.
   For an existing installation with the earlier shared-data schema, run these migrations in order:

   ```sh
   /Applications/XAMPP/xamppfiles/bin/mysql -u root < database/migrations/001_accounts.sql
   /Applications/XAMPP/xamppfiles/bin/mysql -u root < database/migrations/002_sleep_hours.sql
   /Applications/XAMPP/xamppfiles/bin/mysql -u root < database/migrations/003_profile_password_reset.sql
   /Applications/XAMPP/xamppfiles/bin/mysql -u root < database/migrations/004_rate_limits.sql
   ```

   Add `-p` if required. Before running these migrations, create a verified database backup (for example, `mysqldump`) and confirm it can be restored. The second migration rounds sleep durations and permanently removes the original `sleep_start` and `wake_time` values, so backups are especially important.

   The first migration preserves existing records as unassigned data; the second converts existing sleep start/wake times into hours; the third adds profile pictures and password reset tokens; the fourth adds shared authentication rate limits. Legacy records remain hidden from new accounts. Run each migration only once.
3. Copy `.env.example` to `.env.local` and set the connection values for your MySQL instance:

   ```sh
   cp .env.example .env.local
   ```

   `.env.local` is ignored by Git. Never commit database credentials.
4. Install dependencies and start the app:

   ```sh
   npm install
   npm run dev
   ```

The app's server-side API uses `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, and `MYSQL_DATABASE`. Restart the Next.js server after changing `.env.local`.

Password reset emails use SMTP. Set `APP_URL` to the public base URL of the app and configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in `.env.local`. Use port 465 for implicit TLS or port 587 for STARTTLS. In production, `APP_URL` must use HTTPS. Never commit SMTP credentials.

Set `TRUSTED_PROXY=true` only when the application is reached through a reverse proxy that overwrites forwarding headers. Password reset, login, and registration limits are stored in MySQL and shared across application instances. Schedule `npm run cleanup:auth` regularly (for example, every hour) to remove expired sessions, reset tokens, and rate-limit rows.

Password reset emails use a durable MySQL outbox. Schedule `npm run process:reset-emails` regularly (for example, every minute). The worker retries failed deliveries up to ten times, removes the reset token after permanent failure, and the cleanup job removes old completed outbox rows.

## Accounts

Register with a username, email, and password. Sign in with your username and password. The profile page lets signed-in users upload or remove a PNG, JPEG, or WebP profile picture (up to 2 MB) and change their password. Changing a password revokes all active sessions. Users can also request a password reset email; reset links contain a single-use token that expires after one hour. Resetting a password revokes all sessions and invalidates outstanding reset tokens. Passwords and reset tokens are stored as salted scrypt hashes and SHA-256 hashes, respectively. Every journal API requires a valid session and scopes records to its account. New accounts start with empty journals. Sleep is recorded as hours from 0 to 12 with up to two decimal places. Older browser-local data is left in the browser and is no longer imported automatically.

Run the checks with:

```sh
npm test
npm run lint
npm run build
```

## Existing data

The account migration preserves records from the earlier shared-data schema with no account assigned. They remain hidden from user accounts. Older browser-local records are not imported automatically. They are stored per browser profile and app origin under `habit-dashboard-hobbies-v1` and `habit-dashboard-journal-v1`.

To export a backup, open the app on the original origin, open the browser developer console, and evaluate:

```js
JSON.stringify(
  Object.fromEntries(
    ["habit-dashboard-hobbies-v1", "habit-dashboard-journal-v1"].map((key) => [
      key,
      localStorage.getItem(key),
    ]),
  ),
  null,
  2,
)
```

Copy the returned JSON into a private file before clearing anything; it may contain personal journal text. To reset only this legacy browser data on the same origin, run:

```js
localStorage.removeItem("habit-dashboard-hobbies-v1");
localStorage.removeItem("habit-dashboard-journal-v1");
```

This removes only those old browser-local copies. It does not delete database records, and clearing browser storage for a different origin or profile has no effect on them.

## Security

The app uses database-backed sessions with HttpOnly, SameSite=Lax cookies and generic password-reset responses. Password reset delivery is scheduled after the HTTP response, while login, registration, and reset abuse controls use shared MySQL-backed rate limits. Deploy behind HTTPS and a trusted reverse proxy, use a least-privilege MySQL account, and configure provider or ingress-level rate limits as defense in depth.
