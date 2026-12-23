import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

/** Sign-in through Supabase with Google or X. Each provider needs its one-time setup in the Supabase dashboard. */
export const signInWithGoogle = () => signInWith('google');
export const signInWithX = () => signInWith('x');

async function signInWith(provider: 'google' | 'x'): Promise<void> {
  const name = provider === 'x' ? 'X' : 'Google';
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return; // user closed the browser
  const frag = res.url.includes('#') ? res.url.split('#')[1] : res.url.split('?')[1] || '';
  const params = new URLSearchParams(frag);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) throw new Error(params.get('error_description')?.replace(/\+/g, ' ') || `${name} sign-in was not completed`);
  const { error: e2 } = await supabase.auth.setSession({ access_token, refresh_token });
  if (e2) throw e2;
}
