# Civic Vigilance: Play Console answers (copy and paste)

## 1. Create app
- App name: Civic Vigilance
- Default language: English (India) or English (United States)
- App or game: App
- Free or paid: Free
- Package name (from the build): com.civicvigilance.app

## 2. Store listing
- Short description (80 max):
  Report local civic problems with a photo and location. The people's voice.
- Full description: copy from web-page/play-store/listing.md
- App icon: store-assets/icon-512.png
- Feature graphic: store-assets/feature-graphic.png
- Phone screenshots: 2 to 8, take them from the installed app (feed, create report, Explore map with Analytics, My Reports)
- Category: Social
- Contact email: civicvigilance96@gmail.com
- Website: https://civic-web-page.vercel.app

## 3. App content
| Form | Answer |
|---|---|
| Privacy policy | https://civic-web-page.vercel.app/privacy |
| Account deletion URL | https://civic-web-page.vercel.app/delete-account |
| Data deletion: also delete some data without deleting the account? | No |
| Child safety standards URL | https://civic-web-page.vercel.app/child-safety |
| Child safety contact | civicvigilance96@gmail.com |
| Ads | No, the app does not contain ads |
| Target audience | 18 and over |
| Government app | No |
| News app | No |
| Health / financial features | None |
| Advertising ID | No |

## 4. App access (give the reviewers a login)
- Create an account in the app with an email and password only for the reviewers, for example review.civicvigilance@gmail.com
- Choose "All or some functionality is restricted", add the email and password and these instructions:
  "Log in with the email and password. Tap + to create a report (take a photo, allow location). The Explore tab shows the map and the Analytics button."
- Do NOT use your own personal account or the admin account.

## 5. Content rating questionnaire
- Category: Social / communication app
- Users can interact or share content: Yes
- Users can share their location: Yes
- Violence, sexual content, drugs, gambling: No
- The app has user reporting and blocking tools: Yes (Report and Block exist in the app)

## 6. Data safety
Does the app collect or share user data? Yes. Is all data encrypted in transit? Yes. Can users ask for deletion? Yes (in the app and at the delete-account page).

| Data type | Collected | Shared | Purpose | Optional |
|---|---|---|---|---|
| Name, email address, user IDs | Yes | No | Account management | No |
| Phone number | Yes | No | Account management | Yes |
| Precise location | Yes | No | App functionality | No (needed for reports) |
| Approximate location | Yes | No | App functionality | No |
| Photos | Yes | No | App functionality | No (needed for reports) |
| Other user-generated content (captions, comments) | Yes | No | App functionality | Yes |
| Device or other IDs (push token) | Yes | No | App functionality | Yes |

Notes for the form:
- Some data is kept for 180 days after deletion because of legal requirements.
- The map uses OpenStreetMap tiles; AI, storage (Cloudinary) and database (Supabase) providers act as service providers.
- Posting to X (Twitter) happens only when the user chooses it.

## 7. Release
- Testing, Closed testing, Create release, upload the .aab (Android app bundle)
- Release name: 1.0.0 (1)
- Release notes:
  First release of Civic Vigilance: report local civic issues with a photo and location, explore issues near you on a map with analytics, post anonymously or with your name, and share to your own X account.
- Personal developer accounts: run the closed test with at least 12 testers for 14 days before applying for Production.

## 8. Before pressing Submit
- [ ] Railway plan upgraded (the free trial ends and the backend stops)
- [ ] Test account for reviewers created and working
- [ ] Privacy, delete-account and child-safety pages open in a browser
- [ ] The .aab was built AFTER the latest commit (see git log)
- [ ] Google sign-in: provider enabled in Supabase; the consent screen is published (In production)
