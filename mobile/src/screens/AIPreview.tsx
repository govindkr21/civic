import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { useNav } from '../nav';
import { c } from '../theme';

const DARK = '#262626';   // the report flow is kept plain black and grey
import { Header, PrimaryButton } from '../components/Header';

export default function AIPreview({ reportId }: { reportId: string }) {
  const { go } = useNav();
  const [ai, setAi] = useState<any>(null);
  const [caption, setCaption] = useState('');
  const [waited, setWaited] = useState(0);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const r = await api(`/reports/${reportId}/ai-result`);
        if (!alive) return;
        if (r.ai_status === 'done' || r.ai_status === 'failed') { setAi(r); setCaption(r.caption || ''); return; }
      } catch {}
      if (alive) { setWaited((w) => w + 1); setTimeout(tick, 2500); }
    };
    tick();
    return () => { alive = false; };
  }, [reportId]);

  const res = ai?.result;
  const a = res?.analysis || {};
  return (
    <View style={{ flex: 1 }}>
      <Header title="Review your report" />
      {!ai ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <ActivityIndicator size="large" color={DARK} />
          <Text style={{ marginTop: 16, fontWeight: '700' }}>AI is preparing your report…</Text>
          <Text style={{ color: c.muted, marginTop: 6, textAlign: 'center' }}>
            {waited > 2 ? 'You do not have to wait. Your report is saved. If you post now, it still goes live only after the AI check passes.' : 'Your report is saved. You can leave this screen and come back from My Reports.'}
          </Text>
          {waited > 2 && <PrimaryButton label="Post now, without waiting for AI" onPress={() => go('publish', { reportId, caption: '' }, true)} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          <Text style={{ color: c.muted }}>Report {reportId}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 10 }}>
            <Pill t={`Category: ${(ai.category || 'unknown').replace('_', ' ')}`} />
            {res?.severity && <Pill t={`Severity: ${res.severity}`} />}
            {res?.evidence_quality && <Pill t={`Evidence: ${res.evidence_quality}`} />}
            {res?.duplicate_flag && <Pill t="Possible duplicate nearby" warn />}
            {res?.review_required && <Pill t="Needs moderator review" warn />}
          </View>
          {(res?.civic_relevance === 'none' || res?.civic_relevance === 'low') && <Text style={{ color: c.red, fontWeight: '700', marginBottom: 8 }}>This does not look like a real civic problem. A moderator will check it before it appears publicly. If it is a real problem, add a clear description or a better photo.</Text>}
          {res?.provider === 'none' && <Text style={{ color: c.amber, marginBottom: 8 }}>AI analysis is not available right now. Your own description is used, and a moderator will review before it appears publicly.</Text>}
          {!!a.image_observations && <Text style={{ color: c.muted, marginBottom: 10 }}>What the AI saw: {a.image_observations}</Text>}
          {!!a.missing_information?.length && <Text style={{ color: c.amber, marginBottom: 10 }}>Missing: {a.missing_information.join('; ')}</Text>}
          <Text style={{ fontWeight: '700', marginBottom: 6 }}>Caption (you can edit it)</Text>
          <TextInput value={caption} onChangeText={setCaption} multiline maxLength={280}
            style={{ borderWidth: 1, borderColor: c.line, borderRadius: 10, padding: 12, minHeight: 90, textAlignVertical: 'top' }} />
          <Text style={{ color: c.muted, textAlign: 'right', fontSize: 12 }}>{caption.length}/280</Text>
          <PrimaryButton label="Continue" onPress={() => go('publish', { reportId, caption }, true)} />
        </ScrollView>
      )}
    </View>
  );
}
const Pill = ({ t, warn }: { t: string; warn?: boolean }) => (
  <Text style={{ backgroundColor: warn ? c.amberSoft : '#F2F2F2', color: warn ? c.amber : DARK, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, fontSize: 12, fontWeight: '600', overflow: 'hidden' }}>{t}</Text>
);
