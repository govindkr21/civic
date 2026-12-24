import { useState } from 'react';
import { Image, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { c } from '../theme';
import { api } from '../api';
import { useNav } from '../nav';
import { thumb } from '../location';
import { Engage, IconBtn } from './Engage';

export const SEV: Record<string, { label: string; fg: string; bg: string }> = {
  critical: { label: 'CRITICAL', fg: c.red, bg: c.redSoft },
  high: { label: 'HIGH PRIORITY', fg: c.amber, bg: c.amberSoft },
  medium: { label: 'MODERATE', fg: c.amber, bg: c.amberSoft },
  low: { label: 'LOW', fg: c.muted, bg: c.blueSoft },
};
export const STATUS_LABEL: Record<string, string> = {
  submitted: 'Submitted · AI processing', ai_prepared: 'AI prepared · awaiting your confirmation', flagged_for_review: 'Under moderator review',
  verifying: 'Verifying · goes live after the AI check', published: 'Published', verified: 'Verified Report', action_in_progress: 'Action in progress', resolved: 'Resolved', rejected: 'Not published', ai_failed: 'AI unavailable',
};

export function ago(iso: string) {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}

export function FeedCard({ r }: { r: any }) {
  const { go } = useNav();
  const [saved, setSaved] = useState(false);
  const sev = r.severity ? SEV[r.severity] : null;
  const base = (process.env.EXPO_PUBLIC_API_URL || '').replace('/api/v1', '');
  const open = () => go('details', { reportId: r.report_number });
  const comments = Number(r.comment_count) || 0;
  const hours = ago(r.created_at);
  const toggleSave = () => { setSaved((v) => !v); api(`/reports/${r.report_number}/save`, { method: 'POST' }).catch(() => setSaved((v) => !v)); };
  return (
    <View style={s.card}>
      <Pressable onPress={open} style={s.head}>
        <View style={s.ring}><View style={s.avatar}><Ionicons name="person" size={18} color={c.green} /></View></View>
        <View style={{ flex: 1 }}>
          <Text style={s.author} numberOfLines={1}>{r.author_name}</Text>
          {r.distance_m != null && <Text style={s.muted}>{(r.distance_m / 1000).toFixed(1)} km away</Text>}
        </View>
        {sev && <View style={[s.badge, { backgroundColor: sev.bg }]}><Text style={[s.badgeTxt, { color: sev.fg }]}>{sev.label}</Text></View>}
      </Pressable>
      {r.media_url && <Pressable onPress={open}><Image source={{ uri: thumb(r.media_url) }} style={s.img} /></Pressable>}
      <View style={{ paddingHorizontal: 8 }}>
        <Engage r={r} right={<>
          <IconBtn name="location-outline" label="Show on map" onPress={() => go('map', { lat: r.latitude, lon: r.longitude, id: r.report_number })} />
          <IconBtn name="share-social-outline" label="Share" onPress={() => Share.share({ message: `${r.caption || 'Civic issue'}\n${base}/r/${r.report_number}` })} />
          <IconBtn name={saved ? 'bookmark' : 'bookmark-outline'} label="Save" active={saved} onPress={toggleSave} />
        </>} />
      </View>
      <Pressable onPress={open} style={{ paddingHorizontal: 12 }}>
        {!!r.caption && <Text style={s.body} numberOfLines={4}><Text style={s.author}>{r.author_name}  </Text>{r.caption}</Text>}
        <Text style={s.status}>{STATUS_LABEL[r.status] || r.status}</Text>
        {comments > 0 && <Text style={s.muted}>View all {comments} comment{comments === 1 ? '' : 's'}</Text>}
        <Text style={s.time}>{hours} ago</Text>
      </Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  card: { paddingBottom: 14, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  ring: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: c.yellow, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.greenSoft, alignItems: 'center', justifyContent: 'center' },
  author: { fontWeight: '700', color: c.text, fontSize: 14 },
  muted: { color: c.muted, fontSize: 13, marginTop: 2 },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeTxt: { fontSize: 11, fontWeight: '700' },
  img: { width: '100%', aspectRatio: 1, backgroundColor: c.blueSoft },
  body: { color: c.text, fontSize: 14, lineHeight: 20 },
  status: { color: c.green, fontSize: 12, fontWeight: '600', marginTop: 4 },
  time: { color: c.muted, fontSize: 11, letterSpacing: 0.3, marginTop: 6, textTransform: 'uppercase' },
});
