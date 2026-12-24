import { cloneElement, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api, uploadImage } from '../api';
import { supabase } from '../supabase';
import { c } from '../theme';
import { connectXAccount } from '../x';
import { useNav } from '../nav';
import { openPage } from '../web';
import { isAlertsOn, turnAlertsOff, turnAlertsOn } from '../backgroundAlerts';

function Row({ icon, title, sub, right, onPress, first, danger }: { icon: any; title: string; sub?: string; right?: any; onPress?: () => void; first?: boolean; danger?: boolean }) {
  return (
    <TouchableOpacity activeOpacity={onPress ? 0.6 : 1} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 14, borderTopWidth: first ? 0 : 1, borderTopColor: c.line }}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: danger ? c.redSoft : '#F2F2F2', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
        <Ionicons name={icon} size={19} color={danger ? c.red : DARK} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', color: danger ? c.red : c.text, fontSize: 15 }}>{title}</Text>
        {!!sub && <Text style={{ color: c.muted, marginTop: 1, fontSize: 12.5 }}>{sub}</Text>}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color="#B0B0B0" /> : null)}
    </TouchableOpacity>
  );
}
/** A titled white card holding a group of rows, like LinkedIn's settings. */
function Card({ title, children }: { title?: string; children: any }) {
  const kids = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <View style={{ marginHorizontal: 14, marginTop: 14 }}>
      {!!title && <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, marginBottom: 6, marginLeft: 4 }}>{title.toUpperCase()}</Text>}
      <View style={{ backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
        {kids.map((k: any, i: number) => cloneElement(k, { key: i, first: i === 0 }))}
      </View>
    </View>
  );
}
const Stat = ({ n, label }: { n?: number; label: string }) => (
  <View style={{ flex: 1, alignItems: 'center' }}>
    <Text style={{ fontSize: 17, fontWeight: '700', color: '#262626' }}>{n ?? '–'}</Text>
    <Text style={{ color: '#262626', fontSize: 13, marginTop: 1 }}>{label}</Text>
  </View>
);
const Btn = ({ label, onPress, last }: { label: string; onPress: () => void; last?: boolean }) => (
  <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={{ flex: 1, marginRight: last ? 0 : 6, height: 34, borderRadius: 8, backgroundColor: '#EFEFEF', alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color: '#262626', fontWeight: '700', fontSize: 13.5 }}>{label}</Text>
  </TouchableOpacity>
);

const DARK = '#262626';   // the profile is kept plain black and grey

