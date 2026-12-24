import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { connectXAccount } from '../x';
import { api } from '../api';
import { useNav } from '../nav';
import { c } from '../theme';

const DARK = '#262626';   // the report flow is kept plain black and grey
import { Header, PrimaryButton } from '../components/Header';

export default function PublishScreen({ reportId, caption }: { reportId: string; caption: string }) {
  const { go, tab } = useNav();
  const [identity, setIdentity] = useState<'anonymous' | 'public'>('anonymous');
  const [personalX, setPersonalX] = useState(false);
  const [official, setOfficial] = useState(false);
  const [xAccount, setXAccount] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const loadAccounts = useCallback(() => api('/social/accounts').then((a) => setXAccount(a.find((x: any) => x.provider === 'x') || null)).catch(() => {}), []);
  useEffect(() => { loadAccounts(); }, [loadAccounts]);

  async function connectX() {
    try {
      await connectXAccount();
      await loadAccounts();
    } catch (e: any) { Alert.alert('X connection', e.message); }
  }

  async function confirm() {
    setBusy(true);
    try {
      const r = await api(`/reports/${reportId}/publishing-preferences`, {
        method: 'POST',
        body: JSON.stringify({ identity_mode: identity, civic_feed: true, personal_x: personalX, official_x_requested: official, caption: caption || null }),
      });
      Alert.alert(
        r.status === 'flagged_for_review' ? 'Submitted for review' : 'Published',
        r.status === 'flagged_for_review' ? 'A moderator will review your report before it appears publicly.' : 'Your report is live on the Civic Vigilance feed.',
        [{ text: 'OK', onPress: () => (tab('profile'), go('myReports')) }],
      );
    } catch (e: any) { Alert.alert('Could not save', e.message); } finally { setBusy(false); }
  }

  return (
    <View style={{ flex: 1 }}>
      <Header title="Identity & publishing" />
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={h}>Who should appear as the author?</Text>
        <Choice on={identity === 'anonymous'} title="Anonymous" sub="A random alias is shown. Your identity is hidden publicly." onPress={() => { setIdentity('anonymous'); setPersonalX(false); }} />
        <Choice on={identity === 'public'} title="Public" sub="Your display name is shown on the report." onPress={() => setIdentity('public')} />
        <Text style={h}>Where should it be published?</Text>
        <Row title="Civic Vigilance feed" sub="Always included" value disabled />
        <Row title="My X account" sub={identity === 'anonymous' ? 'Only available for public reports' : xAccount ? `Connected as @${xAccount.handle}` : 'Not connected'}
          value={personalX} disabled={identity === 'anonymous'} onChange={(v: boolean) => { if (v && !xAccount) connectX(); else setPersonalX(v); }} />
        {identity === 'public' && !xAccount && <Pressable onPress={connectX}><Text style={{ color: DARK, fontWeight: '700', marginBottom: 8 }}>Connect X account</Text></Pressable>}
        <Row title="Request official Civic Vigilance post" sub="Reviewed by moderators; may tag the responsible department" value={official} onChange={setOfficial} />
        <PrimaryButton label="Confirm and publish" onPress={confirm} busy={busy} />
        <Text style={{ color: c.muted, fontSize: 12 }}>Reports that AI flags as unclear or non-civic are held for moderator review before appearing publicly.</Text>
      </ScrollView>
    </View>
  );
}
const h = { fontWeight: '700' as const, fontSize: 16, marginTop: 14, marginBottom: 8, color: c.text };
const Choice = ({ on, title, sub, onPress }: any) => (
  <Pressable onPress={onPress} style={{ borderWidth: 1.5, borderColor: on ? DARK : c.line, backgroundColor: on ? '#F2F2F2' : '#fff', borderRadius: 12, padding: 14, marginBottom: 8 }}>
    <Text style={{ fontWeight: '700' }}>{title}</Text><Text style={{ color: c.muted, marginTop: 2 }}>{sub}</Text>
  </Pressable>
);
const Row = ({ title, sub, value, onChange, disabled }: any) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
    <View style={{ flex: 1, paddingRight: 10 }}><Text style={{ fontWeight: '600' }}>{title}</Text><Text style={{ color: c.muted }}>{sub}</Text></View>
    <Switch value={value} disabled={disabled} onValueChange={onChange} trackColor={{ true: DARK }} />
  </View>
);
