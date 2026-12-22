import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebView as RNWebView } from 'react-native-webview';
import { api } from '../api';
import { quickPosition } from '../location';
import { c } from '../theme';
import { useNav } from '../nav';

const WebView: any = RNWebView; // its bundled types do not match React 19's, so it is used untyped

// Red = danger (critical/high), orange = needs care (medium), green = minor (low / not rated).
const dot = (sev?: string) => (sev === 'critical' || sev === 'high' ? '#D32F2F' : sev === 'medium' ? '#EF6C00' : '#2E7D32');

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
var layer=L.layerGroup().addTo(map),me=null,tm;
function emit(){var b=map.getBounds();post({t:'bounds',n:b.getNorth(),s:b.getSouth(),e:b.getEast(),w:b.getWest()})}
map.on('moveend',function(){clearTimeout(tm);tm=setTimeout(emit,350)});
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
window.setMarkers=function(list){layer.clearLayers();list.forEach(function(m){
 var mk=L.circleMarker([m.lat,m.lon],{radius:9,color:'#fff',weight:2,fillColor:m.c,fillOpacity:.95}).addTo(layer);
 var el=document.createElement('div');el.innerHTML='<b>'+esc(m.title)+'</b><br>';
 var a=document.createElement('a');a.textContent='View report';a.href='#';a.onclick=function(e){e.preventDefault();post({t:'open',id:m.id})};
 el.appendChild(a);mk.bindPopup(el)})};
window.flyTo=function(lat,lon,z){map.setView([lat,lon],z)};
window.setMe=function(lat,lon){if(me)map.removeLayer(me);me=L.circleMarker([lat,lon],{radius:7,color:'#fff',weight:3,fillColor:'#1976D2',fillOpacity:1}).addTo(map)};
post({t:'ready'});emit();}
</script></body></html>`;

export default function Explore() {
  const { go } = useNav();
  const web = useRef<any>(null);
  const ready = useRef(false);
  const me = useRef<{ lat: number; lon: number } | null>(null);
  const [analytics, setAnalytics] = useState(false);
  const [stats, setStats] = useState<{ red: number; orange: number; green: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const run = (js: string) => web.current?.injectJavaScript(`${js};true;`);
  const showMe = useCallback((zoom: number) => {
    if (!ready.current || !me.current) return;
    run(`window.setMe(${me.current.lat},${me.current.lon});window.flyTo(${me.current.lat},${me.current.lon},${zoom})`);
  }, []);

  // Position comes from the last known fix, so the map centres on you almost at once.
  useEffect(() => {
    quickPosition().then((p) => { me.current = p; showMe(13); }).catch(() => setNote('Turn on location to see issues near you.'));
  }, [showMe]);

  async function onMessage(e: { nativeEvent: { data: string } }) {
    let m: any; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.t === 'ready') { ready.current = true; showMe(analytics ? 9 : 13); }
    else if (m.t === 'failed') setNote('The map could not load. Check your internet connection.');
    else if (m.t === 'open') go('details', { reportId: m.id });
    else if (m.t === 'bounds') {
      try {
        const list = await api(`/reports/map?min_lat=${m.s}&max_lat=${m.n}&min_lon=${m.w}&max_lon=${m.e}`);
        const pts = list.map((r: any) => ({ id: r.report_number, lat: Number(r.latitude), lon: Number(r.longitude), c: dot(r.severity),
          title: `${(r.category || 'Report').replace('_', ' ')}${r.caption ? ' · ' + String(r.caption).slice(0, 60) : ''}` }));
        run(`window.setMarkers(${JSON.stringify(pts)})`);
      } catch { /* the next move tries again */ }
    }
  }

  async function toggleAnalytics() {
    if (analytics) { setAnalytics(false); showMe(13); return; }
    setBusy(true);
    try {
      const p = me.current || (await quickPosition());
      me.current = p; setAnalytics(true); showMe(9);   // zoom 9 shows about a 50 km radius
      setStats(await api(`/reports/analytics?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}&radius_m=50000`));
    } catch (e: any) { setNote(e.message || 'Could not load analytics.'); setAnalytics(false); }
    finally { setBusy(false); }
  }

  return (
    <View style={{ flex: 1 }}>
      <WebView ref={web} originWhitelist={['*']} source={{ html: HTML, baseUrl: 'https://civic-web-page.vercel.app' }} onMessage={onMessage}
        javaScriptEnabled domStorageEnabled setSupportMultipleWindows={false} overScrollMode="never"
        onShouldStartLoadWithRequest={(r: { url: string }) => r.url.startsWith('about:') || r.url.startsWith('data:') || r.url.startsWith('https://civic-web-page.vercel.app')} />

      <Pressable onPress={toggleAnalytics} style={{ position: 'absolute', top: 40, right: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: analytics ? c.green : '#fff',
        paddingHorizontal: 14, paddingVertical: 10, borderRadius: 22, elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4 }}>
        {busy ? <ActivityIndicator size="small" color={analytics ? '#fff' : c.green} /> : <Ionicons name="stats-chart" size={18} color={analytics ? '#fff' : c.green} />}
        <Text style={{ marginLeft: 6, fontWeight: '700', color: analytics ? '#fff' : c.green }}>Analytics</Text>
      </Pressable>

      {!!note && <Text style={{ position: 'absolute', top: 44, left: 14, right: 150, backgroundColor: '#fff', padding: 8, borderRadius: 10, color: c.muted }}>{note}</Text>}

      <View style={{ position: 'absolute', left: 12, right: 12, bottom: 14, backgroundColor: '#fff', borderRadius: 16, padding: 12, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6 }}>
        {analytics ? (
          <>
            <Text style={{ fontWeight: '800', color: c.text, marginBottom: 8 }}>Issues within 50 km{stats ? ` · ${stats.total} total` : ''}</Text>
            {!stats ? <ActivityIndicator color={c.green} /> : (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Stat color="#D32F2F" n={stats.red} label="Danger" />
                <Stat color="#EF6C00" n={stats.orange} label="Needs care" />
                <Stat color="#2E7D32" n={stats.green} label="Minor" />
              </View>
            )}
          </>
        ) : (
          <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
            <Legend color="#D32F2F" label="Danger" /><Legend color="#EF6C00" label="Needs care" /><Legend color="#2E7D32" label="Minor" />
          </View>
        )}
      </View>
    </View>
  );
}

const Legend = ({ color, label }: { color: string; label: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color, marginRight: 6 }} />
    <Text style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
  </View>
);
const Stat = ({ color, n, label }: { color: string; n: number; label: string }) => (
  <View style={{ flex: 1, alignItems: 'center' }}>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color, marginRight: 6 }} />
      <Text style={{ fontSize: 22, fontWeight: '800', color: c.text }}>{n}</Text>
    </View>
    <Text style={{ color: c.muted, fontSize: 12, marginTop: 2 }}>{label}</Text>
  </View>
);
