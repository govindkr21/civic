import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

/** Google sign-in through Supabase (one-time setup in the Supabase dashboard). */
export const signInWithGoogle = () => signInWith('google');

async function signInWith(provider: 'google'): Promise<void> {
  const name = 'Google';
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') {
    // Say why, instead of failing silently: the app never got the return link from the browser.
    if (res.type === 'cancel' || res.type === 'dismiss') throw new Error(`The Google window closed before the login finished (${res.type}).\n\nIf you did not close it yourself, the app was not given the return link.\nReturn address used: ${redirectTo}`);
    throw new Error(`Google sign-in did not finish (${res.type}).`);
  }
  const frag = res.url.includes('#') ? res.url.split('#')[1] : res.url.split('?')[1] || '';
  const params = new URLSearchParams(frag);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) {
    const why = params.get('error_description')?.replace(/\+/g, ' ') || params.get('error');
    throw new Error(`${why || `${name} sign-in was not completed`}\n\nReturned to: ${res.url.split(/[?#]/)[0]}`);   // never shows tokens
  }
  const { error: e2 } = await supabase.auth.setSession({ access_token, refresh_token });
  if (e2) throw e2;
}
