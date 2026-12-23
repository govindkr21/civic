import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Dimensions, Easing, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '../supabase';
import { signInWithGoogle, signInWithX } from '../auth';
import { publicApi } from '../api';
import { Logo } from '../components/Logo';
import { c } from '../theme';
import { openPage } from '../web';

const { width: W } = Dimensions.get('window');
const GREEN = '#0F6B4F';

// Deterministic skyline: [width, height] per building
const BUILDINGS: [number, number][] = [[46, 90], [38, 140], [54, 110], [34, 170], [50, 120], [42, 150], [56, 100], [36, 130], [48, 160], [40, 105]];

function Skyline() {
  let x = -10;
  return (
    <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 190 }} pointerEvents="none">
      {BUILDINGS.map(([bw, bh], i) => {
        const left = x; x += bw + 3;
        const cols = Math.floor(bw / 12), rows = Math.floor(bh / 18);
        return (
          <View key={i} style={{ position: 'absolute', bottom: 0, left, width: bw, height: bh, backgroundColor: i % 2 ? '#2F6482' : '#3B7595', borderTopLeftRadius: 3, borderTopRightRadius: 3, padding: 5 }}>
            {Array.from({ length: rows }).map((_, r) => (
              <View key={r} style={{ flexDirection: 'row', marginBottom: 7 }}>
                {Array.from({ length: cols }).map((__, cc) => (
                  <View key={cc} style={{ width: 5, height: 7, marginRight: 5, borderRadius: 1, backgroundColor: (i * 7 + r * 3 + cc) % 4 === 0 ? '#FFE9A8' : 'rgba(255,255,255,0.12)' }} />
                ))}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function Cloud({ top, size, delay, duration }: { top: number; size: number; delay: number; duration: number }) {
  const x = useRef(new Animated.Value(-120)).current;
  useEffect(() => {
    Animated.loop(Animated.timing(x, { toValue: W + 120, duration, delay, easing: Easing.linear, useNativeDriver: true })).start();
  }, [x, delay, duration]);
  return <Animated.View style={{ position: 'absolute', top, transform: [{ translateX: x }], opacity: 0.55 }}><Ionicons name="cloud" size={size} color="#fff" /></Animated.View>;
}

/** The logo hovers gently above the city. */
function FloatingLogo({ size }: { size: number }) {
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ])).start();
  }, [bob]);
  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -8] });
  return <Animated.View style={{ transform: [{ translateY }] }}><Logo size={size} /></Animated.View>;
}

