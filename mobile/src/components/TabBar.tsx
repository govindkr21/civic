import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { c } from '../theme';

export const TABS = [
  { key: 'home', label: 'Home', icon: 'home-outline' },
  { key: 'explore', label: 'Explore', icon: 'compass-outline' },
  { key: 'report', label: 'Report', icon: 'camera-outline' },
  { key: 'mine', label: 'My Reports', icon: 'document-text-outline' },
  { key: 'profile', label: 'Profile', icon: 'person-outline' },
] as const;

export function TabBar({ active, onChange }: { active: string; onChange: (k: string) => void }) {
  return (
    <View style={s.bar}>
      {TABS.map((t) => {
        const on = active === t.key;
        const center = t.key === 'report';
        return (
          <Pressable key={t.key} style={s.item} onPress={() => onChange(t.key)}>
            {center ? <View style={s.fab}><Ionicons name={t.icon} size={26} color="#fff" /></View>
              : <Ionicons name={t.icon} size={22} color={on ? c.green : c.muted} />}
            <Text style={{ fontSize: 11, marginTop: 2, color: on || center ? c.green : c.muted, fontWeight: on || center ? '700' : '400' }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const s = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.line, backgroundColor: '#fff', paddingBottom: 6, paddingTop: 6 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  fab: { width: 52, height: 52, borderRadius: 26, backgroundColor: c.green, alignItems: 'center', justifyContent: 'center', marginTop: -26 },
});
