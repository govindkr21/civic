import { Pressable, StyleSheet, Text } from 'react-native';
import { c } from '../theme';

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.active]}>
      <Text style={[s.txt, active && { color: c.green, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: c.line, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6, marginRight: 8 },
  active: { borderColor: c.green, backgroundColor: c.greenSoft },
  txt: { color: c.text, fontSize: 13 },
});
