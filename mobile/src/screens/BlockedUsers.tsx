import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { api } from '../api';
import { c } from '../theme';
import { Header } from '../components/Header';

export default function BlockedUsers() {
  const [items, setItems] = useState<any[]>([]);
  const load = useCallback(() => api('/users/blocked').then(setItems).catch((e: any) => Alert.alert('Error', e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function unblock(id: string) {
    try { await api(`/users/blocked/${id}`, { method: 'DELETE' }); load(); }
    catch (e: any) { Alert.alert('Could not unblock', e.message); }
  }
  return (
    <View style={{ flex: 1 }}>
      <Header title="Blocked users" />
      <FlatList data={items} keyExtractor={(u) => u.id}
        ListEmptyComponent={<Text style={{ color: c.muted, textAlign: 'center', padding: 30 }}>You have not blocked anyone.</Text>}
        renderItem={({ item }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: c.line }}>
            <Text style={{ flex: 1, color: c.text, fontWeight: '600' }}>{item.name}</Text>
            <Pressable onPress={() => unblock(item.id)} hitSlop={10}><Text style={{ color: c.green, fontWeight: '700' }}>Unblock</Text></Pressable>
          </View>
        )} />
    </View>
  );
}