export default function ProfileScreen() {
  const [me, setMe] = useState<any>(null);
  const [stats, setStats] = useState<any>(null);
  const { go } = useNav();
  const [xAcct, setXAcct] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [alertsOn, setAlertsOn] = useState(false);
  useEffect(() => { isAlertsOn().then(setAlertsOn); }, []);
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
    api('/users/me/stats').then(setStats).catch(() => {});
    api('/social/accounts').then((a) => setXAcct(a.find((x: any) => x.provider === 'x') || null)).catch(() => {});
  }, []);

  function toggleAlerts() {
    if (alertsOn) { turnAlertsOff().then(() => setAlertsOn(false)); return; }
    Alert.alert('Nearby problem alerts',
      'If you turn this on, Civic Vigilance checks your location in the background, also when the app is closed, only after you have moved a few hundred metres.\n\n' +
      'Each time, your position is sent once to our server only to ask: is a reported civic problem within 250 metres? If yes, you get a notification and can tell us whether it is still a problem. Your position is not stored, shared or used for ads or anything else.\n\n' +
      'It is off unless you allow it. You can turn it off here at any time, or change the permission in your phone settings. Android will ask you to choose "Allow all the time".',
      [{ text: 'Not now', style: 'cancel' },
       { text: 'I agree, turn on', onPress: async () => {
          const why = await turnAlertsOn();
          if (why) { Alert.alert('Could not turn on', why); setAlertsOn(await isAlertsOn()); } else setAlertsOn(true);
        } }]);
  }

  const confirmDelete = () =>
    Alert.alert('Delete account', 'This permanently deletes your account, reports and connected accounts.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { try { await api('/users/me', { method: 'DELETE' }); await supabase.auth.signOut(); } catch (e: any) { Alert.alert('Error', e.message); } } },
    ]);
  // Two confirmations in a row, so an X account is never disconnected by accident.
  function askDisconnectX() {
    const id = xAcct.id;
    Alert.alert('Disconnect X?', `@${xAcct.handle} will no longer be used to post your reports.`, [
      { text: 'Keep connected', style: 'cancel' },
      { text: 'Continue', onPress: () => Alert.alert('Are you sure?', 'This is the final step. You can connect X again later.', [
        { text: 'No, keep it', style: 'cancel' },
        { text: 'Yes, disconnect', style: 'destructive', onPress: async () => {
          try { await api(`/social/accounts/${id}`, { method: 'DELETE' }); setXAcct(null); }
          catch (e: any) { Alert.alert('X account', e.message); }
        } },
      ]) },
    ]);
  }

  async function toggleX() {
    try {
      if (xAcct) { askDisconnectX(); return; }
      if (!(await connectXAccount())) return;
      const a = await api('/social/accounts'); setXAcct(a.find((x: any) => x.provider === 'x') || null);
    } catch (e: any) { Alert.alert('X account', e.message); }
  }

  return (
    <ScrollView style={{ backgroundColor: '#F5F7F9' }} contentContainerStyle={{ paddingBottom: 30 }}>
      {/* top of the profile, laid out like Instagram: photo and numbers side by side, then name, then buttons */}
      <View style={{ backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: c.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={changePhoto} disabled={saving} accessibilityLabel="Change photo">
            {me?.avatar_url
              ? <Image source={{ uri: me.avatar_url }} style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: c.line }} />
              : <View style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: '#EFEFEF', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="person" size={40} color="#A8A8A8" /></View>}
            <View style={{ position: 'absolute', right: 0, bottom: 2, backgroundColor: DARK, borderRadius: 12, padding: 5, borderWidth: 2, borderColor: '#fff' }}><Ionicons name="camera" size={12} color="#fff" /></View>
          </TouchableOpacity>
          <View style={{ flex: 1, flexDirection: 'row', marginLeft: 12 }}>
            <Stat n={stats?.reports} label="Reports" /><Stat n={stats?.upvotes} label="Upvotes" /><Stat n={stats?.reposts} label="Reposts" />
          </View>
        </View>
        <Text style={{ fontSize: 14, fontWeight: '700', color: DARK, marginTop: 12 }}>{me?.display_name || 'Anonymous Citizen'}</Text>
        {!!me?.username && <Text style={{ color: c.muted, fontSize: 13.5, marginTop: 1 }}>@{me.username}</Text>}
        {editing ? (
          <View style={{ marginTop: 10 }}>
            <Text style={lab}>Name</Text>
            <TextInput value={name} onChangeText={setName} maxLength={60} placeholder="Your name" style={inp} />
            <Text style={lab}>Phone</Text>
            <TextInput value={phone} onChangeText={setPhone} maxLength={20} keyboardType="phone-pad" placeholder="+91 98765 43210" style={inp} />
            <Text style={lab}>Email</Text>
            <Text style={{ color: c.muted, paddingVertical: 8 }}>{me?.email}</Text>
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <TouchableOpacity onPress={saveProfile} disabled={saving} style={{ backgroundColor: DARK, borderRadius: 8, paddingHorizontal: 24, paddingVertical: 10, marginRight: 10 }}><Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setEditing(false)} style={{ paddingHorizontal: 16, paddingVertical: 10 }}><Text style={{ color: c.muted, fontWeight: '600' }}>Cancel</Text></TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ marginTop: 4 }}>
            <Text style={{ color: DARK, fontSize: 13.5 }}>{me?.email}</Text>
            <Text style={{ color: me?.phone ? DARK : c.muted, fontSize: 13.5, marginTop: 1 }}>{me?.phone || 'Add your phone number'}</Text>
          </View>
        )}
        {saving && <ActivityIndicator color={DARK} style={{ marginTop: 8 }} />}
        <View style={{ flexDirection: 'row', marginTop: 14 }}>
          <Btn label="Edit profile" onPress={startEdit} />
          <Btn label="New report" onPress={() => go('report')} />
          <Btn label="My reports" onPress={() => go('myReports')} last />
        </View>
      </View>

      <Card title="Activity">
        <Row icon="document-text-outline" title="My reports" sub="Track verification and department action" onPress={() => go('myReports')} right={<Text style={{ color: DARK, fontWeight: '700' }}>{stats?.reports ?? ''}</Text>} />
        <Row icon="repeat" title="My reposts" sub="Problems you reposted" onPress={() => go('reposts')} right={<Text style={{ color: DARK, fontWeight: '700' }}>{stats?.reposts ?? ''}</Text>} />
        <Row icon="bookmark-outline" title="Saved reports" sub="Bookmarked local issues" onPress={() => go('saved')} right={<Text style={{ color: DARK, fontWeight: '700' }}>{stats?.saved ?? ''}</Text>} />
      </Card>
      <Card title="Connected accounts">
        <Row icon="logo-twitter" title="X (Twitter)" sub={xAcct ? `Connected as @${xAcct.handle} · tap to disconnect` : 'Connect to post your reports from your own account'} onPress={toggleX}
          right={<Text style={{ color: xAcct ? DARK : c.muted, fontWeight: '700', fontSize: 13 }}>{xAcct ? 'Connected' : 'Connect'}</Text>} />
      </Card>
      <Card title="Notifications">
        <Row icon="notifications-outline" title="Report status updates" sub="When AI screening or publishing finishes"
          right={<Switch value={me?.notify_status ?? true} disabled={!me} onValueChange={(v) => setPref('notify_status', v)} trackColor={{ true: DARK }} />} />
        <Row icon="megaphone-outline" title="Official responses" sub="Verification and official updates"
          right={<Switch value={me?.notify_official ?? true} disabled={!me} onValueChange={(v) => setPref('notify_official', v)} trackColor={{ true: DARK }} />} />
      </Card>
      <Card title="Privacy and help">
        <Row icon="location-outline" title="Location permission" sub="Used to tag reports and show problems near you" onPress={() => Linking.openSettings()} />
        <Row icon="notifications-circle-outline" title="Nearby problem alerts" sub={alertsOn ? 'On · tap to turn off' : 'Off · get alerted when a reported problem is near you'}
          onPress={toggleAlerts} right={<Switch value={alertsOn} onValueChange={toggleAlerts} />} />
        <Row icon="shield-checkmark-outline" title="Photo privacy" sub="How your photos and location are protected"
          onPress={() => Alert.alert('Photo privacy', 'Before a photo is shown publicly, the hidden camera data inside it (such as exact GPS, phone model and time) is removed.\n\nOther people see only an approximate location, about 110 metres. Anonymous reports show a random alias instead of your name.\n\nYou can hide any report of yours at any time from My reports.')} />
        <Row icon="ban-outline" title="Blocked users" sub="People whose posts you have hidden" onPress={() => go('blocked')} />
        <Row icon="help-circle-outline" title="Help and support" onPress={() => openPage('help')} />
        <Row icon="document-text-outline" title="Terms of use" onPress={() => openPage('terms')} />
        <Row icon="lock-closed-outline" title="Privacy policy" onPress={() => openPage('privacy')} />
      </Card>
      <Text style={{ color: c.muted, marginHorizontal: 20, marginTop: 12, lineHeight: 18, fontSize: 12 }}>
        Every anonymous report uses a fresh random alias (such as Citizen_4821), so your reports cannot be linked together or traced to your real name.
      </Text>
      <Card>
        <Row icon="log-out-outline" title="Log out" onPress={() => supabase.auth.signOut()} />
        <Row icon="trash-outline" title="Delete account" sub="Permanently deletes your account and reports" onPress={confirmDelete} danger />
      </Card>
    </ScrollView>
  );
}

const lab = { color: c.muted, fontSize: 12, fontWeight: '700', marginTop: 8, marginBottom: 4 } as const;
const inp = { borderWidth: 1, borderColor: c.line, borderRadius: 10, padding: 10, fontSize: 15 } as const;
