import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, Text, View } from 'react-native';
import { api, apiSWR } from '../api';
import { c } from '../theme';
import { FeedCard, STATUS_LABEL } from '../components/FeedCard';
import { Header } from '../components/Header';
import { connectXAccount, postOnX } from '../x';
import { useNav } from '../nav';

const LIVE = ['published', 'verified', 'action_in_progress', 'resolved'];
const OFFICIAL: Record<string, string> = {
  requested: 'Requested · waiting for review', pending: 'Requested · waiting for review', in_review: 'Under review', approved: 'Approved · will be posted soon',
  posted: 'Posted', published: 'Posted', rejected: 'Not approved',
};
const JOB: Record<string, string> = { pending: 'Posting…', processing: 'Posting…', published: 'Posted', failed: 'Failed', uncertain: 'Checking…', cancelled: 'Cancelled' };

function Tag({ label, value, tone, url }: { label: string; value: string; tone: 'ok' | 'wait' | 'bad'; url?: string | null }) {
  const col = tone === 'ok' ? c.green : tone === 'bad' ? c.red : c.amber;
  return (
    <Text onPress={url ? () => Linking.openURL(url) : undefined} style={{ backgroundColor: tone === 'ok' ? c.greenSoft : tone === 'bad' ? c.redSoft : c.amberSoft, color: col,
      paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, fontSize: 12, fontWeight: '700', overflow: 'hidden', marginRight: 6, marginTop: 6 }}>
      {label}: {value}{url ? ' ↗' : ''}
    </Text>
  );
}

