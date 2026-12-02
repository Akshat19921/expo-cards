import { useEffect, useState } from 'preact/hooks';
import { refreshBoot, selectExpo, useStore, type Exhibition } from '../lib/store';
import { prettyDate } from '../lib/util';
import { Empty, go, Header, Icon, InstallHint, SyncBadge } from '../components';

export function HomeScreen() {
  const s = useStore();
  const [loading, setLoading] = useState(!s.boot);
  const isAdmin = s.session?.role === 'Admin';

  useEffect(() => {
    if (!s.online) { setLoading(false); return; }
    refreshBoot().catch(() => {}).finally(() => setLoading(false));
  }, []);

  const expos = s.boot ? s.boot.exhibitions : [];
  const active = expos.filter((x) => x.status === 'Active');
  const closed = expos.filter((x) => x.status === 'Closed');

  const open = (x: Exhibition) => { selectExpo(x.id); go('expo/' + x.id); };

  return (
    <>
      <Header title="Expo Cards" sub={'Hi ' + (s.session?.name || '')} right={<>
        <SyncBadge />
        <button class="hdr-btn" onClick={() => go('admin')} aria-label="Settings"><Icon name="gear" /></button>
      </>} />
      <main class="page">
        <InstallHint />
        <div class="row-between">
          <h2>Active exhibitions</h2>
          {isAdmin && <button class="btn small gold" onClick={() => go('expo-form')}><Icon name="plus" size={18} /> New</button>}
        </div>
        {loading && !expos.length ? <div class="skeleton" /> : null}
        {!loading && !active.length && (
          <Empty>
            {isAdmin ? <>No active exhibition yet. Tap <b>New</b> to add one.</> : <>No active exhibition. Ask the admin to add one.</>}
            {!s.online && <><br />You are offline; the list will refresh when you are back online.</>}
          </Empty>
        )}
        <div class="list">
          {active.map((x) => (
            <button key={x.id} class="expo-card" onClick={() => open(x)}>
              <div>
                <div class="expo-name">{x.name}</div>
                <div class="muted small">{[x.city, x.venue].filter(Boolean).join(' · ')}</div>
                <div class="muted small">{x.start ? prettyDate(x.start) : ''}{x.end ? ' – ' + prettyDate(x.end) : ''}</div>
              </div>
              <div class="expo-count">
                <b>{x.today}</b><span>today</span>
                <small>{x.total} total</small>
              </div>
            </button>
          ))}
        </div>
        {isAdmin && closed.length > 0 && (
          <details class="closed">
            <summary>Closed exhibitions ({closed.length})</summary>
            <div class="list">
              {closed.map((x) => (
                <button key={x.id} class="expo-card closed" onClick={() => open(x)}>
                  <div><div class="expo-name">{x.name}</div><div class="muted small">{x.city}</div></div>
                  <div class="expo-count"><b>{x.total}</b><span>cards</span></div>
                </button>
              ))}
            </div>
          </details>
        )}
      </main>
    </>
  );
}
