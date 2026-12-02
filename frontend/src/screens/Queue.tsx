import { db } from '../lib/db';
import { categoryOf, reloadEntries, toast, useStore } from '../lib/store';
import { counts, syncNow } from '../lib/sync';
import { timeAgo } from '../lib/util';
import { back, Empty, go, Header, Icon, SyncNowButton } from '../components';
import { statusLabel } from './Exhibition';

/** Every card on this phone that is not yet in Google, plus recently synced ones. Nothing is ever silently lost. */
export function QueueScreen() {
  const s = useStore();
  const c = counts(s.entries);
  const open = s.entries.filter((e) => e.status !== 'synced').slice().reverse();
  const done = s.entries.filter((e) => e.status === 'synced').sort((a, b) => (b.syncedAt || 0) - (a.syncedAt || 0)).slice(0, 20);

  const retry = async (id: string) => {
    await db.update(id, (x) => { if (x.status === 'failed') { x.status = 'queued'; x.attempts = 0; } if (x.read === 'failed' && x.status === 'review') x.read = 'pending'; });
    await reloadEntries();
    syncNow('manual');
  };
  const remove = async (id: string, label: string) => {
    if (!confirm(`Delete "${label}" from this phone? It has NOT been saved to Google yet. This cannot be undone.`)) return;
    await db.del(id);
    await reloadEntries();
    toast('Deleted from this phone.', 'info');
  };

  return (
    <>
      <Header title="Sync queue" sub={`${c.pending} waiting · ${c.review} to review · ${c.failed} failed`} onBack={() => back('')} />
      <main class="page">
        <div class="row-between">
          <span class="muted small">{s.online ? (s.lastSyncAt ? 'Last sync ' + timeAgo(s.lastSyncAt) : 'Not synced yet') : 'Offline'}</span>
          <SyncNowButton />
        </div>
        {s.syncMessage && !s.syncing && <div class="note info">{s.syncMessage}</div>}
        <div class="entries">
          {open.map((e) => {
            const label = e.fields.fullName || e.fields.company || 'Unread card';
            return (
              <div key={e.entryId} class="entry col">
                <div class="row">
                  {e.thumb ? <img src={e.thumb} alt="" /> : <span class="thumb-blank" />}
                  <div class="entry-main">
                    <b>{label}</b>
                    <span class="muted small">{[categoryOf(e.category).label, e.exhibitionName, timeAgo(e.createdAt)].join(' · ')}</span>
                  </div>
                  <span class={'state ' + e.status}>{statusLabel(e.status)}</span>
                </div>
                {e.error && <div class="small err-text">{e.error}</div>}
                {e.status === 'review' && e.readError && <div class="small err-text">{e.readError}</div>}
                <div class="row gap">
                  {e.status !== 'syncing' && <button class="btn small ghost" onClick={() => go('edit/' + e.entryId)}>{e.status === 'review' ? 'Review' : 'Edit'}</button>}
                  {(e.status === 'failed' || e.status === 'queued' || (e.status === 'review' && e.read === 'failed')) &&
                    <button class="btn small ghost" disabled={!s.online} onClick={() => retry(e.entryId)}><Icon name="sync" size={16} /> Retry</button>}
                  {(e.status === 'failed' || e.status === 'review') &&
                    <button class="btn small plain danger" onClick={() => remove(e.entryId, label)}><Icon name="trash" size={16} /> Delete</button>}
                </div>
              </div>
            );
          })}
          {!open.length && <Empty>All cards are synced to Google. 🎉</Empty>}
        </div>
        {done.length > 0 && (
          <>
            <h3>Recently synced</h3>
            <div class="entries">
              {done.map((e) => (
                <button key={e.entryId} class="entry" onClick={() => go('done/' + e.entryId)}>
                  {e.thumb ? <img src={e.thumb} alt="" /> : <span class="thumb-blank" />}
                  <div class="entry-main">
                    <b>{e.fields.fullName || e.fields.company || 'Card'}</b>
                    <span class="muted small">{categoryOf(e.category).label} · {e.syncedAt ? timeAgo(e.syncedAt) : ''}{e.result?.syncNote ? ' · ' + e.result.syncNote : ''}</span>
                  </div>
                  <span class="state synced">Saved</span>
                </button>
              ))}
            </div>
          </>
        )}
      </main>
    </>
  );
}
