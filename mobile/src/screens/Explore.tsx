import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import type { Region } from 'react-native-maps';
import { api } from '../api';
import { quickPosition } from '../location';
import { c } from '../theme';
import { useNav } from '../nav';

// Red = danger (critical/high), orange = needs care (medium), green = minor (low / not rated).
const dot = (sev?: string) => (sev === 'critical' || sev === 'high' ? 'red' : sev === 'medium' ? 'orange' : 'green');
const NATION: Region = { latitude: 20.59, longitude: 78.96, latitudeDelta: 12, longitudeDelta: 12 };
const FIFTY_KM = 0.95; // degrees of latitude across a 50 km radius

const HAS_MAPS = !!(Constants.expoConfig?.extra as any)?.hasMaps;

export default function Explore() {
  return HAS_MAPS ? <MapExplore /> : <ListExplore />;
}

/** Used when the build has no Google Maps key: the same red / orange / green picture as a list, with no map. */
function ListExplore() {
  const { go } = useNav();
  const [items, setItems] = useState<any[] | null>(null);
  const [stats, setStats] = useState<{ red: number; orange: number; green: number; total: number } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    quickPosition().then(async (p) => {
      const q = `lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&radius_m=50000`;
      api(`/reports/analytics?${q}`).then(setStats).catch(() => {});
      setItems(await api(`/reports/nearby?${q}&limit=30`));
    }).catch((e: any) => { setErr(e.message || 'Could not load issues.'); setItems([]); });
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ padding: 16, paddingTop: 40, borderBottomWidth: 1, borderBottomColor: c.line }}>
        <Text style={{ fontSize: 18, fontWeight: '800', color: c.text }}>Issues within 50 km{stats ? ` · ${stats.total}` : ''}</Text>
        {stats ? (
          <View style={{ flexDirection: 'row', marginTop: 12 }}>
            <Stat color="#D32F2F" n={stats.red} label="Danger" />
            <Stat color="#EF6C00" n={stats.orange} label="Needs care" />
            <Stat color="#2E7D32" n={stats.green} label="Minor" />
          </View>
        ) : !err && <ActivityIndicator color={c.green} style={{ marginTop: 12 }} />}
      </View>
      {err ? <Text style={{ color: c.red, padding: 20 }}>{err}</Text> : !items ? null : (
        <FlatList data={items} keyExtractor={(r) => r.id} initialNumToRender={8}
          ListEmptyComponent={<Text style={{ color: c.muted, padding: 30, textAlign: 'center' }}>No issues near you yet.</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => go('details', { reportId: item.report_number })} style={{ flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderBottomColor: c.line }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, marginRight: 12, backgroundColor: item.severity === 'critical' || item.severity === 'high' ? '#D32F2F' : item.severity === 'medium' ? '#EF6C00' : '#2E7D32' }} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontWeight: '700', color: c.text }}>{(item.caption || item.category || 'Civic report').split(/[.\n]/)[0]}</Text>
                <Text style={{ color: c.muted, fontSize: 12 }}>{(item.category || 'report').replace('_', ' ')}{item.distance_m != null ? ` · ${(item.distance_m / 1000).toFixed(1)} km away` : ''}</Text>
              </View>
            </Pressable>
          )} />
      )}
    </View>
  );
}

function MapExplore() {
  // Loaded only when the build has a Maps key, so a build without one can never fail because of the map.
  const { default: MapView, Marker } = require('react-native-maps');
  const { go } = useNav();
  const map = useRef<any>(null);
  const timer = useRef<any>(null);
  const me = useRef<{ lat: number; lon: number } | null>(null);
  const [markers, setMarkers] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState(false);
  const [stats, setStats] = useState<{ red: number; orange: number; green: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  // The map shows at once. It then jumps to the phone's last known position, with no waiting for GPS.
  useEffect(() => {
    quickPosition().then((p) => {
      me.current = p;
      map.current?.animateToRegion({ latitude: p.lat, longitude: p.lon, latitudeDelta: 0.08, longitudeDelta: 0.08 }, 300);
    }).catch(() => setNote('Turn on location to see issues near you.'));
  }, []);

  function load(r: Region) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const q = `min_lat=${r.latitude - r.latitudeDelta / 2}&max_lat=${r.latitude + r.latitudeDelta / 2}&min_lon=${r.longitude - r.longitudeDelta / 2}&max_lon=${r.longitude + r.longitudeDelta / 2}`;
      api(`/reports/map?${q}`).then(setMarkers).catch(() => {});
    }, 350);
  }

  async function toggleAnalytics() {
    if (analytics) { setAnalytics(false); return; }
    setBusy(true);
    try {
      const p = me.current || (await quickPosition());
      me.current = p;
      setAnalytics(true);
      map.current?.animateToRegion({ latitude: p.lat, longitude: p.lon, latitudeDelta: FIFTY_KM, longitudeDelta: FIFTY_KM }, 500);
      setStats(await api(`/reports/analytics?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&radius_m=50000`));
    } catch (e: any) { setNote(e.message || 'Could not load analytics.'); setAnalytics(false); }
    finally { setBusy(false); }
  }

  return (
    <View style={{ flex: 1 }}>
      <MapView ref={map} style={{ flex: 1 }} initialRegion={NATION} showsUserLocation onRegionChangeComplete={load} onMapReady={() => load(NATION)}>
        {markers.map((m: any) => (
          <Marker key={m.report_number} coordinate={{ latitude: Number(m.latitude), longitude: Number(m.longitude) }}
            pinColor={dot(m.severity)} tracksViewChanges={false} title={(m.category || 'Report').replace('_', ' ')} description={m.caption?.slice(0, 80)}
            onCalloutPress={() => go('details', { reportId: m.report_number })} />
        ))}
      </MapView>

      <Pressable onPress={toggleAnalytics} style={{ position: 'absolute', top: 40, right: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: analytics ? c.green : '#fff',
        paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4 }}>
        {busy ? <ActivityIndicator size="small" color={analytics ? '#fff' : c.green} /> : <Ionicons name="stats-chart" size={18} color={analytics ? '#fff' : c.green} />}
        <Text style={{ marginLeft: 6, fontWeight: '700', color: analytics ? '#fff' : c.green }}>Analytics</Text>
      </Pressable>

      {!!note && !analytics && <Text style={{ position: 'absolute', top: 44, left: 14, right: 150, backgroundColor: '#fff', padding: 8, borderRadius: 10, color: c.muted }}>{note}</Text>}

      {analytics && (
        <View style={{ position: 'absolute', left: 12, right: 12, bottom: 14, backgroundColor: '#fff', borderRadius: 16, padding: 14, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6 }}>
          <Text style={{ fontWeight: '800', color: c.text, marginBottom: 8 }}>Issues within 50 km{stats ? ` · ${stats.total} total` : ''}</Text>
          {!stats ? <ActivityIndicator color={c.green} /> : (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Stat color="#D32F2F" n={stats.red} label="Danger" />
              <Stat color="#EF6C00" n={stats.orange} label="Needs care" />
              <Stat color="#2E7D32" n={stats.green} label="Minor" />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const Stat = ({ color, n, label }: { color: string; n: number; label: string }) => (
  <View style={{ flex: 1, alignItems: 'center' }}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color, marginRight: 6 }} />
      <Text style={{ fontSize: 22, fontWeight: '800', color: c.text }}>{n}</Text>
    </View>
    <Text style={{ color: c.muted, fontSize: 12, marginTop: 2 }}>{label}</Text>
  </View>
);
