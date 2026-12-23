import { useCallback, useEffect, useState } from 'react';
import { createClient, Session } from '@supabase/supabase-js';

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY);
const API = import.meta.env.VITE_API_URL as string;

async function api<T = any>(path: string, session: Session, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, ...(init.headers || {}) } });
  if (!res.ok) { let m = await res.text(); try { m = JSON.parse(m).detail; } catch {} throw new Error(typeof m === 'string' ? m : JSON.stringify(m)); }
  return res.status === 204 ? (null as T) : res.json();
}

const css = `body{font-family:system-ui,sans-serif;margin:0;background:#f5f7f6;color:#1b1f23}
header{background:#0f6b4f;color:#fff;padding:12px 20px;display:flex;gap:16px;align-items:center}
header b{font-size:18px;margin-right:auto} nav button{background:none;border:0;color:#cfe;cursor:pointer;font-size:14px;padding:6px 10px}
nav button.on{color:#fff;border-bottom:2px solid #fff} main{max-width:1000px;margin:20px auto;padding:0 16px}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px;margin-bottom:12px;display:flex;gap:14px}
.card img{width:140px;height:100px;object-fit:cover;border-radius:8px;background:#eee}.grow{flex:1}
.tag{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px;background:#eef2f6;margin-right:6px}
.critical{background:#fdecea;color:#c62828}.high{background:#fff4e0;color:#b45309}
button.a{background:#0f6b4f;color:#fff;border:0;border-radius:6px;padding:7px 12px;cursor:pointer;margin-right:6px}
button.h{background:#b45309;color:#fff;border:0;border-radius:6px;padding:7px 12px;cursor:pointer;margin-right:6px}
button.r{background:#c62828;color:#fff;border:0;border-radius:6px;padding:7px 12px;cursor:pointer}
input,textarea{padding:8px;border:1px solid #ccc;border-radius:6px;margin:4px 0;width:100%;box-sizing:border-box}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}.stat{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px}
.stat b{font-size:26px;display:block} table{width:100%;border-collapse:collapse;background:#fff} td,th{border-bottom:1px solid #eee;padding:8px;text-align:left;font-size:14px}`;

function Login() {
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState('');
  return (<main style={{ maxWidth: 360 }}><h2>Civic Vigilance · Control Center</h2>
    <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
    <input placeholder="Password" type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
    <button className="a" onClick={async () => { const { error } = await supabase.auth.signInWithPassword({ email, password: pw }); if (error) setErr(error.message); }}>Sign in</button>
    <p style={{ margin: '14px 0 6px', color: '#667' }}>or</p>
    <button className="a" onClick={async () => { const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } }); if (error) setErr(error.message); }}>Continue with Google</button>
    <p style={{ color: 'crimson' }}>{err}</p></main>);
}

function Queue({ s }: { s: Session }) {
  const [items, setItems] = useState<any[]>([]); const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/admin/review-queue', s).then(setItems).catch((e) => setMsg(e.message)), [s]);
  useEffect(() => { load(); }, [load]);
  async function act(id: string, kind: 'approve' | 'hold' | 'reject') {
    const reason = kind === 'approve' ? undefined : prompt(kind === 'reject' ? 'Rejection reason (required)' : 'What evidence is needed?') || undefined;
    if (kind !== 'approve' && !reason) return;
    try { await api(`/admin/requests/${id}/${kind}`, s, { method: 'POST', body: JSON.stringify({ reason }) }); load(); } catch (e: any) { alert(e.message); }
  }
  return (<div><h3>Official publication requests</h3><p style={{ color: 'crimson' }}>{msg}</p>
    {items.length === 0 && <p>No pending requests.</p>}
    {items.map((q) => (<div className="card" key={q.id}>{q.media_url && <img src={q.media_url} />}
      <div className="grow"><span className={`tag ${q.priority}`}>{q.priority.toUpperCase()}</span><span className="tag">{q.status}</span><span className="tag">{q.report_number}</span>
        <p>{q.caption}</p><small>AI severity: {q.severity || 'n/a'}</small><br />
        <button className="a" onClick={() => act(q.id, 'approve')}>Approve</button><button className="h" onClick={() => act(q.id, 'hold')}>Need evidence</button><button className="r" onClick={() => act(q.id, 'reject')}>Reject</button></div></div>))}</div>);
}

