import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { c } from '../theme';

const SIZE = 180; // same as imageWidth of the native splash in app.json, so the hand-over is invisible
const TURNS = 4;

/** Opening animation: the logo spins fast, slows down, locks in place, then fades into the app. */
export default function Intro({ ready, onReveal, onDone }: { ready: boolean; onReveal: () => void; onDone: () => void }) {
  const spin = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const [loaded, setLoaded] = useState(false);
  const [landed, setLanded] = useState(false);

  useEffect(() => {
    if (!loaded) return;
    SplashScreen.hide();
    Animated.sequence([
      // ease-out: full speed at the start, gradually slowing to a stop
      Animated.timing(spin, { toValue: 1, duration: 2800, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      // small "click" as it locks
      Animated.timing(scale, { toValue: 1.12, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start(() => setLanded(true));
  }, [loaded, spin, scale]);

  useEffect(() => {
    if (!landed || !ready) return;
    onReveal();
    Animated.timing(fade, { toValue: 0, duration: 450, useNativeDriver: true }).start(onDone);
  }, [landed, ready]);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${TURNS * 360}deg`] });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center', opacity: fade, zIndex: 10 }]}>
      <Animated.Image source={require('../../assets/logo.png')} fadeDuration={0} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)}
        style={{ width: SIZE, height: SIZE, transform: [{ rotate }, { scale }] }} />
    </Animated.View>
  );
}
