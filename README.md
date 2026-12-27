# Sarki Cedi ⇄ Naira Exchange

A compact, Wise-inspired Sarki converter with a Node.js backend and FreeDB MySQL storage.

## Project layout

- `public/index.html` — public converter and hidden admin UI
- `server.js` — API, admin session, database initialization
- `package.json` — Node dependencies

## 1. Create the FreeDB database

1. Create and verify your account at https://freedb.tech/register
2. Create a free MySQL database.
3. Copy its host, port, database name, username and password from the FreeDB dashboard.
4. Free Sandbox databases expire and are deleted 30 days after creation. The app's settings are tiny, but the database itself will still expire. Export/recreate it before expiry or upgrade to persistent hosting if you need uninterrupted operation.

## 2. Deploy as a Render Web Service (not Static Site)

This project needs a server to keep FreeDB credentials private. A Static Site cannot run `server.js`.

1. Push the contents of this folder to the root of a GitHub repository.
2. In Render choose **New → Web Service** and connect the repository.
3. Runtime: Node.
4. Build Command: `npm install`
5. Start Command: `npm start`
6. Add the environment variables below.
7. Deploy.

## 3. Render environment variables

Set these in Render → your Web Service → Environment. Never put database credentials or the admin password in `index.html` or GitHub.

| Key | Value |
|---|---|
| `DB_HOST` | Host shown by FreeDB, e.g. `sql.freedb.tech` |
| `DB_PORT` | `3306` |
| `DB_NAME` | Your FreeDB database name |
| `DB_USER` | Your FreeDB username |
| `DB_PASSWORD` | Your FreeDB database password |
| `ADMIN_PASSWORD` | A strong, unique admin password |
| `SESSION_SECRET` | A long random secret (at least 32 random characters) |
| `NODE_ENV` | `production` |

The database connection is configured without TLS. This is simpler, but database traffic is not encrypted between Render and FreeDB. If FreeDB requires encrypted connections, startup will fail; in that case SSL must be enabled using FreeDB’s supported connection settings.

The server creates the `sarki_exchange_settings` table and inserts the initial rates on first startup. Defaults:
- GHS → NGN: `122.218`
- NGN → GHS: `0.008182`
- WhatsApp: `2349123040739`

If you create a fresh FreeDB database, the defaults are inserted again.

## 4. Admin access

Click anywhere on the public website 7 times within 7 seconds. This only reveals the login panel; it is not the security mechanism. The server verifies `ADMIN_PASSWORD`, limits repeated login attempts, and stores an HTTP-only session cookie.

## 5. Changing rates

The admin page contains separate fields for:
- GHS → NGN (Naira received for GH₵1)
- NGN → GHS (Cedis received for ₦1)
- WhatsApp contact number

Saving overwrites the single settings row. No exchange-rate history is stored.

## Notes

- The displayed rates are your manually entered trading rates, not live market rates.
- The free FreeDB sandbox expires after 30 days. The app does not preserve data after FreeDB deletes that database.
- The Render service must be a **Web Service**. A Static Site will not execute this backend.
