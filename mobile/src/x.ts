import * as WebBrowser from 'expo-web-browser';
import { api } from './api';

/** Connects the user's X account. Returns false if they closed the browser. */
export async function connectXAccount(): Promise<boolean> {
  const { url } = await api('/social/x/connect');
  const res = await WebBrowser.openAuthSessionAsync(url, 'civicvigilance://');
  if (res.type !== 'success') return false;
  const claim = res.url.match(/[?&]claim=([^&#]+)/)?.[1];
  if (!claim) throw new Error('X did not complete the connection. Please try again.');
  // The server saves the account only for the signed-in user who started the connection.
  await api('/social/x/confirm', { method: 'POST', body: JSON.stringify({ claim: decodeURIComponent(claim) }) });
  return true;
}
