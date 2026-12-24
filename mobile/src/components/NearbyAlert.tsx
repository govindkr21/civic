import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Modal, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../api';
import { thumb } from '../location';
import { useNav } from '../nav';
import { c } from '../theme';

const SEEN_KEY = 'cv_seen_alerts_v1';
const EVERY_MS = 90_000;   // while the app is open
const INK = '#262626';
const wait = (ms: number) => new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), ms));

/**
 * While the app is open and location is on, tells you when you are standing at someone else's reported problem
 * and asks if it is still a problem. It never runs in the background, never asks for permission by itself, and
 * the position is only used for that one question (the server does not store it).
 */
export function NearbyAlert() {
  const { go } = useNav();
  const [item, setItem] = useState<any | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const showing = useRef(false);
  const seen = useRef<string[] | null>(null);

  const check = useCallback(async () => {
    if (busy.current || showing.current || AppState.currentState !== 'active') return;
    busy.current = true;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const p = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), wait(10000)]);
      const list: any[] = await api('/reports/alerts', { method: 'POST', body: JSON.stringify({ lat: Number(p.coords.latitude.toFixed(5)), lon: Number(p.coords.longitude.toFixed(5)), radius_m: 250 }) });
      if (!seen.current) seen.current = JSON.parse((await AsyncStorage.getItem(SEEN_KEY)) || '[]');
      const next = list.find((r) => !seen.current!.includes(r.id));
      if (!next) return;
      seen.current = [next.id, ...seen.current!].slice(0, 300);   // each problem pops up only once
      AsyncStorage.setItem(SEEN_KEY, JSON.stringify(seen.current)).catch(() => {});
      showing.current = true;
      setItem(next);
    } catch { /* no location, no network or a slow fix: try again next time */ }
    finally { busy.current = false; }
  }, []);

  useEffect(() => {
    const first = setTimeout(check, 6000);
    const timer = setInterval(check, EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setTimeout(check, 3000); });
    return () => { clearTimeout(first); clearInterval(timer); sub.remove(); };
  }, [check]);

  // Tapping the "problem near you" notification opens that report.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const n = (resp.notification.request.content.data as any)?.report_number;
      if (n) go('details', { reportId: n });
    });
    return () => sub.remove();
  }, [go]);

  const close = () => { showing.current = false; setItem(null); };
  async function answer(value: 'still_there' | 'solved') {
    if (!item) return;
    setSending(true);
    try { await api(`/reports/${item.report_number}/feedback`, { method: 'POST', body: JSON.stringify({ value }) }); close();
      Alert.alert('Thank you', value === 'solved' ? 'Thanks for letting us know it was solved.' : 'Thanks. We recorded that it is still a problem.'); }
    catch (e: any) { Alert.alert('Could not send', e.message); }
    finally { setSending(false); }
  }

  return (
    <Modal visible={!!item} transparent animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        {item && (
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 26 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <Ionicons name="location" size={20} color="#EA4335" />
              <Text style={{ flex: 1, marginLeft: 6, fontWeight: '800', fontSize: 16, color: INK }}>A problem was reported here</Text>
              <Pressable onPress={close} hitSlop={10}><Ionicons name="close" size={24} color={INK} /></Pressable>
            </View>
            {item.media_url ? <Image source={{ uri: thumb(item.media_url, 600) }} style={{ width: '100%', height: 170, borderRadius: 12, backgroundColor: '#F2F2F2' }} /> : null}
            <Text style={{ color: c.muted, marginTop: 10, fontSize: 12 }}>About {Math.max(10, Math.round(Number(item.distance_m) / 10) * 10)} m from you</Text>
            <Text style={{ color: INK, fontSize: 15, lineHeight: 21, marginTop: 4 }} numberOfLines={3}>{item.caption || 'A civic problem'}</Text>
            <Text style={{ color: INK, fontWeight: '700', marginTop: 14 }}>Is it still a problem? Your feedback is important.</Text>
            <View style={{ flexDirection: 'row', marginTop: 10 }}>
              <Pressable disabled={sending} onPress={() => answer('still_there')} style={{ flex: 1, marginRight: 8, height: 44, borderRadius: 22, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.6 : 1 }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Still a problem</Text>
              </Pressable>
              <Pressable disabled={sending} onPress={() => answer('solved')} style={{ flex: 1, marginLeft: 8, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: INK, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.6 : 1 }}>
                <Text style={{ color: INK, fontWeight: '700' }}>It is solved</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => { const id = item.report_number; close(); go('details', { reportId: id }); }} style={{ alignItems: 'center', marginTop: 14 }}>
              <Text style={{ color: INK, fontWeight: '700', textDecorationLine: 'underline' }}>View the post, upvote or repost</Text>
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  );
}
