import { Image } from 'react-native';

export function Logo({ size = 64 }: { size?: number }) {
  return <Image source={require('../../assets/logo.png')} style={{ width: size, height: size }} fadeDuration={0} />;
}

/** Full horizontal logo, used inside the app. */
export function Wordmark({ height = 40 }: { height?: number }) {
  return (
    <Image source={require('../../assets/wordmark.png')} resizeMode="contain" accessibilityLabel="Civic Vigilance, the people's voice"
      style={{ height, width: height * (1478 / 325), maxWidth: '100%' }} />
  );
}
