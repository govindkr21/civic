# Google Play setup

Replace <host> with your https address.

## Store listing
- App name: Civic Vigilance
- Short description (80 max): Report local civic problems with a photo and location. The people's voice.
- Full description:

Civic Vigilance helps you bring local problems into view.

• Photograph a pothole, garbage heap, broken streetlight, water leak or other civic issue
• Tag the location and check the AI-suggested caption before posting
• Post with your name or anonymously
• Explore issues near you on a map and follow their status
• Share to your own X account
• Report or block content, and delete your account at any time

Civic Vigilance is an independent service. It is not affiliated with or endorsed by any government body, and it is not an emergency service (call 112). To file an official complaint with the Government of India, use https://pgportal.gov.in

- Category: Social (this brings in the Child Safety Standards requirement)
- Contact email: your SUPPORT_EMAIL
- Website: https://<host>/

## Graphics
- App icon: icon-512.png
- Feature graphic: feature-graphic.png (1024 x 500)
- Phone screenshots: at least 2, taken from the real app (not included). Take them from the installed test build: feed, create report, Explore map with Analytics, My Reports.
- Ready-made images are in the repository folder store-assets/ (icon-512.png, feature-graphic.png).

## App content forms
- Privacy policy: https://<host>/privacy
- Account deletion URL: https://<host>/delete-account
- Child safety standards URL: https://<host>/child-safety
- Child safety contact: the grievance officer email
- Ads: No
- Target audience: 18 and over
- Government app: No
- Content rating: answer yes to user-generated content and location sharing
- App access: give reviewers a working test username and password

## Data safety (check against the build you upload)
Collected, encrypted in transit, deletion available:

| Data type | Purpose | Optional? |
|---|---|---|
| Name, email, user IDs | Account management | No |
| Precise and approximate location (including background, only if the user turns on Nearby problem alerts) | App functionality | Yes for background; required for reports |
| Photos | App functionality | No, for reports |
| Other user-generated content (descriptions, comments) | App functionality | Yes |
| Device or other IDs (push token) | App functionality | Yes |

- Declare that some data is retained for 180 days after deletion (legal requirement).
- AI, storage and database providers act as service providers. Posting to X is started by the user.
- The map uses OpenStreetMap tiles (loaded from tile.openstreetmap.org); the map provider sees the device IP address and the area shown. Credit: © OpenStreetMap contributors (shown on the map).
- Push notifications use Firebase Cloud Messaging; declare the device push token as collected for app functionality.

## Before uploading
- Check the merged Android manifest: remove any microphone or broad photo/video permission the app does not use.
- New personal developer accounts must run a closed test before production access; check the current tester count in Play Console.

## Background location (Nearby problem alerts)
Play Console, App content, Sensitive app permissions, Location permissions. Use these answers:
- Feature that needs it: "Nearby problem alerts". When the user has turned the feature on, the app tells them when a civic problem reported by someone else is within 250 m of where they are, even if the app is closed, and asks if it is still a problem.
- Why foreground location is not enough: the alert must reach the person while they walk or travel past the problem, with the app closed.
- Prominent disclosure: the in-app screen shown from Profile, Nearby problem alerts, before the permission request (text is in mobile/src/screens/ProfileScreen.tsx, function toggleAlerts). It is off by default and the user must tap "I agree, turn on".
- Video (30 s): open Profile, tap Nearby problem alerts, show the disclosure, tap agree, show the system permission prompt, then show a notification arriving and opening the report.
- Data: position is sent once per check to answer the question, is not stored, not shared, not used for ads. Say the same in the Data safety form (collected, not shared, optional, processed ephemerally if that option is offered).
- Permission declared in the manifest: ACCESS_BACKGROUND_LOCATION. No foreground service is used.
