import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/supabase';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as SplashScreen from 'expo-splash-screen';
import Intro from './src/components/Intro';
import { Wordmark } from './src/components/Logo';
import { c } from './src/theme';
import HomeScreen from './src/screens/HomeScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import Placeholder from './src/screens/Placeholder';
import AuthScreen from './src/screens/AuthScreen';
import SetupProfile from './src/screens/SetupProfile';
import { TabBar, TABS } from './src/components/TabBar';
import { Slide } from './src/components/Slide';
import { NearbyAlert } from './src/components/NearbyAlert';
import * as ExpoNotifications from 'expo-notifications';
import { api } from './src/api';
import { Nav, NavCtx } from './src/nav';
import Explore from './src/screens/Explore';
import ReportCreate from './src/screens/ReportCreate';
import AIPreview from './src/screens/AIPreview';
import PublishScreen from './src/screens/PublishScreen';
import ReportDetails from './src/screens/ReportDetails';
import MyReports from './src/screens/MyReports';
import Notifications from './src/screens/Notifications';
import BlockedUsers from './src/screens/BlockedUsers';
import SearchScreen from './src/screens/SearchScreen';

SplashScreen.preventAutoHideAsync();

type Screen = { name: string; params?: any };

function Shell() {
  const [profile, setProfile] = useState<any>(undefined);
  const loadProfile = () => api('/users/me').then(setProfile).catch(() => setProfile(null));
  useEffect(() => { loadProfile(); }, []);
  const [tab, setTab] = useState('home');
  const [stack, setStack] = useState<Screen[]>([]);
  const [unread, setUnread] = useState(0);

  const nav: Nav = {
    go: (name, params, replace) => setStack((st) => (replace ? [...st.slice(0, -1), { name, params }] : [...st, { name, params }])),
    back: () => setStack((st) => st.slice(0, -1)),
    tab: (k) => { setStack([]); setTab(k); },
  };

  // Android back button walks back through the app instead of closing it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length) { setStack((st) => st.slice(0, -1)); return true; }
      if (tab !== 'home') { setTab('home'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [stack.length, tab]);

  useEffect(() => {
    api('/notifications').then((n: any[]) => setUnread(n.filter((x) => !x.read).length)).catch(() => {});
  }, [stack.length, tab]);
  useEffect(() => { registerPush(); }, []);

  if (profile === undefined) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (profile && !profile.username) return <SetupProfile initialName={profile.display_name} onDone={loadProfile} />;
  const top = stack[stack.length - 1];
  // Pushed screens count as "further right" than any tab, so they slide in from the right and back out to the left.
  const order = top ? 100 + stack.length : Math.max(0, TABS.findIndex((t) => t.key === tab));
  const body = top ? <Slide k={`s${stack.length}${top.name}`} order={order}>{renderScreen(top)}</Slide> : (
    <>
      {tab !== 'explore' && tab !== 'search' && (
        <View style={s.header}>
          <View style={{ flex: 1, alignItems: 'flex-start', marginRight: 12 }}><Wordmark height={40} /></View>
          <Pressable onPress={() => nav.go('notifications')} hitSlop={10}>
            <Ionicons name="notifications-outline" size={24} color={c.text} />
            {unread > 0 && <View style={s.dot}><Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{unread}</Text></View>}
          </Pressable>
        </View>
      )}
      <Slide k={`t${tab}`} order={order}>
        {tab === 'home' && <HomeScreen />}
        {tab === 'explore' && <Explore />}
        {tab === 'search' && <SearchScreen />}
        {tab === 'profile' && <ProfileScreen />}
      </Slide>
      <TabBar active={tab} onChange={(k) => (k === 'report' ? nav.go('report') : nav.tab(k))} />
    </>
  );
  return <NavCtx.Provider value={nav}><View style={{ flex: 1 }}>{body}<NearbyAlert /></View></NavCtx.Provider>;
}

function renderScreen(sc: Screen) {
  switch (sc.name) {
    case 'aiPreview': return <AIPreview reportId={sc.params.reportId} />;
    case 'publish': return <PublishScreen reportId={sc.params.reportId} caption={sc.params.caption} />;
    case 'details': return <ReportDetails reportId={sc.params.reportId} />;
    case 'report': return <ReportCreate />;
    case 'map': return <Explore focus={sc.params} />;
    case 'notifications': return <Notifications />;
    case 'saved': return <MyReports saved />;
    case 'reposts': return <MyReports reposts />;
    case 'myReports': return <MyReports />;
    case 'blocked': return <BlockedUsers />;
    default: return null;
  }
}

async function registerPush() {
  try {
    const perm = await ExpoNotifications.requestPermissionsAsync();
    if (!perm.granted) return;
    const t = await ExpoNotifications.getExpoPushTokenAsync();
    await api('/notifications/device-token', { method: 'POST', body: JSON.stringify({ token: t.data, platform: 'android' }) });
  } catch { /* push is optional (Expo Go / no project id) */ }
}

export default function App() {
  return <SafeAreaProvider><Root /></SafeAreaProvider>;
}

function Root() {
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => setSession(sess));
    return () => sub.subscription.unsubscribe();
  }, []);
  const [reveal, setReveal] = useState(false); // app mounts as the intro starts fading, so entrance animations are seen
  const [introDone, setIntroDone] = useState(false);
  return (
    <View style={{ flex: 1, backgroundColor: c.sky }}>
      {reveal && (
        // Keeps content clear of the phone's own buttons at the bottom (and the notch on iPhone).
        <View style={[s.root, { paddingBottom: insets.bottom, paddingTop: Platform.OS === 'ios' ? insets.top : 0 }]}>
          {session ? <Shell /> : <AuthScreen />}
        </View>
      )}
      {!introDone && <Intro ready={ready} onReveal={() => setReveal(true)} onDone={() => setIntroDone(true)} />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  box: { padding: 24 },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, paddingTop: 36, borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  dot: { position: 'absolute', right: -6, top: -6, backgroundColor: '#D32F2F', borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 20 },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, marginBottom: 12 },
});