export default function MyReports({ saved, reposts, embedded }: { saved?: boolean; reposts?: boolean; embedded?: boolean }) {
  const { go } = useNav();
  const [items, setItems] = useState<any[] | null>(null);
  const [busyId, setBusyId] = useState('');
  const path = saved ? '/reports/saved' : reposts ? '/reports/reposts' : '/reports/mine';
  const load = useCallback(() => apiSWR(path, (d) => setItems(d)).catch(() => setItems((x) => x || [])), [path]);
  useEffect(() => { load(); }, [load]);

  async function setIdentity(item: any) {
    const next = item.identity_mode === 'public' ? 'anonymous' : 'public';
    try { await api(`/reports/${item.report_number}/identity`, { method: 'PATCH', body: JSON.stringify({ identity_mode: next }) }); load(); }
    catch (e: any) { Alert.alert('Could not change', e.message); }
  }
  function toggleHide(item: any) {
    const hide = !item.hidden_by_owner;
    const run = async () => { try { await api(`/reports/${item.report_number}/${hide ? 'hide' : 'unhide'}`, { method: 'POST' }); load(); } catch (e: any) { Alert.alert('Could not do that', e.message); } };
    if (!hide) return run();
    Alert.alert('Hide this report?', 'It disappears from the feed, the map and search. Only you can still see it, and you can show it again from here.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Hide', style: 'destructive', onPress: run }]);
  }

  async function share(item: any, what: 'x' | 'official') {
    setBusyId(item.report_number + what);
    try {
      if (what === 'x') {
        const acc = await api('/social/accounts');
        if (!acc.some((a: any) => a.provider === 'x') && !(await connectXAccount())) return;
      }
      await api(`/reports/${item.report_number}/publishing-preferences`, { method: 'POST', body: JSON.stringify({
        identity_mode: item.identity_mode, civic_feed: item.civic_feed_pref !== false,
        personal_x: what === 'x' || !!item.my_x_status, official_x_requested: what === 'official' || !!item.official_requested }) });
      Alert.alert(what === 'x' ? 'Posting to your X' : 'Requested', what === 'x' ? 'It will appear on your X account in a moment.' : 'Civic Vigilance will review it. You can follow the status here.');
      load();
    } catch (e: any) { Alert.alert('Could not do that', e.message); } finally { setBusyId(''); }
  }

  return (
    <View style={{ flex: 1 }}>
      {!embedded && <Header title={saved ? 'Saved reports' : reposts ? 'My reposts' : 'My reports'} />}
      {!items ? <ActivityIndicator style={{ marginTop: 40 }} /> : (
        <FlatList data={items} keyExtractor={(r) => r.id} onRefresh={load} refreshing={false} initialNumToRender={4} windowSize={5}
          ListEmptyComponent={<View style={{ padding: 30 }}><Text style={{ color: c.muted, textAlign: 'center', marginBottom: 10 }}>{saved ? 'No saved reports yet.' : reposts ? 'You have not reposted anything yet.' : 'You have not submitted any reports yet.'}</Text>
            {!saved && !reposts && <Text onPress={() => go('report')} style={{ color: c.green, fontWeight: '800', textAlign: 'center' }}>Create your first report</Text>}</View>}
          renderItem={({ item }) => saved || reposts ? <FeedCard r={item} /> : (
            <View>
              <Pressable onPress={() => go(item.status === 'submitted' || item.status === 'ai_prepared' ? 'aiPreview' : 'details', { reportId: item.report_number })}>
                <FeedCard r={{ ...item, status: item.post_requested && (item.status === 'submitted' || item.status === 'ai_prepared') ? 'verifying' : item.status }} />
              </Pressable>
              <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
                <Text style={{ color: c.muted, fontSize: 12 }}>
                  {item.identity_mode === 'anonymous' ? 'Anonymous' : 'Public'} · {STATUS_LABEL[item.status] || item.status}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {item.my_x_status
                    ? <Tag label="Your X" value={JOB[item.my_x_status] || item.my_x_status} tone={item.my_x_status === 'published' ? 'ok' : item.my_x_status === 'failed' ? 'bad' : 'wait'} url={item.my_x_url} />
                    : null}
                  {item.official_requested || item.official_status
                    ? <Tag label="Civic Vigilance X" value={item.official_url ? 'Posted' : OFFICIAL[item.official_status] || 'Requested · waiting for review'} tone={item.official_url ? 'ok' : item.official_status === 'rejected' ? 'bad' : 'wait'} url={item.official_url} />
                    : null}
                </View>
                {item.hidden_by_owner && <Text style={{ color: c.amber, fontWeight: '700', fontSize: 12, marginTop: 6 }}>Hidden · only you can see this report</Text>}
                {(LIVE.includes(item.status) || item.hidden_by_owner) && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                    <Pressable onPress={() => setIdentity(item)} style={act}><Text style={actTxt}>{item.identity_mode === 'public' ? 'Make anonymous' : 'Show my name'}</Text></Pressable>
                    <Pressable onPress={() => toggleHide(item)} style={act}><Text style={actTxt}>{item.hidden_by_owner ? 'Show on feed' : 'Hide report'}</Text></Pressable>
                  </View>
                )}
                {LIVE.includes(item.status) && !item.hidden_by_owner && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
                    {item.identity_mode === 'public' && (
                      <Pressable onPress={() => postOnX(item).catch(() => Alert.alert('X', 'Could not open X on this phone.'))} style={act}><Text style={actTxt}>Post on X</Text></Pressable>
                    )}
                    {!item.my_x_status && item.identity_mode === 'public' && (
                      <Pressable onPress={() => share(item, 'x')} disabled={!!busyId} style={act}><Text style={actTxt}>{busyId === item.report_number + 'x' ? 'Please wait…' : 'Auto-post to my X'}</Text></Pressable>
                    )}
                    {!item.official_requested && !item.official_status && (
                      <Pressable onPress={() => share(item, 'official')} disabled={!!busyId} style={act}><Text style={actTxt}>{busyId === item.report_number + 'official' ? 'Please wait…' : 'Request official post'}</Text></Pressable>
                    )}
                  </View>
                )}
              </View>
            </View>
          )} />
      )}
    </View>
  );
}
const act = { borderWidth: 1, borderColor: c.green, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7, marginRight: 8, marginTop: 4 } as const;
const actTxt = { color: c.green, fontWeight: '700', fontSize: 13 } as const;
