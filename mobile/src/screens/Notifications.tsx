import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { api } from '../api';
import { c } from '../theme';
import { Header } from '../components/Header';
import { ago } from '../components/FeedCard';
import { useNav } from '../nav';

export default function Notifications() {
  const { go } = useNav();
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => { api('/notifications').then(setItems).then(() => api('/notifications/read', { method: 'POST' })).catch(() => {}); }, []);
  return (
    <View style={{ flex: 1 }}>
      <Header title="Notifications" />
      <FlatList data={items} keyExtractor={(n) => n.id}
        ListEmptyComponent={<Text style={{ color: c.muted, textAlign: 'center', padding: 30 }}>No notifications yet.</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => item.report_number && go('details', { reportId: item.report_number })}
            style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: c.line, backgroundColor: item.read ? '#fff' : c.greenSoft }}>
            <Text style={{ fontWeight: '700' }}>{item.title}</Text>
            {!!item.body && <Text style={{ color: c.muted, marginTop: 2 }}>{item.body}</Text>}
            <Text style={{ color: c.muted, fontSize: 12, marginTop: 4 }}>{ago(item.created_at)} ago</Text>
          </Pressable>
        )} />
    </View>
  );
}
