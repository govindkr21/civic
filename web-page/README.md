# Civic Vigilance website

Plain HTML, CSS and JavaScript. No build step.

## Run it
The backend serves this folder: start the API and open http://localhost:8000/

Set these in `backend/.env`; the pages show "[not configured]" until you do:
`PUBLISHER_NAME`, `PUBLISHER_ADDRESS`, `SUPPORT_EMAIL`, `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, `PLAY_STORE_URL` (after launch).

Run `alembic upgrade head` once (adds the 180-day registration table). Account deletion fails without it.

For "delete with Google", add `https://<your-host>/delete-account` to Supabase → Authentication → URL Configuration → Redirect URLs.

To host this folder elsewhere instead, fill in `config.js` and add the site's address to `CORS_ORIGINS`.

## Before launch
- Have a lawyer review the legal pages. They are drafts.
- Appoint a grievance officer in India and watch that inbox daily: some timelines are 2 to 3 hours.
- IT Rules ask you to remind users of the rules at least every three months. Nothing does this automatically yet.
- Most DPDP Act duties are due to apply from about May 2027, including offering the notice in Indian languages on request.
