import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../api';
import { c } from '../theme';
import { useNav } from '../nav';

type State = { up: number; down: number; rep: number; my: number; myRep: boolean };
const from = (r: any): State => ({ up: Number(r.upvotes) || 0, down: Number(r.downvotes) || 0, rep: Number(r.repost_count) || 0, my: Number(r.my_vote) || 0, myRep: !!r.my_repost });
const fromReply = (d: any): State => ({ up: d.upvotes, down: d.downvotes, rep: d.repost_count, my: d.my_vote, myRep: d.my_repost });

/** Upvote, downvote, comment and repost for one report. Upvotes and reposts raise its priority, downvotes lower it. */
export function Engage({ r }: { r: any }) {
  const { go } = useNav();
  const [s, setS] = useState<State>(from(r));
  const [busy, setBusy] = useState(false);
  // A refreshed list gives new numbers; take them in (unless a tap is in flight).
  useEffect(() => { if (!busy) setS(from(r)); }, [r.upvotes, r.downvotes, r.repost_count, r.my_vote, r.my_repost]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(optimistic: State, call: () => Promise<any>) {
    if (busy) return;
    const before = s;
    setS(optimistic); setBusy(true);
    try { setS(fromReply(await call())); }
    catch (e: any) { setS(before); Alert.alert('Could not do that', e.message); }
    finally { setBusy(false); }
  }
  const vote = (v: 1 | -1) => {
    const nv = s.my === v ? 0 : v;
    run({ ...s, my: nv, up: s.up - (s.my === 1 ? 1 : 0) + (nv === 1 ? 1 : 0), down: s.down - (s.my === -1 ? 1 : 0) + (nv === -1 ? 1 : 0) },
      () => api(`/reports/${r.report_number}/vote`, { method: 'POST', body: JSON.stringify({ value: nv }) }));
  };
  const repost = () => run({ ...s, myRep: !s.myRep, rep: s.rep + (s.myRep ? -1 : 1) },
    () => api(`/reports/${r.report_number}/repost`, { method: s.myRep ? 'DELETE' : 'POST' }));

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
      <Btn icon={s.my === 1 ? 'arrow-up-circle' : 'arrow-up-circle-outline'} n={s.up} on={s.my === 1} color={c.green} onPress={() => vote(1)} label="Upvote" />
      <Btn icon={s.my === -1 ? 'arrow-down-circle' : 'arrow-down-circle-outline'} n={s.down} on={s.my === -1} color={c.red} onPress={() => vote(-1)} label="Downvote" />
      <Btn icon="chatbubble-outline" n={Number(r.comment_count) || 0} on={false} color={c.muted} onPress={() => go('details', { reportId: r.report_number })} label="Comments" />
      <Btn icon="repeat" n={s.rep} on={s.myRep} color={c.green} onPress={repost} label="Repost" />
    </View>
  );
}

const Btn = ({ icon, n, on, color, onPress, label }: { icon: any; n: number; on: boolean; color: string; onPress: () => void; label: string }) => (
  <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 22 }}>
    <Ionicons name={icon} size={22} color={on ? color : c.muted} />
    <Text style={{ marginLeft: 5, fontSize: 13, fontWeight: on ? '700' : '500', color: on ? color : c.muted }}>{n}</Text>
  </Pressable>
);
