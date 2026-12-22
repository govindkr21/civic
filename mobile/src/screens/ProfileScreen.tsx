import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api';
import { supabase } from '../supabase';
import { c } from '../theme';
import { connectXAccount } from '../x';
import { useNav } from '../nav';
import { openPage } from '../web';

function Row({ icon, title, sub, right, onPress }: { icon: any; title: string; sub?: string; right?: any; onPress?: () => void }) {
  return (
    <TouchableOpacity activeOpacity={onPress ? 0.6 : 1} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <Ionicons name={icon} size={22} color={c.green} style={{ marginRight: 12 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', color: c.text }}>{title}</Text>
        {!!sub && <Text style={{ color: c.muted, marginTop: 2 }}>{sub}</Text>}
      </View>
      {right}
    </TouchableOpacity>
  );
}
const Section = ({ t }: { t: string }) => (
  <Text style={{ padding: 16, paddingBottom: 6, color: c.muted, fontSize: 12, fontWeight: '700', backgroundColor: '#F7F8F9' }}>{t}</Text>
);

export default function ProfileScreen() {
  const [me, setMe] = useState<any>(null);
  const [count, setCount] = useState(0);
  const { go } = useNav();
  const [xAcct, setXAcct] = useState<any>(null);
  async function setPref(key: 'notify_status' | 'notify_official', value: boolean) {
    setMe((m: any) => ({ ...m, [key]: value }));
    try { await api('/users/me', { method: 'PATCH', body: JSON.stringify({ [key]: value }) }); }
    catch (e: any) { setMe((m: any) => ({ ...m, [key]: !value })); Alert.alert('Could not save', e.message); }
  }
  useEffect(() => {
    api('/users/me').then(setMe).catch(() => {});
    api('/reports/mine').then((r) => setCount(r.length)).catch(() => {});
    api('/social/accounts').then((a) => setXAcct(a.find((x: any) => x.provider === 'x') || null)).catch(() => {});
  }, []);

  const confirmDelete = () =>
    Alert.alert('Delete account', 'This permanently deletes your account, reports and connected accounts.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { try { await api('/users/me', { method: 'DELETE' }); await supabase.auth.signOut(); } catch (e: any) { Alert.alert('Error', e.message); } } },
    ]);
  async function toggleX() {
    try {
      if (xAcct) { await api(`/social/accounts/${xAcct.id}`, { method: 'DELETE' }); setXAcct(null); return; }
      if (!(await connectXAccount())) return;
      const a = await api('/social/accounts'); setXAcct(a.find((x: any) => x.provider === 'x') || null);
    } catch (e: any) { Alert.alert('X account', e.message); }
  }

  return (
    <ScrollView>
      <View style={{ margin: 16, padding: 16, borderWidth: 1, borderColor: c.line, borderRadius: 12 }}>
        <Text style={{ fontSize: 18, fontWeight: '700', color: c.text }}>{me?.display_name || 'Anonymous Citizen'}</Text>
        <Text style={{ color: c.muted, marginTop: 6, lineHeight: 20 }}>
          Every anonymous report uses a fresh random alias (such as Citizen_4821) so your reports cannot be linked together or traced to your real name.
        </Text>
        <Text style={{ color: c.muted, marginTop: 8 }}>{me?.username ? `@${me.username}  ·  ` : ''}{me?.email}</Text>
      </View>
      <Row icon="document-text-outline" title="My Reports" sub="Track verification and department action" onPress={() => go('myReports')}
        right={<Text style={{ color: c.green, fontWeight: '700' }}>{count}</Text>} />
      <Row icon="bookmark-outline" title="Saved Reports" sub="Bookmarked local issues" onPress={() => go('saved')} />
      <Row icon="logo-twitter" title="X (Twitter) account" sub={xAcct ? `Connected as @${xAcct.handle} — tap to disconnect` : 'Connect to publish public reports from your account'} onPress={toggleX} />
      <Section t="NOTIFICATION PREFERENCES" />
      <Row icon="notifications-outline" title="Report Status Updates" sub="Push when AI screening or publishing finishes"
        right={<Switch value={me?.notify_status ?? true} disabled={!me} onValueChange={(v) => setPref('notify_status', v)} trackColor={{ true: c.green }} />} />
      <Row icon="megaphone-outline" title="Official Responses" sub="Push for verification and official updates"
        right={<Switch value={me?.notify_official ?? true} disabled={!me} onValueChange={(v) => setPref('notify_official', v)} trackColor={{ true: c.green }} />} />
      <Section t="LOCATION & PRIVACY" />
      <Row icon="location-outline" title="Location Permission" sub="While using app only · No background tracking" onPress={() => Linking.openSettings()} />
      <Row icon="shield-checkmark-outline" title="Photo & Coordinate Sanitization" sub="EXIF metadata stripped from public images" />
      <Row icon="ban-outline" title="Blocked Users" sub="People whose posts you have hidden" onPress={() => go('blocked')} />
      <Row icon="help-circle-outline" title="Help & Support" onPress={() => openPage('help')} />
      <Row icon="document-text-outline" title="Terms of Use" onPress={() => openPage('terms')} />
      <Row icon="document-lock-outline" title="Privacy Policy" onPress={() => openPage('privacy')} />
      <TouchableOpacity onPress={() => supabase.auth.signOut()} style={{ margin: 16, padding: 14, borderRadius: 24, borderWidth: 1, borderColor: c.line, alignItems: 'center' }}>
        <Text style={{ fontWeight: '600', color: c.text }}>Log out</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={confirmDelete} style={{ marginHorizontal: 16, marginBottom: 30, padding: 14, borderRadius: 24, backgroundColor: c.redSoft, alignItems: 'center' }}>
        <Text style={{ fontWeight: '600', color: c.red }}>Delete Account</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
