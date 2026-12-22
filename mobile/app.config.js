// Adds what app.json cannot express: values from environment variables.
module.exports = ({ config }) => {
  const api = process.env.EXPO_PUBLIC_API_URL || '';
  // Installed builds block plain http and cannot reach a PC on your Wi-Fi.
  if (['preview', 'production'].includes(process.env.EAS_BUILD_PROFILE) && !api.startsWith('https://')) {
    throw new Error('EXPO_PUBLIC_API_URL must be the https address of your deployed backend for this build.');
  }
  const mapsKey = process.env.GOOGLE_MAPS_API_KEY;
  return {
    ...config,
    // Lets the app know whether this build has a Google Maps key; without one the Explore screen shows a list, not a map.
    extra: { ...(config.extra || {}), hasMaps: !!mapsKey },
    plugins: [...config.plugins, ...(mapsKey ? [['react-native-maps', { androidGoogleMapsApiKey: mapsKey }]] : [])],
  };
};
