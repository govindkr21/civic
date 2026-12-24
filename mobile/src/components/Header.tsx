import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { c } from '../theme';
import { useNav } from '../nav';

export function Header({ title }: { title: string }) {
  const { back } = useNav();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14, paddingTop: 36, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <Pressable onPress={back} hitSlop={12}><Ionicons name="arrow-back" size={24} color={c.text} /></Pressable>
      <Text style={{ fontSize: 18, fontWeight: '700', marginLeft: 12, color: c.text }}>{title}</Text>
    </View>
  );
}

export function PrimaryButton({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || busy}
      style={{ backgroundColor: disabled ? '#9CA3AF' : '#262626', padding: 15, borderRadius: 28, alignItems: 'center', marginVertical: 8 }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>{busy ? 'Please wait…' : label}</Text>
    </Pressable>
  );
}
