import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, uploadImage } from '../api';
import { useNav } from '../nav';
import { connectXAccount } from '../x';
import { postOutcome } from '../postStatus';
import { c } from '../theme';

const DARK = '#262626';   // the report flow is kept plain black and grey

type Loc = { lat: number; lon: number; acc: number | null; label: string; place: any };
type Photo = { uri: string; capturedAt: Date; loc: Loc | null };
type Dest = 'cv' | 'cv_x' | 'x';

const DESTS: { key: Dest; title: string; sub: string }[] = [
  { key: 'cv', title: 'Civic Vigilance', sub: 'Shown to people nearby on the Civic Vigilance feed' },
  { key: 'cv_x', title: 'Civic Vigilance + X (Twitter)', sub: 'Feed, and also posted from your own X account' },
  { key: 'x', title: 'X (Twitter) only', sub: 'Posted from your own X account, not on the feed' },
];

const DRAFT_KEY = 'cv_report_draft_v1';

export default function ReportCreate() {
  const { tab, back, go } = useNav();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loc, setLoc] = useState<Loc | null>(null);
  const [locError, setLocError] = useState('');
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState<{ authorities: any[]; hashtags: string[] }>({ authorities: [], hashtags: [] });
  const [reportId, setReportId] = useState<string | null>(null);
  const [aiDone, setAiDone] = useState(false);
  const [aiNote, setAiNote] = useState('');
  const [civic, setCivic] = useState<'yes' | 'no' | null>(null);
  const [generating, setGenerating] = useState(false);
  const [posting, setPosting] = useState(false);
  const [stage, setStage] = useState('');
  const [identity, setIdentity] = useState<'anonymous' | 'public'>('anonymous');
  const [dest, setDest] = useState<Dest>('cv');
  const idem = useRef(`${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [draftNote, setDraftNote] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const locRef = useRef<Loc | null>(null);
  const started = useRef(false);

  // ---- live location (kept fresh while this screen is open) ----
  const applyPosition = useCallback(async (pos: Location.LocationObject) => {
    const base = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy ?? null };
    let place: any = null, label = `${base.lat.toFixed(5)}, ${base.lon.toFixed(5)}`;
    const l0 = { ...base, label, place };
    locRef.current = l0; setLoc(l0); setLocError('');   // coordinates are usable immediately
    try {
      const [g] = await Location.reverseGeocodeAsync({ latitude: base.lat, longitude: base.lon });
      if (g) {
        place = { name: g.name, street: g.street, city: g.city || g.subregion, district: g.district || g.subregion, region: g.region };
        label = [g.name || g.street, g.district, g.city || g.subregion, g.region].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') || label;
        const l = { ...base, label, place }; locRef.current = l; setLoc(l);
      }
    } catch { /* address lookup is optional */ }
  }, []);

  const subRef = useRef<Location.LocationSubscription | null>(null);
  const startLocation = useCallback(async () => {
    setLocError('');
    const p = await Location.requestForegroundPermissionsAsync();
    if (p.status !== 'granted') { setLocError('Location permission is off. Allow location for Expo Go in Settings, then tap Retry.'); return false; }
    if (!(await Location.hasServicesEnabledAsync())) { setLocError('Phone location (GPS) is turned off. Turn it on in the quick settings, then tap Retry.'); return false; }
    const last = await Location.getLastKnownPositionAsync();      // instant, works indoors
    if (last) applyPosition(last);
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(applyPosition).catch(() => {
      if (!locRef.current) setLocError('Could not get your location. Move near a window or turn on Wi-Fi, then tap Retry.');
    });
    subRef.current?.remove();
    subRef.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 10, timeInterval: 5000 }, applyPosition);
    return true;
  }, [applyPosition]);
  useEffect(() => () => { subRef.current?.remove(); }, []);

  // ---- camera opens straight away ----
  const takePhoto = useCallback(async (first = false) => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert('Camera permission needed', 'Allow camera access to capture evidence.'); if (first) back(); return; }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled) { if (first) back(); return; }
    setPhotos((p) => [...p, { uri: res.assets[0].uri, capturedAt: new Date(), loc: locRef.current }].slice(0, 5));
  }, [tab]);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      let restored = false;
      try {
        const raw = await AsyncStorage.getItem(DRAFT_KEY);
        const d = raw ? JSON.parse(raw) : null;
        if (d && (d.photos?.length || d.caption)) {
          setPhotos((d.photos || []).map((p: any) => ({ ...p, capturedAt: new Date(p.capturedAt) })));
          setCaption(d.caption || ''); setIdentity(d.identity || 'anonymous'); setDest(d.dest || 'cv');
          if (d.reportId) setReportId(d.reportId);
          if (d.idem) idem.current = d.idem;
          setDraftNote(true); restored = !!d.photos?.length;
        }
      } catch { /* a damaged draft is simply ignored */ }
      setHydrated(true);
      await startLocation();
      if (!restored) await takePhoto(true);
    })();
  }, [takePhoto, startLocation]);

  // Everything typed or captured is kept as a draft, so leaving this screen (or the app) never loses it.
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      if (!photos.length && !caption.trim()) { AsyncStorage.removeItem(DRAFT_KEY).catch(() => {}); return; }
      AsyncStorage.setItem(DRAFT_KEY, JSON.stringify({ photos, caption, identity, dest, reportId, idem: idem.current })).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [hydrated, photos, caption, identity, dest, reportId]);
  const discardDraft = () => Alert.alert('Discard draft?', 'The photos and text of this report will be removed.', [
    { text: 'Keep', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: async () => { await AsyncStorage.removeItem(DRAFT_KEY).catch(() => {}); setPhotos([]); setCaption(''); setReportId(null); setAiDone(false); setCivic(null); setDraftNote(false); idem.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`; takePhoto(true); } },
  ]);

  async function fromGallery() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, exif: true });
    if (res.canceled) return;
    const a = res.assets[0];
    const raw = (a.exif as any)?.DateTimeOriginal || (a.exif as any)?.DateTime;
    const m = raw ? String(raw).match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/) : null;
    if (!m) return Alert.alert('Timestamp unavailable', 'This photo has no capture time, so it cannot be used. Please take a photo with the camera.');
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (Date.now() - t.getTime() > 2 * 24 * 3600 * 1000) return Alert.alert('Photo too old', 'Evidence must be from the last 2 days.');
    setPhotos((p) => [...p, { uri: a.uri, capturedAt: t, loc: locRef.current }].slice(0, 5));
  }

  // ---- create the report (once) so AI can work on it ----
  async function ensureReport(): Promise<string> {
    if (reportId) return reportId;
    const here = photos[0].loc || locRef.current;
    if (!here) throw new Error(locError || 'Waiting for your location. Please wait a few seconds and try again.');
    const media = [];
    for (const p of photos) media.push({ ...(await uploadImage(p.uri)), type: 'image' });
    const res = await api('/reports', {
      method: 'POST', headers: { 'Idempotency-Key': idem.current },
      body: JSON.stringify({
        description: caption.trim() || null, category: null, identity_mode: 'anonymous', place: here.place,
        location: { latitude: here.lat, longitude: here.lon, accuracy_meters: here.acc },
        captured_at: photos[0].capturedAt.toISOString(), media,
      }),
    });
    setReportId(res.report_id);
    return res.report_id;
  }

  async function waitForAi(id: string, maxSeconds: number) {
    const end = Date.now() + maxSeconds * 1000;
    while (Date.now() < end) {
      const r = await api(`/reports/${id}/ai-result`);
      if (r.ai_status === 'done' || r.ai_status === 'failed') return r;
      await new Promise((ok) => setTimeout(ok, 1500));
    }
    return null;
  }

  async function generate() {
    setGenerating(true); setAiNote('');
    try {
      const id = await ensureReport();
      const r = await waitForAi(id, 30);
      if (!r) { setAiNote('The AI is taking longer than usual. You can write your own caption and post.'); return; }
      setAiDone(true);
      const ok = r.ai_status === 'done' && r.result && r.result.civic_relevance !== 'none' && !r.result.review_required && r.result.evidence_quality !== 'insufficient';
      setCivic(ok ? 'yes' : 'no');
      if (!ok) setDest('cv');   // not cleared by the AI: X is blocked, only Civic Vigilance (after admin review)
      if (r.caption) setCaption(r.caption);
      setTags({ authorities: r.authorities || [], hashtags: (r.result?.analysis?.suggested_tags || []).slice(0, 4) });
      if (r.result?.provider === 'none') setAiNote('AI is not configured, so your own text is used and a moderator reviews it before it goes public.');
      else if (!ok) setAiNote(r.ai_status === 'failed' ? 'The AI check could not finish. You can post, but an admin will review it first.' : 'The AI could not see a clear civic problem in this photo. You can still post, but it will go to an admin for review and will not appear on the feed or X until approved.');
      else if (!r.authorities?.length) setAiNote('No verified authority was found for this area yet, so nobody was tagged.');
    } catch (e: any) { Alert.alert('Could not generate', e.message); }
    finally { setGenerating(false); }
  }

  async function post() {
    if (!photos.length || !canPost) return;   // Post unlocks after Generate, or once you write your own caption (the AI still checks after posting)
    setPosting(true);
    try {
      const wantsX = dest !== 'cv';
      const ident = wantsX ? 'public' : identity;
      if (wantsX) {
        const accounts = await api('/social/accounts');
        if (!accounts.some((x: any) => x.provider === 'x') && !(await connectXAccount())) throw new Error('Connect your X account to post on X.');
      }
      const id = await ensureReport();
      const body = { identity_mode: ident, civic_feed: dest !== 'x', personal_x: wantsX, official_x_requested: false, caption: caption.trim() || null };
      const r = await api(`/reports/${id}/publishing-preferences`, { method: 'POST', body: JSON.stringify(body) });
      await AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
      const out = postOutcome(r.status);
      if (out.refused) { Alert.alert(out.title, out.body, [{ text: 'OK', onPress: () => (tab('profile'), go('myReports')) }]); return; }
      Alert.alert(out.title, `${out.body}\n\nWant Civic Vigilance to review this and post it from its own official X account too?`, [
        { text: 'Leave as it is', style: 'cancel', onPress: () => (tab('profile'), go('myReports')) },
        { text: 'Request official post', onPress: async () => {
          try { await api(`/reports/${id}/publishing-preferences`, { method: 'POST', body: JSON.stringify({ ...body, official_x_requested: true }) });
            Alert.alert('Requested', 'Civic Vigilance will review it. You can follow the status in My Reports.'); }
          catch (e: any) { Alert.alert('Could not request', e.message); }
          (tab('profile'), go('myReports')); } },
      ]);
    } catch (e: any) { Alert.alert('Could not post', e.message); }
    finally { setPosting(false); setStage(''); }
  }

  const locked = !!reportId;
  const canPost = aiDone || !!caption.trim();
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14, paddingTop: 36, borderBottomWidth: 1, borderBottomColor: c.line }}>
        <Pressable onPress={back} hitSlop={12}><Ionicons name="close" size={26} color={c.text} /></Pressable>
        <Text style={{ fontSize: 18, fontWeight: '700', marginLeft: 12, flex: 1 }}>New report</Text>
        {(photos.length > 0 || !!caption) && <Pressable onPress={discardDraft} hitSlop={10}><Text style={{ color: c.red, fontWeight: '600' }}>Discard</Text></Pressable>}
      </View>
      {draftNote && <Text style={{ backgroundColor: c.amberSoft, color: c.amber, paddingHorizontal: 14, paddingVertical: 6, fontSize: 12, fontWeight: '600' }}>Draft restored · your work is saved automatically</Text>}
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* photos with live location stamped on each */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {photos.map((p, i) => (
            <View key={i} style={{ marginRight: 10 }}>
              <Image source={{ uri: p.uri }} style={{ width: 250, height: 250, borderRadius: 14 }} />
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', padding: 8, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 }}>
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }} numberOfLines={2}>📍 {p.loc?.label ?? 'Location pending…'}</Text>
                <Text style={{ color: '#ddd', fontSize: 10 }}>{p.capturedAt.toLocaleString()}</Text>
              </View>
              {!locked && <Pressable onPress={() => setPhotos((x) => x.filter((_, k) => k !== i))} style={{ position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 14, padding: 4 }}>
                <Ionicons name="close" size={18} color="#fff" /></Pressable>}
            </View>
          ))}
        </ScrollView>
        {!locked && photos.length < 5 && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <Pressable onPress={() => takePhoto()} style={btn}><Ionicons name="camera-outline" size={18} color={DARK} /><Text style={btnTxt}>Take another picture</Text></Pressable>
            <Pressable onPress={fromGallery} style={btn}><Ionicons name="images-outline" size={18} color={DARK} /><Text style={btnTxt}>Add from gallery</Text></Pressable>
          </View>
        )}
        {locked && <Text style={{ color: c.muted, fontSize: 12, marginTop: 8 }}>Photos are locked once the AI starts working on the report.</Text>}

        {/* live location card, in Google Maps colours */}
        <View style={{ marginTop: 14, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#DADCE0', backgroundColor: '#fff' }}>
          <LinearGradient colors={['#4285F4', '#EA4335', '#FBBC05', '#34A853']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ height: 4 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: locError ? '#FCE8E6' : '#E8F0FE', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="location-sharp" size={24} color="#EA4335" />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ fontWeight: '700', color: locError ? '#D93025' : '#188038' }}>{locError ? 'Location unavailable' : '● Live location'}</Text>
              <Text style={{ color: '#202124', marginTop: 1 }}>{locError || loc?.label || 'Finding your location…'}</Text>
              {!!locError && <Text onPress={startLocation} style={{ color: '#1A73E8', fontWeight: '800', marginTop: 6 }}>Retry location</Text>}
              {loc && !locError && <Text style={{ color: '#5F6368', fontSize: 12, marginTop: 1 }}>{loc.lat.toFixed(5)}, {loc.lon.toFixed(5)}{loc.acc != null ? ` · ±${Math.round(loc.acc)} m` : ''}</Text>}
            </View>
          </View>
        </View>

        {/* caption + tags */}
        <Text style={lbl}>Caption</Text>
        <TextInput value={caption} onChangeText={setCaption} multiline maxLength={280} placeholder="Describe the problem, or let AI write it"
          style={{ borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 12, minHeight: 90, textAlignVertical: 'top' }} />
        <Pressable onPress={generate} disabled={generating || !photos.length} style={[{ marginTop: 10, borderRadius: 26, overflow: 'hidden' }, (generating || !photos.length) && { opacity: 0.5 }]}>
          <LinearGradient colors={['#4285F4', '#9B72CB', '#EA4335', '#FBBC05', '#34A853']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 14 }}>
            {generating ? <ActivityIndicator color="#fff" /> : <Ionicons name="sparkles" size={18} color="#fff" />}
            <Text style={{ color: '#fff', fontWeight: '800', marginLeft: 8, textShadowColor: 'rgba(0,0,0,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 }}>{generating ? 'Generating from photo & location…' : aiDone ? 'Regenerate caption & tags' : 'Generate caption & tag authorities'}</Text>
          </LinearGradient>
        </Pressable>
        {!!aiNote && <Text style={{ color: c.amber, marginTop: 8 }}>{aiNote}</Text>}
        {tags.authorities.length > 0 && (
          <View style={{ marginTop: 10 }}>
            <Text style={{ fontWeight: '700', marginBottom: 6 }}>Will tag responsible authorities</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {tags.authorities.map((a, i) => <Text key={i} style={chip}>@{String(a.handle).replace('@', '')} · {a.department || a.name}</Text>)}
            </View>
          </View>
        )}
        {tags.hashtags.length > 0 && <Text style={{ color: c.muted, marginTop: 8 }}>{tags.hashtags.map((t) => `#${t.replace(/^#/, '')}`).join('  ')}</Text>}

        {/* identity + destination */}
        <Text style={lbl}>Post as</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {(['anonymous', 'public'] as const).map((m) => {
            const on = (dest !== 'cv' ? 'public' : identity) === m;
            return <Pressable key={m} onPress={() => dest === 'cv' && setIdentity(m)} style={[pick, on && pickOn, dest !== 'cv' && m === 'anonymous' && { opacity: 0.4 }]}>
              <Text style={{ fontWeight: '700', color: on ? DARK : c.text }}>{m === 'anonymous' ? 'Anonymous' : 'My name'}</Text>
              <Text style={{ color: c.muted, fontSize: 12 }}>{m === 'anonymous' ? 'Random alias' : 'Shows your name'}</Text></Pressable>;
          })}
        </View>
        {dest !== 'cv' && <Text style={{ color: c.muted, fontSize: 12, marginTop: 6 }}>Posting from your own X account always shows your public name.</Text>}

        <Text style={lbl}>Where do you want to post?</Text>
        {DESTS.map((d) => {
          const blocked = civic === 'no' && d.key !== 'cv';
          return <View key={d.key} style={blocked ? { opacity: 0.35 } : undefined}><DestCard d={d} on={dest === d.key} onPress={() => { if (!blocked) setDest(d.key); }} /></View>;
        })}
        {civic === 'no' && <Text style={{ color: c.amber, fontSize: 12, marginTop: 6 }}>Posting on X is blocked for this photo because the AI did not recognise a civic problem. It can only go to Civic Vigilance, after an admin reviews it.</Text>}
        <Pressable onPress={post} disabled={posting || !photos.length || !canPost} style={[gen, { marginTop: 14, backgroundColor: DARK }, (posting || !photos.length || !canPost) && { opacity: 0.5 }]}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{posting ? 'Posting…' : civic === 'no' ? 'Post for admin review' : 'Post'}</Text>
        </Pressable>
        {!aiDone && !!photos.length && !canPost && <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center', marginTop: 8 }}>Tap “Generate caption & tag authorities” (about 5 seconds), or write your own caption, then you can post.</Text>}
        {!aiDone && !!photos.length && canPost && <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center', marginTop: 8 }}>With your own caption, the AI checks the photo right after you post. If it is not a civic problem, it goes to an admin first and not to the feed or X.</Text>}
      </ScrollView>
    </View>
  );
}
const btn = { flex: 1, flexDirection: 'row' as const, gap: 6, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: DARK, alignItems: 'center' as const, justifyContent: 'center' as const };
const btnTxt = { color: DARK, fontWeight: '700' as const, fontSize: 13 };
const lbl = { fontWeight: '700' as const, color: c.text, marginTop: 18, marginBottom: 8, fontSize: 15 };
const gen = { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: DARK, padding: 14, borderRadius: 26, marginTop: 10 };
const pick = { flex: 1, borderWidth: 1.5, borderColor: c.line, borderRadius: 12, padding: 12 };
const pickOn = { borderColor: DARK, backgroundColor: '#F2F2F2' };
const chip = { backgroundColor: '#F2F2F2', color: DARK, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, fontSize: 12, fontWeight: '600' as const, overflow: 'hidden' as const };

/** One "where to post" choice. X only is black with the bird; the Civic Vigilance choices are light sky blue mixed with light yellow. */
function DestCard({ d, on, onPress }: { d: { key: Dest; title: string; sub: string }; on: boolean; onPress: () => void }) {
  const xOnly = d.key === 'x';
  const ink = xOnly ? '#fff' : DARK;
  const inner = (
    <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14 }}>
      {d.key !== 'cv' && (
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: xOnly ? '#fff' : '#000', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
          <Ionicons name="logo-twitter" size={18} color={xOnly ? '#000' : '#fff'} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '800', color: ink, fontSize: 15 }}>{d.title}</Text>
        <Text style={{ color: xOnly ? '#D0D0D0' : '#4A4A4A', fontSize: 12, marginTop: 2 }}>{d.sub}</Text>
      </View>
      <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={ink} />
    </View>
  );
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: on }}
      style={{ marginBottom: 8, borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: on ? '#262626' : 'transparent' }}>
      {xOnly ? <View style={{ backgroundColor: '#000' }}>{inner}</View>
        : <LinearGradient colors={['#BFE6F8', '#FFF0B3']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>{inner}</LinearGradient>}
    </Pressable>
  );
}
