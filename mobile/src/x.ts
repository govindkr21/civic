import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { api } from './api';

/** Connects the user's X account. Returns false if they closed the browser. */
export async function connectXAccount(): Promise<boolean> {
  // The app tells the server where to come back to: its own link in an installed app, or Expo Go while testing.
  const back = Linking.createURL('x');
  const { url } = await api(`/social/x/connect?return_to=${encodeURIComponent(back)}`);
  const res = await WebBrowser.openAuthSessionAsync(url, back);
  if (res.type !== 'success') return false;
  const claim = res.url.match(/[?&]claim=([^&#]+)/)?.[1];
  if (!claim) throw new Error('X did not complete the connection. Please try again.');
  // The server saves the account only for the signed-in user who started the connection.
  await api('/social/x/confirm', { method: 'POST', body: JSON.stringify({ claim: decodeURIComponent(claim) }) });
  return true;
}

/** Opens X with the post already written; the user only taps "Post". Needs no X API access at all. */
export function postOnX(r: { caption?: string; report_number: string }) {
  const base = (process.env.EXPO_PUBLIC_API_URL || '').replace('/api/v1', '');
  const text = `${String(r.caption || 'Civic issue reported').slice(0, 200)} #CivicVigilance`;
  return Linking.openURL(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${base}/r/${r.report_number}`)}`);
}
