import { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { postOnX } from '../x';
import { c } from '../theme';
import { Header } from '../components/Header';
import { SEV, STATUS_LABEL, ago } from '../components/FeedCard';
import { useNav } from '../nav';
import { ReportSheet, Target } from '../components/ReportSheet';
import { Engage } from '../components/Engage';

const STEPS: [string, string][] = [['submitted', 'Submitted'], ['published', 'Published'], ['verified', 'Verified'], ['action_in_progress', 'Action in progress'], ['resolved', 'Resolved']];
function stepIndex(status: string) {
  if (status === 'ai_prepared' || status === 'ai_failed' || status === 'flagged_for_review') return 0;
  const i = STEPS.findIndex(([k]) => k === status);
  return i < 0 ? 0 : i;
}
const OFFICIAL_LABEL: Record<string, string> = { queued_for_review: 'Waiting for Civic Vigilance review', under_review: 'Under review', awaiting_evidence: 'More evidence needed',
  approved: 'Approved, posting on official X', rejected: 'Not approved', failed: 'Failed' };

export default function ReportDetails({ reportId }: { reportId: string }) {
  const { back } = useNav();
  const [r, setR] = useState<any>(null);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [comments, setComments] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const base = (process.env.EXPO_PUBLIC_API_URL || '').replace('/api/v1', '');

  const load = useCallback(async () => {
    try {
      const [a, b, d] = await Promise.all([api(`/reports/${reportId}`), api(`/reports/${reportId}/timeline`), api(`/reports/${reportId}/comments`)]);
      setR(a); setSaved(!!a.saved); setTimeline(b); setComments(d);
    } catch (e: any) { Alert.alert('Error', e.message); }
  }, [reportId]);
  useEffect(() => { load(); }, [load]);

  async function postComment() {
    if (!text.trim()) return;
    try { await api(`/reports/${reportId}/comments`, { method: 'POST', body: JSON.stringify({ body: text.trim() }) }); setText(''); load(); }
    catch (e: any) { Alert.alert('Could not comment', e.message); }
  }
  async function toggleSave() {
    try { await api(`/reports/${reportId}/save`, { method: saved ? 'DELETE' : 'POST' }); setSaved(!saved); }
    catch (e: any) { Alert.alert('Could not save', e.message); }
  }
  async function remove() {
    Alert.alert('Delete report', 'This permanently deletes your report.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { try { await api(`/reports/${reportId}`, { method: 'DELETE' }); back(); } catch (e: any) { Alert.alert('Could not delete', e.message); } } },
    ]);
  }

  if (!r) return <View style={{ flex: 1 }}><Header title="Report" /></View>;
  const sev = r.severity ? SEV[r.severity] : null;
  return (
    <View style={{ flex: 1 }}>
      <Header title={r.report_number} />
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        {r.media?.map((m: any, i: number) => <Image key={i} source={{ uri: m.url }} style={{ width: '100%', height: 240, borderRadius: 12, marginBottom: 10 }} />)}
        <Text style={{ color: c.muted }}>{r.author_name} · {ago(r.created_at)}</Text>
        {sev && <Text style={{ color: sev.fg, backgroundColor: sev.bg, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, fontWeight: '700', fontSize: 11, marginTop: 6, overflow: 'hidden' }}>{sev.label}</Text>}
        <Text style={{ fontSize: 16, lineHeight: 24, marginTop: 8 }}>{r.caption}</Text>
        <Text style={{ color: c.green, fontWeight: '700', marginTop: 8 }}>{STATUS_LABEL[r.status] || r.status}</Text>
        {r.status === 'rejected' ? null : (
          <View style={{ marginTop: 12 }}>
            {STEPS.map(([k, label], i) => {
              const cur = stepIndex(r.status), done = i <= cur;
              return (
                <View key={k} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                  <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: done ? c.green : '#E5E7EB', alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                    {done && <Text style={{ color: '#fff', fontSize: 11 }}>✓</Text>}
                  </View>
                  <Text style={{ color: done ? c.text : c.muted, fontWeight: i === cur ? '700' : '400' }}>{label}{i === cur ? '  ← now' : ''}</Text>
                </View>
              );
            })}
          </View>
        )}
        {(r.authorities?.length > 0 || r.official_request) && (
          <View style={{ backgroundColor: c.blueSoft, borderRadius: 12, padding: 12, marginTop: 10 }}>
            <Text style={{ fontWeight: '700', marginBottom: 6 }}>Who is responsible</Text>
            {r.authorities?.map((a: any, i: number) => <Text key={i}>• {a.department || a.name} (@{String(a.handle).replace('@', '')}) tagged</Text>)}
            {r.official_request && <Text style={{ marginTop: 6, color: c.green, fontWeight: '600' }}>Official Civic Vigilance post: {OFFICIAL_LABEL[r.official_request.status] || r.official_request.status}{r.official_request.review_reason ? ` — ${r.official_request.review_reason}` : ''}</Text>}
          </View>
        )}
        {r.is_mine && r.publishing?.length > 0 && (
          <View style={{ marginTop: 10 }}>
            {r.publishing.map((j: any, i: number) => (
              <Text key={i} style={{ color: c.muted, marginBottom: 2 }}>
                {j.channel === 'personal_x' ? 'Your X account' : 'Official X account'}: {j.status}
                {j.external_url ? <Text style={{ color: c.green, fontWeight: '700' }} onPress={() => Linking.openURL(j.external_url)}>  View post</Text> : null}
              </Text>
            ))}
          </View>
        )}
        <Engage r={r} />
        <View style={{ flexDirection: 'row', gap: 20, marginVertical: 14 }}>
          <Text onPress={toggleSave} style={{ color: c.green, fontWeight: '600' }}>{saved ? 'Saved ✓' : 'Save'}</Text>
          <Text onPress={() => Share.share({ message: `${r.caption}\n${base}/r/${r.report_number}` })} style={{ color: c.green, fontWeight: '600' }}>Share</Text>
          {r.identity_mode !== 'anonymous' && <Text onPress={() => postOnX(r).catch(() => Alert.alert('X', 'Could not open X on this phone.'))} style={{ color: c.green, fontWeight: '600' }}>Post on X</Text>}
          {r.is_mine && <Text onPress={remove} style={{ color: c.red, fontWeight: '600' }}>Delete</Text>}
          {!r.is_mine && <Text onPress={() => setTarget({ kind: 'reports', id: reportId, canBlock: r.can_block })} style={{ color: c.red, fontWeight: '600' }}>Report / Block</Text>}
        </View>
        <Text style={h}>Timeline</Text>
        {timeline.map((t, i) => (
          <View key={i} style={{ flexDirection: 'row', marginBottom: 8 }}>
            <Text style={{ color: t.is_official ? c.green : c.muted, width: 18 }}>●</Text>
            <View style={{ flex: 1 }}><Text style={{ fontWeight: t.is_official ? '700' : '400' }}>{t.message}{t.is_official ? ' (official)' : ''}</Text>
              <Text style={{ color: c.muted, fontSize: 12 }}>{new Date(t.created_at).toLocaleString()}</Text></View>
          </View>
        ))}
        <Text style={h}>Comments ({comments.length})</Text>
        {comments.map((m) => <View key={m.id} style={{ marginBottom: 10 }}><Text style={{ fontWeight: '600' }}>{m.author}{m.is_official ? <Text style={{ color: c.green }}>  ✓ Official</Text> : null}</Text><Text>{m.body}</Text>
          {!m.is_mine && <Text onPress={() => setTarget({ kind: 'comments', id: m.id, canBlock: m.can_block })} style={{ color: c.muted, fontSize: 12, marginTop: 2 }}>{m.can_block ? 'Report / Block' : 'Report'}</Text>}
        </View>)}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
          <TextInput value={text} onChangeText={setText} placeholder="Add a comment" maxLength={1000}
            style={{ flex: 1, borderWidth: 1, borderColor: c.line, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 }} />
          <Pressable onPress={postComment} style={{ backgroundColor: c.green, borderRadius: 20, paddingHorizontal: 16, justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '700' }}>Post</Text></Pressable>
        </View>
      </ScrollView>
      <ReportSheet target={target} onClose={() => setTarget(null)} onDone={target?.kind === 'reports' ? back : load} />
    </View>
  );
}
const h = { fontWeight: '700' as const, fontSize: 16, marginTop: 16, marginBottom: 8 };
