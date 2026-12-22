import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { c } from '../theme';

export default function SetupProfile({ initialName, onDone }: { initialName?: string; onDone: () => void }) {
  const [name, setName] = useState(initialName || '');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,20}$/.test(u)) return Alert.alert('Username', 'Choose 3-20 characters: letters, numbers, dots or underscores.');
    setBusy(true);
    try { await api('/users/me', { method: 'PATCH', body: JSON.stringify({ username: u, display_name: name.trim() || undefined }) }); onDone(); }
    catch (e: any) { Alert.alert('Could not save', e.message); } finally { setBusy(false); }
  }
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 26, fontWeight: '800', color: c.text }}>Choose your username</Text>
      <Text style={{ color: c.muted, marginTop: 6, marginBottom: 20 }}>This is how you log in and how people see you on public reports.</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Full name" style={inp} maxLength={60} />
      <TextInput value={username} onChangeText={(t) => setUsername(t.replace(/\s/g, ''))} placeholder="Username" autoCapitalize="none" autoCorrect={false} style={inp} maxLength={20} />
      <Pressable onPress={save} disabled={busy} style={{ backgroundColor: c.green, padding: 15, borderRadius: 14, alignItems: 'center', opacity: busy ? 0.6 : 1 }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{busy ? 'Saving…' : 'Continue'}</Text>
      </Pressable>
    </View>
  );
}
const inp = { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14, padding: 14, fontSize: 15, marginBottom: 12 } as const;
