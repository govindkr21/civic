import { supabase } from './supabase';

const API = process.env.EXPO_PUBLIC_API_URL!;

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

async function parse(res: Response) {
  if (!res.ok) {
    let msg = await res.text();
    try { const j = JSON.parse(msg); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new Error(msg.slice(0, 300));
  }
  return res.status === 204 ? null : res.json();
}

async function call(path: string, init: RequestInit) {
  return fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(await authHeader()), ...(init.headers || {}) },
  });
}

// Remembers the last answer for each screen so it appears instantly while fresh data loads. Cleared on login/logout.
const memo = new Map<string, any>();
supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT' || e === 'SIGNED_IN') memo.clear(); });
export const clearCache = () => memo.clear();
export async function apiSWR<T = any>(path: string, onData: (d: T, fresh: boolean) => void): Promise<T> {
  if (memo.has(path)) onData(memo.get(path), false);
  const d = await api<T>(path);
  memo.set(path, d); onData(d, true);
  return d;
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await call(path, init);
  if (res.status === 401) {
    // Session may have expired: refresh once, then retry; if still rejected, send the user back to login.
    const { data } = await supabase.auth.refreshSession();
    if (data.session) res = await call(path, init);
    if (res.status === 401) { await supabase.auth.signOut(); throw new Error('Your session expired. Please log in again.'); }
  }
  return parse(res);
}

// fetch() in this SDK rejects React Native-style file parts ("Unsupported FormDataPart"),
// so upload through XMLHttpRequest, which supports { uri, name, type } natively.
function xhrUpload(uri: string, headers: Record<string, string>): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', { uri, name: 'evidence.jpg', type: 'image/jpeg' } as any);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/media`);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new Error('Network error while uploading the photo'));
    xhr.timeout = 60000;
    xhr.ontimeout = () => reject(new Error('Photo upload timed out'));
    xhr.send(form as any);
  });
}

export async function uploadImage(uri: string): Promise<{ url: string; type: string }> {
  let r = await xhrUpload(uri, await authHeader());
  if (r.status === 401) { await supabase.auth.refreshSession(); r = await xhrUpload(uri, await authHeader()); }
  if (r.status < 200 || r.status >= 300) {
    let msg = r.text;
    try { const j = JSON.parse(msg); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new Error(msg.slice(0, 300));
  }
  return JSON.parse(r.text);
}

/** Unauthenticated calls (sign-up / login): no token, no 401 sign-out handling. */
export async function publicApi<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
  return parse(res);
}
