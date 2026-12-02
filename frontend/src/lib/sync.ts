// Sync engine: sends queued cards to the server and reads rapid-scan cards in the background.
//
// Runs on: app open, the browser "online" event, after every capture, and the "Sync now" button.
// (No Background Sync API: iPhone does not support it.)
// Every entry has a UUID made on the phone; the server ignores an entry it has already
// saved, so retries can never create duplicates.
import { call, ApiError } from './api';
import { db, type Entry } from './db';
import { fillEmpty, type Fields } from './util';
import { getState, setState, reloadEntries, signOut, toast } from './store';

let running = false;
let again = false;
const MAX_AUTO_ATTEMPTS = 6;
const KEEP_SYNCED_MS = 7 * 86400000;

export async function syncNow(reason = 'auto'): Promise<void> {
  if (running) { again = true; return; }
  running = true;
  setState({ syncing: true, syncMessage: '' });
  try {
    do {
      again = false;
      await runOnce(reason === 'manual');
    } while (again);
  } finally {
    running = false;
    setState({ syncing: false });
    await reloadEntries();
  }
}

async function runOnce(manual: boolean) {
  if (!getState().session) return;
  if (!navigator.onLine) { setState({ online: false }); return; }
  const all = await db.all();

  // 0) Tidy: old synced entries are removed to free space.
  for (const e of all) {
    if (e.status === 'synced' && e.syncedAt && Date.now() - e.syncedAt > KEEP_SYNCED_MS) await db.del(e.entryId);
  }

  // 1) Read rapid-scan cards waiting for review.
  for (const e of all) {
    if (e.status === 'review' && (e.read === 'pending' || (manual && e.read === 'failed')) && e.images.front) {
      const ok = await readEntry(e.entryId);
      if (ok === 'stop') return;
    }
  }

  // 2) Send confirmed cards, oldest first.
  const fresh = await db.all();
  let saved = 0, failed = 0;
  for (const e of fresh) {
    const due = e.status === 'queued' ||
      (e.status === 'failed' && (manual || (e.retryable !== false && e.attempts < MAX_AUTO_ATTEMPTS)));
    if (!due) continue;
    const r = await sendEntry(e.entryId);
    if (r === 'stop') return;
    if (r === 'ok') saved++;
    if (r === 'failed') failed++;
  }
  setState({ lastSyncAt: Date.now() });
  if (saved && failed) toast(`${saved} card(s) synced, ${failed} need attention`, 'err');
}

type Outcome = 'ok' | 'failed' | 'stop' | 'later';

function handleAuth(e: unknown): boolean {
  if (e instanceof ApiError && e.code === 'auth') {
    toast('Please sign in again. Your cards are safe on this phone.', 'err', 6000);
    signOut();
    return true;
  }
  return false;
}

/** Reads the card photo of a review entry and fills empty fields. */
export async function readEntry(id: string): Promise<Outcome> {
  const e = await db.update(id, (x) => { x.read = 'reading'; });
  if (!e) return 'later';
  await reloadEntries();
  try {
    const images = [e.images.front, e.images.back].filter(Boolean);
    const res = await call<{ fields: Fields }>('readCard', { images });
    const f = res.fields;
    if (e.category !== 'VENDOR') f.interest = '';
    await db.update(id, (x) => { x.fields = fillEmpty(x.fields, f); x.read = 'done'; x.readError = ''; });
    return 'ok';
  } catch (err) {
    if (handleAuth(err)) return 'stop';
    const net = err instanceof ApiError && err.isNetwork;
    await db.update(id, (x) => {
      x.read = net ? 'pending' : 'failed';
      x.readError = net ? '' : (err as Error).message;
    });
    return net ? 'stop' : 'failed';
  }
}

async function sendEntry(id: string): Promise<Outcome> {
  const e = await db.update(id, (x) => { x.status = 'syncing'; x.attempts = (x.attempts || 0) + 1; });
  if (!e) return 'later';
  await reloadEntries();
  try {
    const res = await call<any>('saveEntry', { entry: toPayload(e) }, 120000);
    await db.update(id, (x) => {
      x.status = 'synced';
      x.syncedAt = Date.now();
      x.error = '';
      x.images = {}; // photos are in Google Drive now; free the phone's storage
      if (res.fields) x.fields = fillEmpty(x.fields, res.fields);
      x.read = 'done';
      x.result = { contactId: res.contactId, action: res.action, syncNote: res.syncNote, duplicateOf: res.duplicateOf, mergedInto: res.mergedInto };
    });
    return 'ok';
  } catch (err) {
    if (handleAuth(err)) {
      await db.update(id, (x) => { x.status = 'queued'; x.attempts = Math.max(0, x.attempts - 1); });
      return 'stop';
    }
    const ae = err instanceof ApiError ? err : new ApiError('server_error', String((err as Error).message || err));
    if (ae.isNetwork) {
      await db.update(id, (x) => { x.status = 'queued'; x.error = ae.message; });
      setState({ syncMessage: ae.message });
      return 'stop'; // no point trying the rest right now
    }
    await db.update(id, (x) => {
      x.status = 'failed';
      x.error = ae.message;
      x.retryable = ae.code !== 'bad_request' && ae.code !== 'forbidden';
    });
    return 'failed';
  }
}

function toPayload(e: Entry) {
  return {
    entryId: e.entryId, exhibitionId: e.exhibitionId, exhibitionName: e.exhibitionName, category: e.category,
    fields: e.fields, priority: e.priority, followUp: e.followUp, tags: e.tags, notes: e.notes,
    images: e.images, mode: e.mode, duplicateOf: e.duplicateOf || '',
    autoRead: e.read === 'pending' && !!e.images.front
  };
}

/** Called once at start-up: entries stuck in "syncing" (app was closed mid-send) go back to the queue. */
export async function recoverInterrupted() {
  const all = await db.all();
  for (const e of all) {
    if (e.status === 'syncing') await db.update(e.entryId, (x) => { x.status = 'queued'; });
    if (e.read === 'reading') await db.update(e.entryId, (x) => { x.read = 'pending'; });
  }
  await reloadEntries();
}

export function startAutoSync() {
  window.addEventListener('online', () => { setState({ online: true }); syncNow('online'); });
  window.addEventListener('offline', () => setState({ online: false }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow('visible'); });
  // Gentle safety net while the app is open.
  setInterval(() => {
    const pending = getState().entries.some((e) => e.status === 'queued' || (e.status === 'review' && e.read === 'pending') || (e.status === 'failed' && e.retryable !== false && e.attempts < MAX_AUTO_ATTEMPTS));
    if (pending && navigator.onLine) syncNow('timer');
  }, 30000);
}

export function counts(entries = getState().entries) {
  let pending = 0, review = 0, failed = 0;
  for (const e of entries) {
    if (e.status === 'queued' || e.status === 'syncing') pending++;
    else if (e.status === 'review') review++;
    else if (e.status === 'failed') failed++;
  }
  return { pending, review, failed };
}
