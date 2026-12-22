import { useState } from 'react';
import { Alert, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import { c } from '../theme';

const REASONS: [string, string][] = [
  ['spam', 'Spam or advertising'], ['abusive', 'Abusive, hateful or violent'], ['false_information', 'False or misleading'],
  ['private_information', 'Shows private information'], ['other', 'Something else'],
];

export type Target = { kind: 'reports' | 'comments'; id: string; canBlock: boolean };

/** Bottom sheet to report a post or comment, and optionally block its author. */
export function ReportSheet({ target, onClose, onDone }: { target: Target | null; onClose: () => void; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const noun = target?.kind === 'comments' ? 'comment' : 'post';

  async function send(path: string, body: object | undefined, title: string, message: string) {
    if (!target || busy) return;
    setBusy(true);
    try {
      await api(`/${target.kind}/${target.id}/${path}`, { method: 'POST', body: body && JSON.stringify(body) });
      onClose();
      Alert.alert(title, message);
      onDone();
    } catch (e: any) { Alert.alert('Could not send', e.message); }
    finally { setBusy(false); }
  }

  const block = () =>
    Alert.alert('Block this person?', 'You will no longer see their public posts and comments. You can unblock them from your profile.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: () => send('block', undefined, 'Blocked', 'You will not see their posts and comments.') },
    ]);

  return (
    <Modal visible={!!target} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} />
      <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 18 + insets.bottom }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: c.text, marginBottom: 8 }}>Report this {noun}</Text>
        {REASONS.map(([key, label]) => (
          <Pressable key={key} disabled={busy} style={{ paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: c.line }}
            onPress={() => send('flag', { reason: key }, 'Thank you', `A moderator will check it. This ${noun} is now hidden for you.`)}>
            <Text style={{ color: c.text }}>{label}</Text>
          </Pressable>
        ))}
        {target?.canBlock && <Pressable onPress={block} disabled={busy} style={{ paddingVertical: 13 }}><Text style={{ color: c.red, fontWeight: '700' }}>Block this person</Text></Pressable>}
        <Pressable onPress={onClose} style={{ paddingVertical: 13, alignItems: 'center' }}><Text style={{ color: c.muted }}>Cancel</Text></Pressable>
      </View>
    </Modal>
  );
}
