import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { api } from './api';

/** Connects the user's X account. Returns false if they closed the browser. */
export async function connectXAccount(): Promise<boolean> {
  // The app tells the server where to come back to: its own link in an installed app, or Expo Go while testing.
  const back = Linking.createURL('x');
  const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;   // Expo Go cannot open our own links
  const { url, state } = await api(`/social/x/connect?${inExpoGo ? 'expo_go=true' : `return_to=${encodeURIComponent(back)}`}`);
  const res = await WebBrowser.openAuthSessionAsync(url, back);
  if (res.type !== 'success') {
    // Expo Go, or the browser was closed by hand: ask the server whether the connection finished anyway.
    const r = await api(`/social/x/result?state=${encodeURIComponent(state)}`);
    if (r.error) throw new Error(`X could not be connected.\n\n${r.error}`);
    return !!r.connected;
  }
  const why = res.url.match(/[?&]why=([^&#]+)/)?.[1];
  const claim = res.url.match(/[?&]claim=([^&#]+)/)?.[1];
  if (!claim) throw new Error(why ? `X could not be connected.\n\n${decodeURIComponent(why)}` : 'X did not complete the connection. Please try again.');
  // The server saves the account only for the signed-in user who started the connection.
  await api('/social/x/confirm', { method: 'POST', body: JSON.stringify({ claim: decodeURIComponent(claim) }) });
  return true;
}

/** Opens X with the post already written; the user only taps "Post". Needs no X API access at all. */
export function postOnX(r: { caption?: string; report_number: string }) {
  const text = `${String(r.caption || 'Civic issue reported').slice(0, 200)} #CivicVigilance`;
  return Linking.openURL(`https://x.com/intent/post?text=${encodeURIComponent(text)}`);
}
