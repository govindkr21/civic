import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, Text, View } from 'react-native';
import { apiSWR } from '../api';
import { quickPosition } from '../location';
import { c } from '../theme';
import { Chip } from '../components/Chip';
import { FeedCard } from '../components/FeedCard';

const TABS = ['Nearby', 'Critical', 'All'];
const RADII = [1, 5, 10, 25, 50, 0];   // 0 = "50 km+": everything, anywhere
const label = (r: number) => (r === 0 ? '50 km+' : `${r} km`);

export default function HomeScreen() {
  const [tab, setTab] = useState('Nearby');
  const [radius, setRadius] = useState(5);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    const show = (data: any[], fresh: boolean) => {
      setItems(tab === 'Critical' ? data.filter((r) => r.severity === 'critical' || r.severity === 'high') : data);
      setLoading(false); if (fresh) setRefreshing(false);   // cached answers show at once, fresh ones replace them
    };
    try {
      if (tab === 'All' || radius === 0) await apiSWR('/reports?limit=20', show);
      else {
        const p = await quickPosition();
        await apiSWR(`/reports/nearby?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&radius_m=${radius * 1000}&limit=30`, show);
      }
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); setRefreshing(false); }
  }, [tab, radius]);

  useEffect(() => { load(); }, [load]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: c.line }}>
        {TABS.map((t) => (
          <Text key={t} onPress={() => setTab(t)} style={{ flex: 1, textAlign: 'center', paddingVertical: 12, fontWeight: tab === t ? '700' : '400',
            color: tab === t ? c.green : c.muted, borderBottomWidth: 2, borderBottomColor: tab === t ? c.green : 'transparent' }}>{t}</Text>
        ))}
      </View>
      {tab !== 'All' && (
        <View style={{ paddingTop: 10 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, paddingHorizontal: 12 }}>
            {RADII.map((r) => <Chip key={r} label={label(r)} active={r === radius} onPress={() => setRadius(r)} />)}
          </ScrollView>
          {!loading && !err && (
            <Text style={{ paddingHorizontal: 16, paddingVertical: 8, color: c.muted }}>
              <Text style={{ color: c.green, fontWeight: '800' }}>{items.length}</Text> {items.length === 1 ? 'case' : 'cases'} {radius === 0 ? 'everywhere' : `within ${radius} km`}{tab === 'Critical' ? ' (high priority)' : ''}{radius === 0 ? '' : ' · widen the area to see more'}
            </Text>
          )}
        </View>
      )}
      {loading && !items.length ? <ActivityIndicator style={{ marginTop: 40 }} /> : err ? <Text style={{ color: c.red, padding: 20 }}>{err}</Text> : (
        <FlatList data={items} keyExtractor={(r) => r.id} renderItem={({ item }) => <FeedCard r={item} />}
          refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} initialNumToRender={4} windowSize={5} removeClippedSubviews
          ListEmptyComponent={<Text style={{ color: c.muted, padding: 30, textAlign: 'center' }}>No cases here yet. Try a wider area, or be the first to report.</Text>} />
      )}
    </View>
  );
}
