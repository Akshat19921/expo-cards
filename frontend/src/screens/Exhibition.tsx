import { useEffect, useState } from 'preact/hooks';
import { call } from '../lib/api';
import { cache, categories, categoryOf, findExpo, selectExpo, useStore } from '../lib/store';
import { counts } from '../lib/sync';
import { timeAgo } from '../lib/util';
import { Empty, go, Header, Icon, priorityClass, SyncBadge } from '../components';

type Row = { entryId: string; name: string; company: string; category: string; priority: string; capturedBy: string; savedAt: string; mobile: string };
type Summary = {
  total: number; today: number; byCategory: Record<string, number>; byPriority: Record<string, number>;
  byCapturer: Record<string, number>; hotLeads: Row[]; stallCost: number | null; leads: number;
  costPerLead: number | null; costPerContact: number | null;
};

export function ExhibitionScreen({ id }: { id: string }) {
  const s = useStore();
  const expo = findExpo(id);
  const [recent, setRecent] = useState<Row[]>(() => cache.get<Row[]>('recent:' + id) || []);
  const [sum, setSum] = useState<Summary | null>(() => cache.get<Summary>('sum:' + id));
  const [showSummary, setShowSummary] = useState(false);
  const isAdmin = s.session?.role === 'Admin';

  useEffect(() => { selectExpo(id); }, [id]);

  const load = () => {
    if (!navigator.onLine) return;
    call<{ entries: Row[] }>('recentEntries', { exhibitionId: id, limit: 30 }).then((r) => { setRecent(r.entries); cache.set('recent:' + id, r.entries); }).catch(() => {});
    call<Summary>('summary', { exhibitionId: id }).then((r) => { setSum(r); cache.set('sum:' + id, r); }).catch(() => {});
  };
  // Refresh when a sync finishes.
  useEffect(load, [id, s.lastSyncAt]);

  if (!expo) {
    return (
      <>
        <Header title="Exhibition" onBack={() => go('', true)} />
        <main class="page"><Empty>This exhibition is not available on this phone yet. <button class="link" onClick={() => go('', true)}>Go to list</button></Empty></main>
      </>
    );
  }

  const local = s.entries.filter((e) => e.exhibitionId === id && e.status !== 'synced');
  const c = counts(s.entries.filter((e) => e.exhibitionId === id));
  const catCount = (key: string) => (sum ? sum.byCategory[key] || 0 : 0) + local.filter((e) => e.category === key && e.status !== 'review').length;

  return (
    <>
      <Header title={expo.name} sub={[expo.city, expo.venue].filter(Boolean).join(' · ')} onBack={() => go('', true)} right={<SyncBadge />} />
      <main class="page">
        {expo.status === 'Closed' && <div class="warn">This exhibition is closed. Cards can still be added.</div>}
        <div class="stats">
          <div><b>{(sum ? sum.today : expo.today) + local.filter((e) => e.status !== 'review').length}</b><span>today</span></div>
          <div><b>{(sum ? sum.total : expo.total) + local.filter((e) => e.status !== 'review').length}</b><span>total</span></div>
          <button class={'stat-btn' + (c.pending || c.failed ? ' wait' : '')} onClick={() => go('queue')}><b>{c.pending + c.failed}</b><span>{c.failed ? `${c.failed} failed` : 'to sync'}</span></button>
          <button class={'stat-btn' + (c.review ? ' gold' : '')} onClick={() => go('review/' + id)}><b>{c.review}</b><span>to review</span></button>
        </div>

        <div class="cat-grid">
          {categories().map((cat) => (
            <button key={cat.key} class={'cat-btn cat-' + cat.key} onClick={() => go(`capture/${id}/${cat.key}`)}>
              <span class="cat-label">{cat.label}</span>
              <span class="cat-who">{cat.who}</span>
              <span class="cat-n">{catCount(cat.key)}</span>
            </button>
          ))}
          <button class="cat-btn rapid" onClick={() => go('rapid/' + id)}>
            <span class="cat-label"><Icon name="bolt" size={20} /> Rapid scan</span>
            <span class="cat-who">Rush hour: snap many cards, review later</span>
          </button>
        </div>

        {sum && (
          <section class="card">
            <button class="row-between plain" onClick={() => setShowSummary(!showSummary)}>
              <h3>Summary</h3><span class="muted small">{showSummary ? 'Hide' : 'Show'}</span>
            </button>
            <div class="summary-line">
              <span class="tag hot">{sum.byPriority.Hot} hot</span>
              <span class="tag warm">{sum.byPriority.Warm} warm</span>
              <span class="tag cold">{sum.byPriority.Cold} cold</span>
              {sum.costPerLead != null && <span class="tag">₹{sum.costPerLead.toLocaleString('en-IN')} / lead</span>}
            </div>
            {showSummary && (
              <div class="summary-body">
                <table class="mini">
                  <tbody>
                    {categories().map((cat) => <tr key={cat.key}><td>{cat.label}</td><td>{sum.byCategory[cat.key] || 0}</td></tr>)}
                  </tbody>
                </table>
                {sum.stallCost != null && (
                  <p class="small">Stall cost ₹{sum.stallCost.toLocaleString('en-IN')} · {sum.leads} leads (buyers + resellers)
                    {sum.costPerLead != null ? ` · ₹${sum.costPerLead.toLocaleString('en-IN')} per lead` : ''}
                    {sum.costPerContact != null ? ` · ₹${sum.costPerContact.toLocaleString('en-IN')} per card` : ''}</p>
                )}
                <p class="small">By person: {Object.entries(sum.byCapturer).map(([k, v]) => `${k} ${v}`).join(', ') || 'none yet'}</p>
                {sum.hotLeads.length > 0 && (
                  <>
                    <h4>Hot leads</h4>
                    <ul class="plain-list">
                      {sum.hotLeads.map((r) => <li key={r.entryId}><b>{r.name || r.company}</b>{r.name && r.company ? ` · ${r.company}` : ''} · {categoryOf(r.category).label}{r.mobile ? <> · <a href={'tel:' + r.mobile}>{r.mobile}</a></> : null}</li>)}
                    </ul>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {isAdmin && (
          <div class="row gap">
            <button class="btn ghost small" onClick={() => go('expo-form/' + id)}>Edit exhibition</button>
            {expo.folderUrl && <a class="btn ghost small" href={expo.folderUrl} target="_blank" rel="noopener">Open Drive folder</a>}
          </div>
        )}

        <h3>Recent cards</h3>
        <div class="entries">
          {local.slice().reverse().map((e) => (
            <button key={e.entryId} class="entry" onClick={() => go(e.status === 'review' ? 'edit/' + e.entryId : 'done/' + e.entryId)}>
              {e.thumb ? <img src={e.thumb} alt="" /> : <span class="thumb-blank" />}
              <div class="entry-main">
                <b>{e.fields.fullName || e.fields.company || (e.read === 'pending' || e.read === 'reading' ? 'Card not read yet' : 'No name')}</b>
                <span class="muted small">{[e.fields.company && e.fields.fullName ? e.fields.company : '', categoryOf(e.category).label, e.capturedBy].filter(Boolean).join(' · ')}</span>
              </div>
              <span class={'state ' + e.status}>{statusLabel(e.status)}</span>
            </button>
          ))}
          {recent.filter((r) => !local.some((l) => l.entryId === r.entryId)).map((r) => (
            <div key={r.entryId} class="entry">
              <span class={'prio ' + priorityClass(r.priority)}>{r.priority ? r.priority[0] : ''}</span>
              <div class="entry-main">
                <b>{r.name || r.company || 'No name'}</b>
                <span class="muted small">{[r.name && r.company ? r.company : '', categoryOf(r.category).label, r.capturedBy, r.savedAt.slice(11)].filter(Boolean).join(' · ')}</span>
              </div>
              {r.mobile && <a class="icon-link" href={'tel:' + r.mobile} aria-label={'Call ' + (r.name || r.company)}><Icon name="phone" size={18} /></a>}
            </div>
          ))}
          {!local.length && !recent.length && <Empty>No cards yet. Tap a category above to scan the first one.</Empty>}
        </div>
        {s.lastSyncAt > 0 && <p class="muted small center">Last synced {timeAgo(s.lastSyncAt)}</p>}
      </main>
    </>
  );
}

export function statusLabel(st: string) {
  return st === 'review' ? 'Review' : st === 'queued' ? 'Waiting' : st === 'syncing' ? 'Sending' : st === 'failed' ? 'Failed' : 'Saved';
}
