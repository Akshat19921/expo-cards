import { categoryOf, findExpo, useStore } from '../lib/store';
import { syncNow } from '../lib/sync';
import { back, Empty, go, Header, SyncBadge } from '../components';

export function ReviewScreen({ expoId }: { expoId: string }) {
  const s = useStore();
  const expo = findExpo(expoId);
  const items = s.entries.filter((e) => e.status === 'review' && (!expoId || e.exhibitionId === expoId));
  const waiting = items.filter((e) => e.read === 'pending' || e.read === 'reading').length;

  return (
    <>
      <Header title="Review queue" sub={expo?.name} onBack={() => back('expo/' + expoId)} right={<SyncBadge />} />
      <main class="page">
        <p class="muted small">Cards from rapid scan. Tap one, check the details, and save.
          {waiting ? (s.online ? ` ${waiting} still being read…` : ` ${waiting} will be read when you are online.`) : ''}</p>
        {waiting > 0 && s.online && !s.syncing && <button class="btn ghost small" onClick={() => syncNow('manual')}>Read now</button>}
        <div class="entries">
          {items.map((e) => (
            <button key={e.entryId} class="entry" onClick={() => go('edit/' + e.entryId)}>
              {e.thumb ? <img src={e.thumb} alt="" /> : <span class="thumb-blank" />}
              <div class="entry-main">
                <b>{e.fields.fullName || e.fields.company || (e.read === 'failed' ? 'Could not read card' : 'Reading…')}</b>
                <span class="muted small">
                  {[e.fields.fullName ? e.fields.company : '', e.fields.mobile, categoryOf(e.category).label].filter(Boolean).join(' · ')}
                </span>
              </div>
              <span class={'state ' + (e.read === 'failed' ? 'failed' : e.read === 'done' ? 'ready' : 'queued')}>
                {e.read === 'done' ? 'Check' : e.read === 'failed' ? 'Type' : 'Reading'}
              </span>
            </button>
          ))}
          {!items.length && <Empty>Nothing to review. <button class="link" onClick={() => go('rapid/' + expoId)}>Open rapid scan</button></Empty>}
        </div>
      </main>
    </>
  );
}
