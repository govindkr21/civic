import * as WebBrowser from 'expo-web-browser';

const SITE = (process.env.EXPO_PUBLIC_API_URL || '').replace('/api/v1', '');

/** Public pages served by the backend. */
export const openPage = (page: 'privacy' | 'terms' | 'help') => WebBrowser.openBrowserAsync(`${SITE}/${page}`);