export default function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [uStatus, setUStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kb, setKb] = useState(false);
  const rise = useRef(new Animated.Value(420)).current;
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setKb(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKb(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  useEffect(() => {
    Animated.parallel([
      Animated.timing(appear, { toValue: 1, duration: 700, delay: 150, useNativeDriver: true }),
      Animated.spring(rise, { toValue: 0, delay: 150, friction: 9, useNativeDriver: true }),
    ]).start();
  }, [rise, appear]);

  useEffect(() => {
    const u = username.trim().toLowerCase();
    if (mode !== 'register' || u.length < 3) { setUStatus(null); return; }
    const t = setTimeout(async () => {
      try { const r = await publicApi(`/auth/username-available?u=${encodeURIComponent(u)}`); setUStatus({ ok: r.available, msg: r.available ? 'Username is available' : r.reason }); }
      catch { setUStatus(null); }
    }, 450);
    return () => clearTimeout(t);
  }, [username, mode]);

  async function submit() {
    const em = email.trim().toLowerCase();
    const uname = username.trim().toLowerCase();
    if (mode === 'login') {
      if (em.length < 3) return Alert.alert('Username or email needed', 'Type your username or email address.');
      if (!password) return Alert.alert('Password needed', 'Type your password.');
    } else {
      if (!fullName.trim()) return Alert.alert('Name needed', 'Type your full name.');
      if (!/^[a-z0-9_.]{3,20}$/.test(uname)) return Alert.alert('Username', 'Choose a username of 3-20 characters: letters, numbers, dots or underscores.');
      if (!em.includes('@')) return Alert.alert('Email needed', 'Type your full email address (for example name@gmail.com).');
      if (password.length < 6) return Alert.alert('Password needed', 'Use a password of at least 6 characters.');
    }
    setBusy(true);
    try {
      let identifier = em;
      if (mode === 'register') {
        await publicApi('/auth/register', { method: 'POST', body: JSON.stringify({ full_name: fullName.trim(), username: uname, email: em, password }) });
        identifier = uname;
      }
      const tok = await publicApi('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) });
      const { error } = await supabase.auth.setSession({ access_token: tok.access_token, refresh_token: tok.refresh_token });
      if (error) throw error;
    } catch (e: any) {
      Alert.alert(mode === 'login' ? 'Could not log in' : 'Could not create account', e.message);
    } finally { setBusy(false); }
  }

  async function google() {
    try { setBusy(true); await signInWithGoogle(); }
    catch (e: any) { Alert.alert('Google sign-in', e.message); }
    finally { setBusy(false); }
  }

  async function xLogin() {
    try { setBusy(true); await signInWithX(); }
    catch (e: any) { Alert.alert('X sign-in', e.message); }
    finally { setBusy(false); }
  }

  return (
    <View style={{ flex: 1 }}>
      <LinearGradient colors={[c.sky, '#B5E0F2', '#E3F4FC']} style={StyleSheet.absoluteFill} />
      <Cloud top={70} size={54} delay={0} duration={26000} />
      <Cloud top={140} size={38} delay={6000} duration={32000} />
      <Cloud top={40} size={30} delay={12000} duration={22000} />
      <Skyline />
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: kb ? 300 : 0 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Animated.View style={{ alignItems: 'center', paddingTop: kb ? 34 : 60, height: kb ? 130 : 270, opacity: appear }}>
          <FloatingLogo size={kb ? 56 : 120} />
          <Text style={[s.brand, kb && { fontSize: 22, marginTop: 6 }]}>Civic Vigilance</Text>
          {!kb && <Text style={s.tag}>The People’s Voice</Text>}
        </Animated.View>
        <Animated.View style={[s.card, { transform: [{ translateY: rise }] }]}>
          <View style={s.seg}>
            {(['login', 'register'] as const).map((m) => (
              <Pressable key={m} onPress={() => setMode(m)} style={[s.segBtn, mode === m && s.segOn]}>
                <Text style={[s.segTxt, mode === m && { color: '#fff' }]}>{m === 'login' ? 'Log in' : 'Create account'}</Text>
              </Pressable>
            ))}
          </View>
          {mode === 'register' && (
            <View style={s.field}><Ionicons name="person-outline" size={20} color="#6B7280" />
              <TextInput style={s.input} placeholder="Full name" placeholderTextColor="#9CA3AF" value={fullName} onChangeText={setFullName} maxLength={60} /></View>
          )}
          {mode === 'register' && (
            <View>
              <View style={s.field}><Ionicons name="at-outline" size={20} color="#6B7280" />
                <TextInput style={s.input} placeholder="Username" placeholderTextColor="#9CA3AF" autoCapitalize="none" autoCorrect={false}
                  value={username} onChangeText={(t) => setUsername(t.replace(/\s/g, ''))} maxLength={20} /></View>
              {uStatus && <Text style={{ color: uStatus.ok ? '#0F6B4F' : '#C62828', fontSize: 12, marginTop: -6, marginBottom: 8, marginLeft: 6 }}>{uStatus.ok ? '✓ ' : '✕ '}{uStatus.msg}</Text>}
            </View>
          )}
          <View style={s.field}><Ionicons name={mode === 'login' ? 'person-circle-outline' : 'mail-outline'} size={20} color="#6B7280" />
            <TextInput style={s.input} placeholder={mode === 'login' ? 'Username or email' : 'Email address'} placeholderTextColor="#9CA3AF" autoCapitalize="none" autoCorrect={false}
              keyboardType={mode === 'login' ? 'default' : 'email-address'} value={email} onChangeText={setEmail} /></View>
          <View style={s.field}><Ionicons name="lock-closed-outline" size={20} color="#6B7280" />
            <TextInput style={s.input} placeholder={mode === 'login' ? 'Password' : 'Password (6+ characters)'} placeholderTextColor="#9CA3AF" autoCapitalize="none" autoCorrect={false}
              secureTextEntry={!show} value={password} onChangeText={setPassword} />
            <Pressable onPress={() => setShow(!show)} hitSlop={10}><Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color="#6B7280" /></Pressable></View>
          <Pressable onPress={submit} disabled={busy} style={[s.primary, busy && { opacity: 0.6 }]}>
            <Text style={s.primaryTxt}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}</Text>
          </Pressable>
          <View style={s.or}><View style={s.line} /><Text style={{ color: '#9CA3AF', marginHorizontal: 10 }}>or</Text><View style={s.line} /></View>
          <Pressable onPress={google} disabled={busy} style={s.google}>
            <Ionicons name="logo-google" size={20} color="#DB4437" /><Text style={s.googleTxt}>Continue with Google</Text>
          </Pressable>
          <Pressable onPress={xLogin} disabled={busy} style={[s.google, { marginTop: 10 }]}>
            <Ionicons name="logo-twitter" size={20} color="#111827" /><Text style={s.googleTxt}>Continue with X</Text>
          </Pressable>
          <Text style={s.small}>By continuing you confirm you are 18 or over and agree to the{' '}
            <Text style={s.link} onPress={() => openPage('terms')}>Terms of Use</Text> and{' '}
            <Text style={s.link} onPress={() => openPage('privacy')}>Privacy Policy</Text>. You can report anonymously at any time.</Text>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  brand: { color: '#111827', fontSize: 30, fontWeight: '800', marginTop: 14 },
  tag: { color: '#1F2937', marginTop: 4 },
  card: { marginTop: 'auto', backgroundColor: '#fff', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, paddingBottom: 30, minHeight: 380 },
  seg: { flexDirection: 'row', backgroundColor: '#EEF2F0', borderRadius: 14, padding: 4, marginBottom: 16 },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' },
  segOn: { backgroundColor: GREEN },
  segTxt: { fontWeight: '700', color: '#4B5563' },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14, paddingHorizontal: 14, marginBottom: 12, backgroundColor: '#FAFBFA' },
  input: { flex: 1, paddingVertical: 13, paddingHorizontal: 10, fontSize: 15, color: '#111827' },
  primary: { backgroundColor: GREEN, borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 4 },
  primaryTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
  or: { flexDirection: 'row', alignItems: 'center', marginVertical: 14 },
  line: { flex: 1, height: 1, backgroundColor: '#E5E7EB' },
  google: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 14, paddingVertical: 14 },
  googleTxt: { fontWeight: '700', color: '#111827', fontSize: 15 },
  link: { color: GREEN, textDecorationLine: 'underline' },
  small: { color: '#9CA3AF', fontSize: 11, textAlign: 'center', marginTop: 14 },
});
