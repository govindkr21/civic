import { Image, Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { c } from '../theme';
import { api } from '../api';
import { useNav } from '../nav';
import { thumb } from '../location';

export const SEV: Record<string, { label: string; fg: string; bg: string }> = {
  critical: { label: 'CRITICAL', fg: c.red, bg: c.redSoft },
  high: { label: 'HIGH PRIORITY', fg: c.amber, bg: c.amberSoft },
  medium: { label: 'MODERATE', fg: c.amber, bg: c.amberSoft },
  low: { label: 'LOW', fg: c.muted, bg: c.blueSoft },
};
export const STATUS_LABEL: Record<string, string> = {
  submitted: 'Submitted · AI processing', ai_prepared: 'AI prepared · awaiting your confirmation', flagged_for_review: 'Under moderator review',
  published: 'Published', verified: 'Verified Report', action_in_progress: 'Action in progress', resolved: 'Resolved', rejected: 'Not published', ai_failed: 'AI unavailable',
};

export function ago(iso: string) {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}

export function FeedCard({ r }: { r: any }) {
  const { go } = useNav();
  const sev = r.severity ? SEV[r.severity] : null;
  const title = (r.caption || r.category || 'Civic report').split(/[.\n]/)[0].slice(0, 70);
  const base = (process.env.EXPO_PUBLIC_API_URL || '').replace('/api/v1', '');
  return (
    <Pressable onPress={() => go('details', { reportId: r.report_number })} style={s.card}>
      <View style={s.head}>
        <View style={s.avatar}><Ionicons name="person-outline" size={20} color={c.green} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.author}>{r.author_name}
            {r.distance_m != null && <Text style={s.muted}>  ·  {(r.distance_m / 1000).toFixed(1)} km away</Text>}
          </Text>
        </View>
        <Text style={s.muted}>{ago(r.created_at)}</Text>
      </View>
      {sev && <View style={[s.badge, { backgroundColor: sev.bg }]}><Text style={[s.badgeTxt, { color: sev.fg }]}>{sev.label}</Text></View>}
      <Text style={s.title}>{title}</Text>
      {r.media_url && <Image source={{ uri: thumb(r.media_url) }} style={s.img} />}
      {!!r.caption && <Text style={s.body}>{r.caption}</Text>}
      <View style={[s.badge, { backgroundColor: c.blueSoft }]}><Text style={[s.badgeTxt, { color: c.muted }]}>{STATUS_LABEL[r.status] || r.status}</Text></View>
      <View style={s.actions}>
        <Text style={s.act}><Ionicons name="chatbubble-outline" size={15} />  {r.comment_count ?? 0}</Text>
        <Text style={s.act} onPress={() => Share.share({ message: `${r.caption || 'Civic issue'}\n${base}/r/${r.report_number}` })}><Ionicons name="share-social-outline" size={15} />  Share</Text>
        <Text style={s.act} onPress={() => api(`/reports/${r.report_number}/save`, { method: 'POST' }).catch(() => {})}><Ionicons name="bookmark-outline" size={15} />  Save</Text>
        <Text style={[s.act, { color: c.green }]} onPress={() => Linking.openURL(`https://maps.google.com/?q=${r.latitude},${r.longitude}`)}><Ionicons name="location-outline" size={15} />  Location</Text>
      </View>
    </Pressable>
  );
}
const s = StyleSheet.create({
  card: { padding: 16, borderBottomWidth: 1, borderBottomColor: c.line, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.greenSoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  author: { fontWeight: '700', color: c.text },
  muted: { color: c.muted, fontWeight: '400', fontSize: 13 },
  badge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, marginVertical: 4 },
  badgeTxt: { fontSize: 11, fontWeight: '700' },
  title: { fontSize: 18, fontWeight: '700', color: c.text, marginVertical: 4 },
  img: { width: '100%', height: 190, borderRadius: 10, marginVertical: 8, backgroundColor: c.blueSoft },
  body: { color: c.text, lineHeight: 21, marginBottom: 6 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  act: { color: c.muted, fontSize: 13 },
});
