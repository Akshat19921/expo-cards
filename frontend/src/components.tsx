import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useStore } from './lib/store';
import { counts, syncNow } from './lib/sync';
import { applyUpdate } from './lib/pwa';

// ------------------------------------------------------------------ routing

export function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => { setHash(location.hash); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
}

let navDepth = 0;

export function go(path: string, replace = false) {
  const h = '#/' + path.replace(/^\//, '');
  if (replace) location.replace(h);
  else { navDepth++; location.hash = h; }
}

/** Back inside the app; if we came straight in (e.g. app just opened), go to `fallback` instead of leaving the app. */
export function back(fallback = '') {
  if (navDepth > 0) { navDepth--; history.back(); }
  else go(fallback, true);
}

// ------------------------------------------------------------------- icons

const PATHS: Record<string, string> = {
  back: 'M15 18l-6-6 6-6',
  camera: 'M3 8a2 2 0 012-2h2l2-2h6l2 2h2a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8zm9 9a4 4 0 100-8 4 4 0 000 8z',
  sync: 'M20 11a8 8 0 00-14.9-3M4 4v4h4M4 13a8 8 0 0014.9 3M20 20v-4h-4',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 13l4 4L19 7',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2',
  wa: 'M3 21l1.6-4.8A9 9 0 1112 21a9 9 0 01-4.4-1.1L3 21z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 3h-4l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h4l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  download: 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14',
  x: 'M6 6l12 12M18 6L6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'
};

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

// ------------------------------------------------------------------ layout

export function Header({ title, sub, onBack, right }: { title: ComponentChildren; sub?: ComponentChildren; onBack?: () => void; right?: ComponentChildren }) {
  return (
    <header class="hdr">
      {onBack ? <button class="hdr-btn" onClick={onBack} aria-label="Back"><Icon name="back" /></button> : <span class="hdr-logo" aria-hidden="true" />}
      <div class="hdr-title">
        <div class="hdr-main">{title}</div>
        {sub ? <div class="hdr-sub">{sub}</div> : null}
      </div>
      <div class="hdr-right">{right}</div>
    </header>
  );
}

export function SyncBadge() {
  const s = useStore();
  const c = counts(s.entries);
  const waiting = c.pending + c.failed;
  const label = !s.online ? 'Offline' : s.syncing ? 'Syncing' : waiting ? `${waiting} to sync` : 'Synced';
  const cls = !s.online ? 'off' : c.failed ? 'bad' : waiting || s.syncing ? 'wait' : 'ok';
  return (
    <button class={'sync-badge ' + cls} onClick={() => go('queue')} aria-label={'Queue: ' + label}>
      <span class={'dot' + (s.syncing ? ' spin' : '')} />{label}
      {c.review ? <span class="pill">{c.review} review</span> : null}
    </button>
  );
}

export function Chip({ on, onClick, children, tone }: { on?: boolean; onClick: () => void; children: ComponentChildren; tone?: string }) {
  return <button type="button" class={'chip' + (on ? ' on' : '') + (tone ? ' ' + tone : '')} aria-pressed={!!on} onClick={onClick}>{children}</button>;
}

export function Toast() {
  const s = useStore();
  if (!s.toast) return null;
  return <div key={s.toast.id} class={'toast ' + s.toast.kind} role="status">{s.toast.text}</div>;
}

export function UpdateBanner() {
  const s = useStore();
  if (!s.updateReady) return null;
  return <button class="update-banner" onClick={applyUpdate}>New version ready. Tap to refresh.</button>;
}

export function PracticeNote() {
  const s = useStore();
  const p = s.boot && s.boot.practice;
  if (!p) return null;
  return (
    <div class="practice-note">
      {p === 'sample'
        ? <><b>Practice mode.</b> Not connected to Google. Card details are made-up samples, not read from your photo.</>
        : <><b>Practice mode.</b> Cards are read for real, but nothing is saved to Google.</>}
    </div>
  );
}

export function OfflineNote() {
  const s = useStore();
  if (s.online) return null;
  return <div class="offline-note">You are offline. Cards are saved on this phone and will sync later.</div>;
}

export function SyncNowButton() {
  const s = useStore();
  return (
    <button class="btn ghost" disabled={s.syncing || !s.online} onClick={() => syncNow('manual')}>
      <Icon name="sync" /> {s.syncing ? 'Syncing…' : 'Sync now'}
    </button>
  );
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <div class="empty">{children}</div>;
}

export function priorityClass(p: string) {
  return p === 'Hot' ? 'hot' : p === 'Warm' ? 'warm' : p === 'Cold' ? 'cold' : '';
}

// --------------------------------------------------------- install helper

let deferredPrompt: any = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; });
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}
export function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function InstallHint() {
  const [hidden, setHidden] = useState(() => localStorage.getItem('hideInstall') === '1');
  const [, force] = useState(0);
  if (hidden || isStandalone()) return null;
  const close = () => { localStorage.setItem('hideInstall', '1'); setHidden(true); };
  if (isIOS()) {
    return (
      <div class="install">
        <b>Install Expo Cards:</b> tap the Share button <span class="ios-share">⬆︎</span> in Safari, then <b>Add to Home Screen</b>.
        <button class="link" onClick={close}>Hide</button>
      </div>
    );
  }
  return (
    <div class="install">
      {deferredPrompt
        ? <button class="btn small gold" onClick={async () => { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; force((n) => n + 1); }}>Install Expo Cards</button>
        : <span><b>Install:</b> Chrome menu ⋮ then <b>Add to Home screen</b>.</span>}
      <button class="link" onClick={close}>Hide</button>
    </div>
  );
}
