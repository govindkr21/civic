import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api, apiSWR } from '../api';
import { quickPosition } from '../location';
import { c } from '../theme';
import { FeedCard } from '../components/FeedCard';

/** Search like Instagram: type to find problems; with nothing typed, suggested problems are shown. */
export default function SearchScreen() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[] | null>(null);
  const [suggested, setSuggested] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const seq = useRef(0);
  const pos = useRef<{ lat: number; lon: number } | null>(null);

  useEffect(() => {
    (async () => {
      let path = '/reports/suggested?limit=20';
      try { const p = await quickPosition(); pos.current = p; path += `&lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`; } catch { /* no location: suggest from everywhere */ }
      apiSWR(path, (d) => setSuggested(d)).catch(() => setSuggested((x) => x || []));
    })();
  }, []);

  useEffect(() => {
    const term = q.trim();
    const mine = ++seq.current;
    if (term.length < 2) { setResults(null); setBusy(false); setErr(''); return; }
    setBusy(true);
    const t = setTimeout(() => {
      const near = pos.current ? `&lat=${pos.current.lat.toFixed(3)}&lon=${pos.current.lon.toFixed(3)}` : '';
      api(`/reports/search?q=${encodeURIComponent(term)}${near}`)
        .then((d) => { if (mine === seq.current) { setResults(d); setErr(''); } })
        .catch((e) => { if (mine === seq.current) setErr(e.message || 'Search failed'); })
        .finally(() => { if (mine === seq.current) setBusy(false); });
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const showing = results !== null;
  const list = showing ? results : suggested;
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ paddingTop: 40, paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.blueSoft, borderRadius: 12, paddingHorizontal: 12 }}>
          <Ionicons name="search" size={18} color={c.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search problems, places, categories" placeholderTextColor={c.muted} maxLength={80}
            autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, color: c.text }} />
          {busy ? <ActivityIndicator size="small" color={c.green} /> : !!q && <Pressable onPress={() => setQ('')} hitSlop={10}><Ionicons name="close-circle" size={18} color={c.muted} /></Pressable>}
        </View>
      </View>
      <Text style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, fontWeight: '800', color: c.text }}>{showing ? `Results for “${q.trim()}”` : 'Suggested problems'}</Text>
      {err ? <Text style={{ color: c.red, padding: 16 }}>{err}</Text> : !list ? <ActivityIndicator style={{ marginTop: 30 }} color={c.green} /> : (
        <FlatList data={list} keyExtractor={(r) => r.id} renderItem={({ item }) => <FeedCard r={item} />} keyboardShouldPersistTaps="handled"
          initialNumToRender={4} windowSize={5} removeClippedSubviews
          ListEmptyComponent={<Text style={{ color: c.muted, textAlign: 'center', padding: 30 }}>{showing ? 'No problems match your search.' : 'No suggestions yet. Problems near you will show up here.'}</Text>} />
      )}
    </View>
  );
}
