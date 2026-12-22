# Google sign-in setup (one time)

1. Google Cloud Console (console.cloud.google.com) -> create/select a project.
2. APIs & Services -> OAuth consent screen -> External -> fill app name + your email -> Save. Add yourself under "Test users".
3. APIs & Services -> Credentials -> Create credentials -> OAuth client ID -> Application type: **Web application**.
   Authorized redirect URI: `https://rezfpvoevfyeoenxgotz.supabase.co/auth/v1/callback`
   Copy the **Client ID** and **Client secret**.
4. Supabase -> Authentication -> Providers -> Google -> Enable -> paste Client ID + Secret -> Save.
5. Supabase -> Authentication -> URL Configuration -> Redirect URLs -> add:
   - `exp://192.168.1.6:8081/--/auth-callback`   (Expo Go; update the IP if your PC's address changes)
   - `civicvigilance://auth-callback`            (the real installed app)
6. In the app tap "Continue with Google".
