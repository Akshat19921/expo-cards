// Tiny global store (no library). Components subscribe with useStore().
import { useEffect, useState } from 'preact/hooks';
import { call, setToken } from './api';
import { db, type Entry } from './db';

export type Session = { token: string; name: string; role: 'Admin' | 'Staff' };
export type Category = { key: string; label: string; who: string; extra: string };
export type Exhibition = {
  id: string; name: string; city: string; venue: string; start: string; end: string; stallCost: string;
  status: 'Active' | 'Closed'; folderUrl: string; today: number; total: number;
};
export type Boot = {
  user: { name: string; role: string };
  settings: { brand: string; website: string; myName: string; countryCode: string; tags: string[] };
  categories: Category[];
  templates: Record<string, string>;
  exhibitions: Exhibition[];
  practice?: 'sample' | 'gemini';
  geminiSet?: boolean;
};

/** Entry without the heavy image data, for lists. */
export type LightEntry = Omit<Entry, 'images'> & { img: { front: boolean; back: boolean; extra: boolean } };

type State = {
  session: Session | null;
  boot: Boot | null;
  online: boolean;
  entries: LightEntry[];
  syncing: boolean;
  lastSyncAt: number;
  syncMessage: string;
  toast: { text: string; kind: 'ok' | 'err' | 'info'; id: number } | null;
  updateReady: boolean;
};

function load<T>(key: string): T | null {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
function save(key: string, v: unknown) {
  try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked */ }
}

export const CATEGORY_FALLBACK: Category[] = [
  { key: 'BUYER', label: 'Buyers', who: 'Visited our stall', extra: 'Interested in' },
  { key: 'VENDOR', label: 'Vendors', who: 'Stalls I visited', extra: 'What they supply' },
  { key: 'RESELLER', label: 'Resellers', who: 'Want to stock or distribute TGS', extra: 'Region / outlet type' },
  { key: 'NETWORK', label: 'Network', who: 'Useful people, no immediate deal', extra: 'Why useful' },
  { key: 'TALENT', label: 'Talent', who: 'Possible hires', extra: 'Role fit' }
];

const initialSession = load<Session>('session');
if (initialSession) setToken(initialSession.token);

let state: State = {
  session: initialSession,
  boot: load<Boot>('boot'),
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  entries: [],
  syncing: false,
  lastSyncAt: Number(load<number>('lastSyncAt') || 0),
  syncMessage: '',
  toast: null,
  updateReady: false
};

const listeners = new Set<() => void>();

export function getState(): State { return state; }

export function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  if ('session' in patch) save('session', state.session);
  if ('boot' in patch) save('boot', state.boot);
  if ('lastSyncAt' in patch) save('lastSyncAt', state.lastSyncAt);
  listeners.forEach((l) => l());
}

export function useStore(): State {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

let toastTimer: any;
export function toast(text: string, kind: 'ok' | 'err' | 'info' = 'ok', ms = 3500) {
  clearTimeout(toastTimer);
  setState({ toast: { text, kind, id: Date.now() } });
  toastTimer = setTimeout(() => setState({ toast: null }), ms);
}

export function categories(): Category[] {
  return (state.boot && state.boot.categories && state.boot.categories.length) ? state.boot.categories : CATEGORY_FALLBACK;
}
export function categoryOf(key: string): Category {
  return categories().find((c) => c.key === key) || categories()[0];
}

export function signIn(s: Session) {
  setToken(s.token);
  setState({ session: s });
}

export function signOut() {
  setToken('');
  setState({ session: null, boot: null });
  save('expoId', null);
}

export async function refreshBoot(): Promise<Boot | null> {
  if (!state.session) return null;
  const b = await call<Boot & { ok: boolean }>('bootstrap');
  setState({ boot: b });
  return b;
}

export function selectedExpoId(): string { return localStorage.getItem('expoId') || ''; }
export function selectExpo(id: string) { try { localStorage.setItem('expoId', id); } catch { /* ignore */ } }

export function findExpo(id: string): Exhibition | undefined {
  return state.boot ? state.boot.exhibitions.find((x) => x.id === id) : undefined;
}

export function lighten(e: Entry): LightEntry {
  const { images, ...rest } = e;
  return { ...rest, img: { front: !!(images && images.front), back: !!(images && images.back), extra: !!(images && images.extra) } };
}

export async function reloadEntries() {
  const all = await db.all();
  setState({ entries: all.map(lighten) });
}

/** Per-device cache for things like recent entries, so screens work offline. */
export const cache = {
  get<T>(key: string): T | null { return load<T>('c:' + key); },
  set(key: string, v: unknown) { save('c:' + key, v); }
};
