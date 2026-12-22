import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { api } from '../api';
import { c } from '../theme';
import { FeedCard, STATUS_LABEL } from '../components/FeedCard';
import { Header } from '../components/Header';
import { useNav } from '../nav';

export default function MyReports({ saved, embedded }: { saved?: boolean; embedded?: boolean }) {
  const { go } = useNav();
  const [items, setItems] = useState<any[] | null>(null);
  const load = useCallback(() => api(saved ? '/reports/saved' : '/reports/mine').then(setItems).catch(() => setItems([])), [saved]);
  useEffect(() => { load(); }, [load]);
  return (
    <View style={{ flex: 1 }}>
      {!embedded && <Header title={saved ? 'Saved reports' : 'My reports'} />}
      {!items ? <ActivityIndicator style={{ marginTop: 40 }} /> : (
        <FlatList data={items} keyExtractor={(r) => r.id} onRefresh={load} refreshing={false}
          ListEmptyComponent={<Text style={{ color: c.muted, textAlign: 'center', padding: 30 }}>{saved ? 'No saved reports yet.' : 'You have not submitted any reports yet.'}</Text>}
          renderItem={({ item }) => saved ? <FeedCard r={item} /> : (
            <Pressable onPress={() => go(item.status === 'submitted' || item.status === 'ai_prepared' ? 'aiPreview' : 'details', { reportId: item.report_number })}>
              <FeedCard r={item} />
              <Text style={{ paddingHorizontal: 16, paddingBottom: 10, color: c.muted, fontSize: 12 }}>
                {item.identity_mode === 'anonymous' ? 'Anonymous' : 'Public'}{item.publishing ? ` · ${item.publishing}` : ''} · {STATUS_LABEL[item.status] || item.status}
              </Text>
            </Pressable>
          )} />
      )}
    </View>
  );
}
