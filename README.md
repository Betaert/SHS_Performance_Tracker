# Academic Records — free Cloudflare Pages + D1 edition

This edition keeps the existing Academic Records interface and moves account and examination data out of browser storage into a shared Cloudflare D1 database. It is designed for Cloudflare's Free plan and has no Render paid services, no paid database, and no monthly subscription requirement within the published free quotas.

## What is stored where

- `index.html`: the existing frontend, with API calls directed to same-origin `/api/...` routes.
- `functions/api/[[path]].js`: server-side account authentication and records API (Cloudflare Pages Function).
- `schema.sql`: D1 SQLite schema.
- Cloudflare D1: central hosted database for students, password hashes, sessions and marks. It is not a public `.json` file in the website folder.

The browser's localStorage contains only the random login session token. Student accounts and examination marks are stored centrally in D1 and can be retrieved from another device by signing in.

## Free-plan characteristics and limitations

Cloudflare's published Workers Free / D1 allowances currently include 5 GB total D1 storage, 5 million rows read per day and 100,000 rows written per day; the free D1 limit is 500 MB per database and 10 databases per account. Check current limits before launch because provider terms can change. D1 does not have a documented inactivity-based database expiry. Free Time Travel recovery is 7 days. Free Workers have a 100,000-request-per-day account limit and 10 ms CPU time per invocation.

Free service is not an eternal guarantee: provider policy, account closure, abuse suspension, accidental deletion, quota exhaustion, or service changes can still interrupt access. Export independent backups regularly. No service can promise indefinite retention without qualification.

## Deploy using GitHub as source and Cloudflare Pages as host

GitHub Pages itself cannot execute server-side functions or write to a hosted file. Therefore, keep the source code in GitHub but connect the repository to Cloudflare Pages, which can serve the static website and run the API functions on the same origin for free.

1. Create a free Cloudflare account at https://dash.cloudflare.com/sign-up.
2. Push the contents of this folder to the root of a GitHub repository.
3. In Cloudflare Dashboard, open **Workers & Pages → Create → Pages → Connect to Git** and select the repository.
4. For a plain HTML site, choose no framework. Set the build command to blank (or `exit 0`) and the build output directory to `.`.
5. Create a D1 database: **Workers & Pages → D1 SQL Database → Create database**. Name it `academic-records-db`.
6. Open the database's Console and execute the complete contents of `schema.sql`.
7. In the Cloudflare Pages project, open **Settings → Functions → D1 database bindings**. Add a binding with variable name `DB` and select `academic-records-db`.
8. Redeploy the Pages project so the binding is available to Functions.
9. Open `https://YOUR-PAGES-SITE.pages.dev/api/health`. Expected response: `{"status":"ok"}`.
10. Test account creation, sign-in, sign-out, another-device sign-in, mark saving and mark-lock enforcement before entering real student records.

`wrangler.toml` is provided for local Wrangler development. In the Cloudflare dashboard deployment, the D1 binding is configured in Pages project settings; the placeholder `database_id` in `wrangler.toml` must be replaced with your actual D1 database ID before using Wrangler CLI deployment.

## Security and data rules

- Passwords are never stored in plain text. They are derived server-side using PBKDF2-HMAC-SHA-256 with a unique random salt and 310,000 iterations. This is deliberately stronger than a single fast SHA-256 hash.
- Session tokens are random; only their SHA-256 hashes are stored in D1.
- Sessions expire after 30 days and require a fresh login. Account and academic records do not expire due to inactivity.
- Marks are write-once at the database level using a primary key over student/year/semester/subject. There is no student-facing update or delete route.
- The name + class + password combination proves knowledge of a password, not a student's real-world identity. For public registration, add school-issued invitation codes or administrator approval before launch.
- Add a documented admin recovery/correction process before treating these as official school records.
- The existing interface is preserved; the only frontend logic change is routing its API requests to the same-origin Cloudflare Pages Functions endpoint.

## API routes

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/records`
- `POST /api/records/:year/:semester`
- `GET /api/health`
