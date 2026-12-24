import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { WebView as RNWebView } from 'react-native-webview';
import { api } from '../api';
import { quickPosition } from '../location';
import { c } from '../theme';
import { useNav } from '../nav';
import { Chip } from '../components/Chip';

const WebView: any = RNWebView; // its bundled types do not match React 19's, so it is used untyped

// Colour = priority: red (urgent), orange (needs care), green (minor). Upvotes and reposts push a problem up, downvotes push it down.
const COLOR: Record<string, string> = { red: '#D32F2F', orange: '#EF6C00', green: '#2E7D32' };
const RANGES = [1, 5, 10, 25, 50, 0];   // km; 0 = "50 km+": every problem, anywhere
const ZOOM: Record<number, number> = { 1: 14, 5: 12, 10: 11, 25: 10, 50: 9, 0: 5 };
const rLabel = (r: number) => (r === 0 ? '50 km+' : `${r} km`);
const LIVE_MS = 15000;   // numbers and dots refresh by themselves

// The map is OpenStreetMap drawn by Leaflet inside a web view: no API key, no billing account.
const HTML = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{height:100%;margin:0;background:#e8eef2}#err{position:absolute;top:50%;left:0;right:0;text-align:center;font:14px sans-serif;color:#555;display:none}</style></head>
<body><div id="m"></div><div id="err">The map could not load. Check your internet connection.</div><script>
function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))}
if(!window.L){document.getElementById('err').style.display='block';post({t:'failed'})}else{
var map=L.map('m',{zoomControl:false}).setView([20.59,78.96],5);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
var layer=L.layerGroup().addTo(map),me=null,tm,focusId=null;
function emit(){var b=map.getBounds();post({t:'bounds',n:b.getNorth(),s:b.getSouth(),e:b.getEast(),w:b.getWest()})}
map.on('moveend',function(){clearTimeout(tm);tm=setTimeout(emit,350)});
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
window.setMarkers=function(list){layer.clearLayers();list.forEach(function(m){
 var f=m.id===focusId;
 var mk=L.circleMarker([m.lat,m.lon],{radius:f?13:9,color:f?'#1695D8':'#fff',weight:f?4:2,fillColor:m.c,fillOpacity:.95}).addTo(layer);
 var el=document.createElement('div');el.innerHTML='<b>'+esc(m.title)+'</b><br>';
 var a=document.createElement('a');a.textContent='View report';a.href='#';a.onclick=function(e){e.preventDefault();post({t:'open',id:m.id})};
 el.appendChild(a);mk.bindPopup(el);if(f)mk.openPopup()})};
window.setFocus=function(id){focusId=id};
window.flyTo=function(lat,lon,z){map.setView([lat,lon],z)};
window.setMe=function(lat,lon){if(me)map.removeLayer(me);me=L.circleMarker([lat,lon],{radius:7,color:'#fff',weight:3,fillColor:'#1976D2',fillOpacity:1}).addTo(map)};
post({t:'ready'});emit();}
</script></body></html>`;

type Focus = { lat: number; lon: number; id: string };

/** The map. With `focus` it opens on that one report's spot, with its pin highlighted and a back button. */
export default function Explore({ focus }: { focus?: Focus }) {
  const { go, back } = useNav();
  const web = useRef<any>(null);
  const ready = useRef(false);
  const me = useRef<{ lat: number; lon: number } | null>(null);
  const bounds = useRef<any>(null);
  const seq = useRef(0);
  const statSeq = useRef(0);
  const [range, setRange] = useState(5);
  const [stats, setStats] = useState<{ red: number; orange: number; green: number; total: number } | null>(null);
  const [note, setNote] = useState('');

  const run = (js: string) => web.current?.injectJavaScript(`${js};true;`);
  const showMe = useCallback((zoom: number) => {
    if (!ready.current) return;
    if (focus) { run(`window.setFocus(${JSON.stringify(focus.id)});window.flyTo(${Number(focus.lat)},${Number(focus.lon)},17)`); return; }   // opened from a report
    if (!me.current) return;
    run(`window.setMe(${me.current.lat},${me.current.lon});window.flyTo(${me.current.lat},${me.current.lon},${zoom})`);
  }, [focus?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMarkers = useCallback(async () => {
    const m = bounds.current; if (!m) return;
    const mine = ++seq.current;
    try {
      const list = await api(`/reports/map?min_lat=${m.s}&max_lat=${m.n}&min_lon=${m.w}&max_lon=${m.e}`);
      if (mine !== seq.current) return;   // a newer request replaced this one
      const pts = list.map((r: any) => ({ id: r.report_number, lat: Number(r.latitude), lon: Number(r.longitude), c: COLOR[r.level] || COLOR.green,
        title: `${(r.category || 'Report').replace('_', ' ')}${r.caption ? ' · ' + String(r.caption).slice(0, 60) : ''}` }));
      run(`window.setMarkers(${JSON.stringify(pts)})`);
    } catch { /* the next refresh tries again */ }
  }, []);

  const loadStats = useCallback(async () => {
    const p = me.current; if (!p || focus) return;
    const mine = ++statSeq.current;
    try { const d = await api(`/reports/analytics?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&radius_m=${range === 0 ? 50000 : range * 1000}${range === 0 ? '&all=true' : ''}`); if (mine === statSeq.current) { setStats(d); setNote(''); }  }
    catch (e: any) { setNote(e.message || 'Could not load the numbers.'); }
  }, [range]);

  // Position comes from the last known fix, so the map centres on you almost at once.
  useEffect(() => {
    quickPosition().then((p) => { me.current = p; showMe(ZOOM[range]); loadStats(); }).catch(() => setNote('Turn on location to see issues near you.'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Picking a range zooms the map to it and counts the problems inside it.
  useEffect(() => { setStats(null); showMe(ZOOM[range]); loadStats(); }, [range, showMe, loadStats]);

  // Real time: while this screen is open, refresh the numbers and the dots.
  useEffect(() => {
    const t = setInterval(() => { loadStats(); loadMarkers(); }, LIVE_MS);
    return () => clearInterval(t);
  }, [loadStats, loadMarkers]);

  function onMessage(e: { nativeEvent: { data: string } }) {
    let m: any; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.t === 'ready') { ready.current = true; showMe(ZOOM[range]); }
    else if (m.t === 'failed') setNote('The map could not load. Check your internet connection.');
    else if (m.t === 'open') go('details', { reportId: m.id });
    else if (m.t === 'bounds') { bounds.current = m; loadMarkers(); }
  }

  return (
    <View style={{ flex: 1 }}>
      <WebView ref={web} originWhitelist={['*']} source={{ html: HTML, baseUrl: 'https://civic-web-page.vercel.app' }} onMessage={onMessage}
        javaScriptEnabled domStorageEnabled setSupportMultipleWindows={false} overScrollMode="never"
        onShouldStartLoadWithRequest={(r: { url: string }) => r.url.startsWith('about:') || r.url.startsWith('data:') || r.url.startsWith('https://civic-web-page.vercel.app')} />

      {!!note && <Text style={{ position: 'absolute', top: 44, left: 14, right: 14, backgroundColor: '#fff', padding: 8, borderRadius: 10, color: c.muted }}>{note}</Text>}

      {focus && (
        <>
          <Pressable onPress={back} accessibilityLabel="Back" style={{ position: 'absolute', top: 40, left: 12, width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 5, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 4 }}>
            <Ionicons name="arrow-back" size={22} color={c.text} />
          </Pressable>
          <View style={{ position: 'absolute', left: 12, right: 12, bottom: 16, backgroundColor: '#fff', borderRadius: 16, padding: 14, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="location" size={22} color={c.green} />
            <Text style={{ flex: 1, marginLeft: 10, color: c.text, fontWeight: '600' }}>Where this problem was reported</Text>
            <Pressable onPress={back} style={{ backgroundColor: c.green, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 18 }}><Text style={{ color: '#fff', fontWeight: '700' }}>Done</Text></Pressable>
          </View>
        </>
      )}
      {!focus && <View style={{ position: 'absolute', left: 12, right: 12, bottom: 14, backgroundColor: '#fff', borderRadius: 16, padding: 12, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
          <Text style={{ flex: 1, fontWeight: '800', color: c.text }}>
            {stats ? <Text style={{ color: c.green, fontSize: 20 }}>{stats.total}</Text> : <Text style={{ color: c.muted }}>…</Text>} problems raised {range === 0 ? 'everywhere' : `within ${range} km`}
          </Text>
          <Text style={{ color: c.muted, fontSize: 11 }}>● live</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 8 }}>
          {RANGES.map((r) => <Chip key={r} label={rLabel(r)} active={r === range} onPress={() => setRange(r)} />)}
        </ScrollView>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Stat color={COLOR.red} n={stats?.red} label="Urgent" />
          <Stat color={COLOR.orange} n={stats?.orange} label="Needs care" />
          <Stat color={COLOR.green} n={stats?.green} label="Minor" />
        </View>
      </View>}
    </View>
  );
}

const Stat = ({ color, n, label }: { color: string; n?: number; label: string }) => (
  <View style={{ flex: 1, alignItems: 'center' }}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color, marginRight: 6 }} />
      <Text style={{ fontSize: 22, fontWeight: '800', color: c.text }}>{n ?? '–'}</Text>
    </View>
    <Text style={{ color: c.muted, fontSize: 12, marginTop: 2 }}>{label}</Text>
  </View>
);
