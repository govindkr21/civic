import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import MapView, { Marker, Region } from 'react-native-maps';
import * as Location from 'expo-location';
import { api } from '../api';
import { c } from '../theme';
import { useNav } from '../nav';

const COLORS: Record<string, string> = { critical: '#C62828', high: '#EF6C00', medium: '#F9A825', low: '#6B7280' };

export default function Explore() {
  const { go } = useNav();
  const [markers, setMarkers] = useState<any[]>([]);
  const [region, setRegion] = useState<Region | null>(null);
  const timer = useRef<any>(null);

  useEffect(() => {
    (async () => {
      let lat = 20.59, lon = 78.96, d = 12;
      try {
        const p = await Location.requestForegroundPermissionsAsync();
        if (p.granted) { const pos = await Location.getCurrentPositionAsync({}); lat = pos.coords.latitude; lon = pos.coords.longitude; d = 0.08; }
      } catch { /* GPS off: show the whole country instead of waiting for ever */ }
      setRegion({ latitude: lat, longitude: lon, latitudeDelta: d, longitudeDelta: d });
    })();
  }, []);

  function load(r: Region) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const q = `min_lat=${r.latitude - r.latitudeDelta / 2}&max_lat=${r.latitude + r.latitudeDelta / 2}&min_lon=${r.longitude - r.longitudeDelta / 2}&max_lon=${r.longitude + r.longitudeDelta / 2}`;
      api(`/reports/map?${q}`).then(setMarkers).catch(() => {});
    }, 400);
  }

  if (!region) return <Text style={{ padding: 30, color: c.muted }}>Locating…</Text>;
  return (
    <View style={{ flex: 1 }}>
      <MapView style={{ flex: 1 }} initialRegion={region} showsUserLocation onRegionChangeComplete={load} onMapReady={() => load(region)}>
        {markers.map((m) => (
          <Marker key={m.report_number} coordinate={{ latitude: Number(m.latitude), longitude: Number(m.longitude) }}
            pinColor={COLORS[m.severity] || c.green} title={(m.category || 'Report').replace('_', ' ')} description={m.caption?.slice(0, 80)}
            onCalloutPress={() => go('details', { reportId: m.report_number })} />
        ))}
      </MapView>
    </View>
  );
}
