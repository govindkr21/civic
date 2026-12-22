// Adds what app.json cannot express: checks on environment variables.
module.exports = ({ config }) => {
  const api = process.env.EXPO_PUBLIC_API_URL || '';
  // Installed builds block plain http and cannot reach a PC on your Wi-Fi.
  if (['preview', 'production'].includes(process.env.EAS_BUILD_PROFILE) && !api.startsWith('https://')) {
    throw new Error('EXPO_PUBLIC_API_URL must be the https address of your deployed backend for this build.');
  }
  return config;
};
