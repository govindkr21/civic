# Run & setup

## Run
- API + embedded worker: `cd backend; .\.venv\Scripts\activate; uvicorn app.main:app --host 0.0.0.0 --reload`
- Standalone worker (production): set `RUN_EMBEDDED_WORKER=false`, run `python -m app.workers.dispatcher`
- Mobile: `cd mobile; npx expo start` (phone on same Wi-Fi; `EXPO_PUBLIC_API_URL` in `mobile/.env`)
- Admin: `cd admin-dashboard; npm run dev` -> http://localhost:5173
- Migrations: `cd backend; alembic upgrade head`

## First admin
Register in the app, then in the Supabase SQL editor:
`update profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');`

## Keys that switch features on (backend/.env)
| Feature | Keys | Without them |
|---|---|---|
| Cloudinary media | CLOUDINARY_* | Supabase Storage is used |
| AI analysis | ANTHROPIC_API_KEY | Reports are held for moderator review |
| X publishing | X_CLIENT_ID/SECRET/REDIRECT_URI, TOKEN_ENCRYPTION_KEY | Jobs stay pending; connect returns 503 |
| Official X account | Admin calls GET /social/x/connect?official=true | Official jobs stay pending |
| Push | Expo push (EAS build + FCM credentials) | In-app notifications only |

## Publishing rules
Anonymous reports can never use personal X. AI never publishes. Official posts need a reviewer's approval.
Reports with no AI result or an AI review flag are held (`flagged_for_review`) until a moderator publishes them.

## Release build (Android)
Needs Node 22.13 or newer and a free Expo account.
1. Deploy the backend somewhere with an https address. Set `ENVIRONMENT` and `PUBLIC_BASE_URL` there, and keep `.env` secrets on the server.
2. `cd mobile; npx eas-cli@latest init`
3. In the EAS project's environment variables, for both `preview` and `production`, set `EXPO_PUBLIC_API_URL` (include the same path as in `mobile/.env`), `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` and `GOOGLE_MAPS_API_KEY` (the Explore map needs it in an installed app).
4. Test APK: `npx eas-cli@latest build -p android --profile preview`
5. Play Store bundle: `npx eas-cli@latest build -p android --profile production`

Push notifications also need FCM credentials in EAS. Before store submission, publish a privacy policy and link it in the app.

## Production checklist (security)
- Apply migrations before deploying: `cd backend; alembic upgrade head` (0007 locks the `alembic_version` table).
- Server environment: `ENVIRONMENT=production` (hides API docs), `CORS_ORIGINS=["https://<dashboard-host>"]`, `PUBLIC_BASE_URL=https://<api-host>`, `FORWARDED_ALLOW_IPS=<proxy address>`.
- Run one API process: rate limits are kept in memory.
- Turn on email verification (needs SMTP). Today sign-up accepts any email address without proof.
- In Supabase Auth, either disable direct sign-ups or review the sign-up rate limits.
- Rotate every key in `backend/.env` if it has ever been shared, and keep production keys separate from development keys.
- Publish a privacy policy covering photos, location, AI processing and account deletion.

## Changed behaviour after the security audit
- Caption and description are locked once a report is submitted for publishing; rejected reports cannot be republished.
- Public latitude/longitude are rounded to about 110 m. Reviewers still see the exact point.
- Deleting a report or account also deletes its stored photos.
- Publishing jobs fail after 5 attempts (retry from the dashboard) instead of waiting for ever.
- Official X account: an admin connects it as before. Personal X connections are confirmed by the app.

## Store compliance
- Set `PUBLISHER_NAME`, `PUBLISHER_ADDRESS`, `SUPPORT_EMAIL`, `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL` in the server environment; they appear on `/privacy`, `/terms`, `/help` and `/delete-account`.
- The website is in `web-page/` and the API serves it. Play Console values are in `web-page/play-store/listing.md`.
- Build the image from the repository root: `docker build -f backend/Dockerfile .`
- The legal text in `web-page/` is a draft. Have it reviewed.
- Check the "Flagged by users" tab in the admin dashboard daily; Play expects reports to be handled promptly.
- If Gemini is on its free tier, Google may use submitted content to improve its products. Use a paid tier for real users.
