import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { c } from '../theme';

export const TABS = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'explore', label: 'Explore', icon: 'compass' },
  { key: 'report', label: 'Report', icon: 'camera' },
  { key: 'search', label: 'Search', icon: 'search' },
  { key: 'profile', label: 'Profile', icon: 'person' },
] as const;

function Item({ t, on, onPress }: { t: (typeof TABS)[number]; on: boolean; onPress: () => void }) {
  const pop = useRef(new Animated.Value(1)).current;
  const bar = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(bar, { toValue: on ? 1 : 0, duration: 200, useNativeDriver: true }).start();
    if (on) Animated.sequence([Animated.timing(pop, { toValue: 1.25, duration: 110, useNativeDriver: true }), Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: true })]).start();
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const center = t.key === 'report';
  return (
    <Pressable style={s.item} onPress={onPress} accessibilityRole="tab" accessibilityLabel={t.label}>
      {!center && <Animated.View style={[s.indicator, { opacity: bar, transform: [{ scaleX: bar }] }]} />}
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        {center ? <View style={s.fab}><Ionicons name="camera" size={26} color={c.text} /></View>
          : <Ionicons name={(on ? t.icon : `${t.icon}-outline`) as any} size={24} color={on ? c.green : c.text} />}
      </Animated.View>
      <Text style={{ fontSize: 11, marginTop: 2, color: on ? c.green : center ? c.text : c.muted, fontWeight: on || center ? '700' : '500' }}>{t.label}</Text>
    </Pressable>
  );
}

export function TabBar({ active, onChange }: { active: string; onChange: (k: string) => void }) {
  return (
    <View style={s.bar}>
      {TABS.map((t) => <Item key={t.key} t={t} on={active === t.key} onPress={() => onChange(t.key)} />)}
    </View>
  );
}
const s = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.line, backgroundColor: '#fff', paddingBottom: 6, paddingTop: 8 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  indicator: { position: 'absolute', top: -8, width: 28, height: 3, borderRadius: 2, backgroundColor: c.yellow },
  fab: { width: 52, height: 52, borderRadius: 26, backgroundColor: c.yellow, alignItems: 'center', justifyContent: 'center', marginTop: -26, elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4 },
});
