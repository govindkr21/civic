import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, Text, View } from 'react-native';
import { apiSWR } from '../api';
import { quickPosition } from '../location';
import { c } from '../theme';
import { FeedCard } from '../components/FeedCard';
import { Chip } from '../components/Chip';

const TABS = ['Nearby', 'Critical', 'All'];
const RADII = [5, 10, 25, 50, 0];   // km around you; 0 = "50 km+": everything, anywhere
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
      setItems(tab === 'Critical' ? data.filter((r) => Number(r.priority_score) >= 6) : data);   // red = priority 6 or more
      setLoading(false); if (fresh) setRefreshing(false);   // cached answers show at once, fresh ones replace them
    };
    try {
      if (tab === 'All' || radius === 0) await apiSWR('/reports?limit=20', show);
      else {
        const p = await quickPosition();
        await apiSWR(`/reports/nearby?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&radius_m=${radius * 1000}&limit=50`, show);
      }
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); setRefreshing(false); }
  }, [tab, radius]);

  useEffect(() => { load(); }, [load]);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: c.line }}>
        {TABS.map((t) => (
          <Text key={t} onPress={() => setTab(t)} style={{ flex: 1, textAlign: 'center', paddingVertical: 12, fontWeight: tab === t ? '700' : '400',
            color: tab === t ? (t === 'Critical' ? c.red : c.green) : c.muted, borderBottomWidth: 2, borderBottomColor: tab === t ? (t === 'Critical' ? c.red : c.green) : 'transparent' }}>{t}</Text>
        ))}
      </View>
      {tab !== 'All' && (
        <View style={{ paddingTop: 10 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, paddingHorizontal: 12 }}>
            {RADII.map((r) => <Chip key={r} label={label(r)} active={r === radius} onPress={() => setRadius(r)} />)}
          </ScrollView>
          {!loading && !err && (
            <Text style={{ paddingHorizontal: 16, paddingVertical: 8, color: c.muted }}>
              <Text style={{ color: tab === 'Critical' ? c.red : c.green, fontWeight: '800' }}>{items.length}</Text> {tab === 'Critical' ? 'critical' : ''} {items.length === 1 ? 'case' : 'cases'} {radius === 0 ? 'everywhere' : `within ${radius} km`}
            </Text>
          )}
        </View>
      )}
      {loading && !items.length ? <ActivityIndicator style={{ marginTop: 40 }} /> : err ? <Text style={{ color: c.red, padding: 20 }}>{err}</Text> : (
        <FlatList data={items} keyExtractor={(r) => r.id} renderItem={({ item }) => <FeedCard r={item} />}
          refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} initialNumToRender={4} windowSize={5} removeClippedSubviews
          ListEmptyComponent={<Text style={{ color: c.muted, padding: 30, textAlign: 'center' }}>No cases here yet. Be the first to report, or open the All tab to see everything.</Text>} />
      )}
    </View>
  );
}
