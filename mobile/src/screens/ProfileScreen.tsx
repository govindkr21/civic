import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api, uploadImage } from '../api';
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
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const startEdit = () => { setName(me?.display_name || ''); setPhone(me?.phone || ''); setEditing(true); };
  async function saveProfile() {
    const ph = phone.trim();
    if (ph && !/^\+?[0-9 ()-]{6,20}$/.test(ph)) return Alert.alert('Phone number', 'Enter a valid phone number, for example +91 98765 43210.');
    setSaving(true);
    try { setMe(await api('/users/me', { method: 'PATCH', body: JSON.stringify({ display_name: name.trim() || undefined, phone: ph || undefined }) })); setEditing(false); }
    catch (e: any) { Alert.alert('Could not save', e.message); } finally { setSaving(false); }
  }
  async function changePhoto() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (r.canceled) return;
    setSaving(true);
    try {
      const up = await uploadImage(r.assets[0].uri);
      setMe(await api('/users/me', { method: 'PATCH', body: JSON.stringify({ avatar_url: up.url }) }));
    } catch (e: any) { Alert.alert('Could not update the photo', e.message); } finally { setSaving(false); }
  }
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
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={changePhoto} disabled={saving}>
            {me?.avatar_url
              ? <Image source={{ uri: me.avatar_url }} style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.line }} />
              : <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.greenSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="person" size={30} color={c.green} /></View>}
            <View style={{ position: 'absolute', right: -2, bottom: -2, backgroundColor: c.green, borderRadius: 11, padding: 4 }}><Ionicons name="camera" size={12} color="#fff" /></View>
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: c.text }}>{me?.display_name || 'Anonymous Citizen'}</Text>
            {!!me?.username && <Text style={{ color: c.muted }}>@{me.username}</Text>}
          </View>
          {saving ? <ActivityIndicator color={c.green} /> : !editing && <Text onPress={startEdit} style={{ color: c.green, fontWeight: '700' }}>Edit</Text>}
        </View>
        {editing ? (
          <View style={{ marginTop: 14 }}>
            <Text style={lab}>Name</Text>
            <TextInput value={name} onChangeText={setName} maxLength={60} placeholder="Your name" style={inp} />
            <Text style={lab}>Phone</Text>
            <TextInput value={phone} onChangeText={setPhone} maxLength={20} keyboardType="phone-pad" placeholder="+91 98765 43210" style={inp} />
            <Text style={lab}>Email</Text>
            <Text style={{ color: c.muted, paddingVertical: 8 }}>{me?.email}</Text>
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <TouchableOpacity onPress={saveProfile} disabled={saving} style={{ backgroundColor: c.green, borderRadius: 20, paddingHorizontal: 22, paddingVertical: 10, marginRight: 10 }}><Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setEditing(false)} style={{ paddingHorizontal: 16, paddingVertical: 10 }}><Text style={{ color: c.muted, fontWeight: '600' }}>Cancel</Text></TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ marginTop: 12 }}>
            <Text style={{ color: c.text }}>✉️  {me?.email}</Text>
            <Text style={{ color: me?.phone ? c.text : c.muted, marginTop: 4 }}>📞  {me?.phone || 'Add your phone number'}</Text>
          </View>
        )}
        <Text style={{ color: c.muted, marginTop: 12, lineHeight: 20, fontSize: 12 }}>
          Every anonymous report uses a fresh random alias (such as Citizen_4821), so your reports cannot be linked together or traced to your real name.
        </Text>
      </View>
      <View style={{ flexDirection: 'row', marginHorizontal: 16, marginBottom: 12 }}>
        <TouchableOpacity onPress={() => go('report')} activeOpacity={0.85} style={{ flex: 1, marginRight: 8, paddingVertical: 22, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.green, alignItems: 'center' }}>
          <Ionicons name="camera" size={34} color="#fff" />
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16, marginTop: 8 }}>New report</Text>
          <Text style={{ color: '#E6F4EA', marginTop: 2, fontSize: 12, textAlign: 'center' }}>Photo a problem</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => go('myReports')} activeOpacity={0.85} style={{ flex: 1, marginLeft: 8, paddingVertical: 22, paddingHorizontal: 12, borderRadius: 16, borderWidth: 2, borderColor: c.green, backgroundColor: c.greenSoft, alignItems: 'center' }}>
          <Ionicons name="document-text" size={34} color={c.green} />
          <Text style={{ color: c.green, fontWeight: '800', fontSize: 16, marginTop: 8 }}>My reports · {count}</Text>
          <Text style={{ color: c.muted, marginTop: 2, fontSize: 12, textAlign: 'center' }}>Track status and X posts</Text>
        </TouchableOpacity>
      </View>
      <Row icon="repeat-outline" title="My Reposts" sub="Problems you reposted" onPress={() => go('reposts')} />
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

const lab = { color: c.muted, fontSize: 12, fontWeight: '700', marginTop: 8, marginBottom: 4 } as const;
const inp = { borderWidth: 1, borderColor: c.line, borderRadius: 10, padding: 10, fontSize: 15 } as const;