function Reports({ s }: { s: Session }) {
  const [items, setItems] = useState<any[]>([]); const [err, setErr] = useState('');
  const load = useCallback(() => api('/admin/reports', s).then(setItems).catch((e) => setErr(e.message)), [s]); useEffect(() => { load(); }, [load]);
  return (<div><h3>All reports</h3><p style={{ color: 'crimson' }}>{err}</p><table><thead><tr><th>ID</th><th>Status</th><th>Category</th><th>Caption</th><th /></tr></thead><tbody>
    {items.map((r) => (<tr key={r.report_number}><td>{r.report_number}</td><td>{r.status}</td><td>{r.category}</td><td>{(r.caption || '').slice(0, 80)}</td><td>
      {r.status === 'flagged_for_review' && <><button className="a" onClick={async () => { await api(`/admin/reports/${r.report_number}/approve-feed`, s, { method: 'POST' }); load(); }}>Publish</button>
        <button className="r" onClick={async () => { const reason = prompt('Reason'); if (reason) { await api(`/admin/reports/${r.report_number}/reject-feed`, s, { method: 'POST', body: JSON.stringify({ reason }) }); load(); } }}>Reject</button></>}
      {['published', 'verified', 'action_in_progress'].includes(r.status) && <button className="h" onClick={async () => { const status = prompt('verified | action_in_progress | resolved'); const message = status && prompt('Public update message'); if (status && message) { try { await api(`/admin/reports/${r.report_number}/status`, s, { method: 'POST', body: JSON.stringify({ status, message }) }); load(); } catch (e: any) { alert(e.message); } } }}>Update status</button>}
    </td></tr>))}</tbody></table></div>);
}

function Analytics({ s }: { s: Session }) {
  const [d, setD] = useState<any>(null); const [jobs, setJobs] = useState<any[]>([]); const [err, setErr] = useState('');
  const load = useCallback(() => { api('/admin/analytics', s).then(setD).catch((e) => setErr(e.message)); api('/admin/failed-jobs', s).then(setJobs).catch((e) => setErr(e.message)); }, [s]); useEffect(() => { load(); }, [load]);
  if (!d) return <p>{err || 'Loading…'}</p>;
  const stats: [string, any][] = [['Reports', d.reports_total], ['Last 24h', d.reports_24h], ['Pending official', d.pending_official], ['Flagged', d.flagged], ['Critical (AI)', d.critical_open], ['Failed/uncertain posts', d.failed_jobs], ['Outbox pending', d.outbox_pending], ['Outbox dead', d.outbox_dead]];
  return (<div><h3>Overview</h3><div className="stats">{stats.map(([k, v]) => <div className="stat" key={k}><b>{v}</b>{k}</div>)}</div>
    <h3>By category</h3><table><tbody>{d.by_category.map((c: any) => <tr key={c.category}><td>{c.category}</td><td>{c.n}</td></tr>)}</tbody></table>
    <h3>Failed publishing jobs</h3><table><tbody>{jobs.map((j) => <tr key={j.id}><td>{j.channel}</td><td>{j.status}</td><td>{j.last_error}</td>
      <td><button className="h" onClick={async () => { if (j.status !== 'uncertain' || confirm('Check X first: a post may already exist. Retry anyway?')) { await api(`/admin/jobs/${j.id}/retry`, s, { method: 'POST' }); load(); } }}>Retry</button></td></tr>)}</tbody></table></div>);
}

