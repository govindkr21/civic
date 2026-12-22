import { Text, View } from 'react-native';
import { c } from '../theme';

export default function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: c.text }}>{title}</Text>
      <Text style={{ color: c.muted, marginTop: 8, textAlign: 'center' }}>{note}</Text>
    </View>
  );
}
