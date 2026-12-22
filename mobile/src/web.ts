import * as WebBrowser from 'expo-web-browser';

// The website is hosted separately (e.g. Vercel). Falls back to the backend address if EXPO_PUBLIC_SITE_URL is not set.
const SITE = (process.env.EXPO_PUBLIC_SITE_URL || process.env.EXPO_PUBLIC_API_URL || '').replace('/api/v1', '').replace(/\/$/, '');

/** Public pages: privacy, terms, help. */
export const openPage = (page: 'privacy' | 'terms' | 'help') => WebBrowser.openBrowserAsync(`${SITE}/${page}`);
