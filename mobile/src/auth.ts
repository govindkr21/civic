import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

/** Google sign-in through Supabase. Needs the one-time setup in docs/google-signin-setup.md */
export async function signInWithGoogle(): Promise<void> {
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return; // user closed the browser
  const frag = res.url.includes('#') ? res.url.split('#')[1] : res.url.split('?')[1] || '';
  const params = new URLSearchParams(frag);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) throw new Error(params.get('error_description')?.replace(/\+/g, ' ') || 'Google sign-in was not completed');
  const { error: e2 } = await supabase.auth.setSession({ access_token, refresh_token });
  if (e2) throw e2;
}
