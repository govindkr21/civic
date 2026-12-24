import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../api';
import { c } from '../theme';
import { useNav } from '../nav';

type State = { up: number; down: number; rep: number; my: number; myRep: boolean };
const from = (r: any): State => ({ up: Number(r.upvotes) || 0, down: Number(r.downvotes) || 0, rep: Number(r.repost_count) || 0, my: Number(r.my_vote) || 0, myRep: !!r.my_repost });
const fromReply = (d: any): State => ({ up: d.upvotes, down: d.downvotes, rep: d.repost_count, my: d.my_vote, myRep: d.my_repost });
const INK = '#262626';   // Instagram's icon and text colour

/** Upvote, downvote, comment and repost, laid out like Instagram's action row. `right` goes at the far end (share, save…). */
export function Engage({ r, right }: { r: any; right?: React.ReactNode }) {
  const { go } = useNav();
  const [s, setS] = useState<State>(from(r));
  const cur = useRef<State>(s);          // what the buttons show right now (including taps still being sent)
  const confirmed = useRef<State>(s);    // what the server last confirmed
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const seq = useRef(0);
  const inflight = useRef(0);
  const show = (n: State) => { cur.current = n; setS(n); };
  // A refreshed list gives new numbers; take them in (unless taps are still being sent).
  useEffect(() => { if (!inflight.current) { const n = from(r); confirmed.current = n; show(n); } }, [r.upvotes, r.downvotes, r.repost_count, r.my_vote, r.my_repost]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Every tap shows at once and is sent in order, so tapping up, then down, then up again always works. */
  function run(next: State, call: () => Promise<any>) {
    const mine = ++seq.current;
    show(next);
    inflight.current++;
    chain.current = chain.current.then(call).then(
      (d) => { confirmed.current = fromReply(d); if (mine === seq.current) show(confirmed.current); },
      (e: any) => { if (mine === seq.current) { show(confirmed.current); Alert.alert('Could not do that', e.message); } },
    ).finally(() => { inflight.current--; });
  }
  const vote = (v: 1 | -1) => {
    const p = cur.current, nv = p.my === v ? 0 : v;
    run({ ...p, my: nv, up: p.up - (p.my === 1 ? 1 : 0) + (nv === 1 ? 1 : 0), down: p.down - (p.my === -1 ? 1 : 0) + (nv === -1 ? 1 : 0) },
      () => api(`/reports/${r.report_number}/vote`, { method: 'POST', body: JSON.stringify({ value: nv }) }));
  };
  const repost = () => {
    const p = cur.current, on = !p.myRep;
    run({ ...p, myRep: on, rep: p.rep + (on ? 1 : -1) }, () => api(`/reports/${r.report_number}/repost`, { method: on ? 'POST' : 'DELETE' }));
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
      {/* Support and "not that serious" are two separate buttons, each with its own count */}
      <Tap onPress={() => vote(1)} label="Support: boost this problem" style={[pill, s.my === 1 && { backgroundColor: c.greenSoft }]}>
        <Ionicons name={s.my === 1 ? 'arrow-up-circle' : 'arrow-up-circle-outline'} size={21} color={s.my === 1 ? c.green : INK} /><Text style={[num, s.my === 1 && { color: c.green }]}>{s.up}</Text>
      </Tap>
      <Tap onPress={() => vote(-1)} label="Not that serious" style={[pill, { marginLeft: 6 }, s.my === -1 && { backgroundColor: c.yellowSoft }]}>
        <Ionicons name={s.my === -1 ? 'arrow-down-circle' : 'arrow-down-circle-outline'} size={21} color={s.my === -1 ? c.amber : INK} /><Text style={[num, s.my === -1 && { color: c.amber }]}>{s.down}</Text>
      </Tap>
      <Pressable onPress={() => go('details', { reportId: r.report_number })} accessibilityRole="button" accessibilityLabel="Comments" style={[pill, { marginLeft: 6 }]}>
        <Ionicons name="chatbubble-outline" size={18} color={INK} /><Text style={num}>{Number(r.comment_count) || 0}</Text>
      </Pressable>
      <Tap onPress={repost} label="Repost" style={[pill, { marginLeft: 6 }, s.myRep && { backgroundColor: c.greenSoft }]}>
        <Ionicons name={s.myRep ? 'sync-circle' : 'sync-circle-outline'} size={22} color={s.myRep ? c.green : INK} /><Text style={[num, s.myRep && { color: c.green }]}>{s.rep}</Text>
      </Tap>
      <View style={{ flex: 1 }} />
      {right}
    </View>
  );
}

const pill = { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 8, borderRadius: 16, backgroundColor: 'transparent' } as const;
const num = { marginLeft: 5, fontSize: 13, fontWeight: '700', color: INK } as const;

function Tap({ onPress, label, style, children }: { onPress: () => void; label: string; style: any; children: React.ReactNode }) {
  const k = useRef(new Animated.Value(1)).current;
  const tap = () => {   // a quick "pop"
    Animated.sequence([Animated.timing(k, { toValue: 1.12, duration: 80, useNativeDriver: true }), Animated.spring(k, { toValue: 1, friction: 4, useNativeDriver: true })]).start();
    onPress();
  };
  return <Pressable onPress={tap} hitSlop={4} accessibilityRole="button" accessibilityLabel={label}><Animated.View style={[style, { transform: [{ scale: k }] }]}>{children}</Animated.View></Pressable>;
}

/** A plain icon button for the right-hand side of the action row (share, save, map). */
export function IconBtn({ name, onPress, label, active }: { name: any; onPress: () => void; label: string; active?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={{ marginLeft: 2, width: 32, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={22} color={active ? c.green : '#404040'} />
    </Pressable>
  );
}