function Flags({ s }: { s: Session }) {
  const [items, setItems] = useState<any[]>([]); const [banned, setBanned] = useState<any[]>([]); const [err, setErr] = useState('');
  const load = useCallback(() => {
    api('/admin/flags', s).then(setItems).catch((e) => setErr(e.message));
    api('/admin/suspended', s).then(setBanned).catch(() => setBanned([])); // admins only
  }, [s]);
  useEffect(() => { load(); }, [load]);
  const post = async (path: string, question?: string) => {
    if (question && !confirm(question)) return;
    try { await api(path, s, { method: 'POST' }); load(); } catch (e: any) { alert(e.message); }
  };
  return (<div><h3>Reported by users</h3><p style={{ color: 'crimson' }}>{err}</p>
    {items.length === 0 && <p>Nothing has been reported.</p>}
    {items.map((f) => (<div className="card" key={f.id}>{f.media_url && <img src={f.media_url} />}
      <div className="grow"><span className="tag critical">{f.count} report(s)</span><span className="tag">{f.is_comment ? 'comment' : 'post'}</span><span className="tag">{f.report_number}</span>
        <p>{f.content}</p><small>Reasons: {f.reasons}{f.details ? ` — ${f.details}` : ''}</small><br />
        <button className="r" onClick={() => post(`/admin/flags/${f.id}/remove`, 'Remove this content?')}>Remove</button>{' '}
        <button className="a" onClick={() => post(`/admin/flags/${f.id}/dismiss`)}>Keep</button>
        <button className="h" onClick={() => post(`/admin/flags/${f.id}/suspend`, 'Remove the content AND suspend its author?')}>Remove and suspend</button></div></div>))}
    {banned.length > 0 && <><h3>Suspended accounts</h3><table><tbody>{banned.map((u) => <tr key={u.id}><td>{u.name}</td>
      <td><button className="a" onClick={() => post(`/admin/suspended/${u.id}/restore`)}>Restore</button></td></tr>)}</tbody></table></>}</div>);
}

function Authorities({ s }: { s: Session }) {
  const [items, setItems] = useState<any[]>([]); const [f, setF] = useState<any>({ name: '', department: '', x_handle: '', source_url: '', latitude: '', longitude: '', radius_km: '25', categories: '' });
  const load = useCallback(() => api('/admin/authorities', s).then(setItems).catch((e) => alert(e.message)), [s]); useEffect(() => { load(); }, [load]);
  async function add() {
    try { await api('/admin/authorities', s, { method: 'POST', body: JSON.stringify({ ...f, latitude: +f.latitude, longitude: +f.longitude, radius_km: +f.radius_km, categories: f.categories.split(',').map((x: string) => x.trim()).filter(Boolean) }) }); load(); } catch (e: any) { alert(e.message); }
  }
  return (<div><h3>Authority registry</h3><p style={{ color: '#666' }}>Only verified entries (with a source URL) are ever tagged. Verification requires an admin.</p>
    <table><thead><tr><th>Name</th><th>Handle</th><th>Source</th><th>Verified</th></tr></thead><tbody>{items.map((a) => <tr key={a.id}><td>{a.name}<br /><small>{a.department}</small></td><td>{a.x_handle}</td><td>{a.source_url && <a href={a.source_url} target="_blank" rel="noreferrer">source</a>}</td>
      <td>{a.verified ? '✓' : <button className="a" onClick={async () => { try { await api(`/admin/authorities/${a.id}/verify`, s, { method: 'POST' }); load(); } catch (e: any) { alert(e.message); } }}>Verify</button>}</td></tr>)}</tbody></table>
    <h4>Add authority</h4>{Object.keys(f).map((k) => <input key={k} placeholder={k} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />)}<button className="a" onClick={add}>Add (unverified)</button></div>);
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null); const [tab, setTab] = useState('queue'); const [ready, setReady] = useState(false);
  useEffect(() => { supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); }); const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s)); return () => data.subscription.unsubscribe(); }, []);
  if (!ready) return null;
  return (<><style>{css}</style>{!session ? <Login /> : (<>
    <header><b>Civic Vigilance · Control Center</b><nav>{[['queue', 'Review queue'], ['reports', 'Reports'], ['flags', 'Flagged by users'], ['overview', 'Overview'], ['authorities', 'Authorities']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
      <button style={{ background: 'none', border: '1px solid #cfe', color: '#fff', borderRadius: 6, cursor: 'pointer' }} onClick={() => supabase.auth.signOut()}>Sign out</button></header>
    <main>{tab === 'queue' && <Queue s={session} />}{tab === 'reports' && <Reports s={session} />}{tab === 'flags' && <Flags s={session} />}{tab === 'overview' && <Analytics s={session} />}{tab === 'authorities' && <Authorities s={session} />}</main></>)}</>);
}
