// IndexedDB storage for captured cards. Everything a staff member captures lands
// here first, so nothing is lost if the network or the app dies.
import type { Fields } from './util';

export type Img = { data: string; mime: string };

export type EntryStatus = 'review' | 'queued' | 'syncing' | 'failed' | 'synced';
export type ReadStatus = 'none' | 'pending' | 'reading' | 'done' | 'failed';

export type Entry = {
  entryId: string;
  createdAt: number;
  updatedAt: number;
  exhibitionId: string;
  exhibitionName: string;
  category: string;
  fields: Fields;
  priority: '' | 'Hot' | 'Warm' | 'Cold';
  followUp: string;
  tags: string[];
  notes: string;
  images: { front?: Img; back?: Img; extra?: Img };
  thumb?: string;            // small data URL for lists
  status: EntryStatus;       // review = rapid scan, waiting for a person to confirm
  read: ReadStatus;          // card reading by Gemini
  readError?: string;
  mode: 'new' | 'update';
  duplicateOf?: string;
  capturedBy: string;
  attempts: number;
  error?: string;
  retryable?: boolean;
  result?: { contactId?: string; action?: string; syncNote?: string; duplicateOf?: string; mergedInto?: string };
  syncedAt?: number;
};

const DB_NAME = 'expo-cards';
const STORE = 'entries';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'entryId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbp = null; reject(req.error); };
    });
  }
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const r = fn(s);
    let result: T;
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const db = {
  put(e: Entry): Promise<void> {
    e.updatedAt = Date.now();
    return tx<IDBValidKey>('readwrite', (s) => s.put(e)).then(() => undefined);
  },
  get(id: string): Promise<Entry | undefined> {
    return tx<Entry | undefined>('readonly', (s) => s.get(id));
  },
  all(): Promise<Entry[]> {
    return tx<Entry[]>('readonly', (s) => s.getAll()).then((x) => (x || []).sort((a, b) => a.createdAt - b.createdAt));
  },
  del(id: string): Promise<void> {
    return tx<undefined>('readwrite', (s) => s.delete(id)).then(() => undefined);
  },
  /** Update an entry by id with a function; returns the new value. */
  async update(id: string, fn: (e: Entry) => void): Promise<Entry | undefined> {
    const e = await db.get(id);
    if (!e) return undefined;
    fn(e);
    await db.put(e);
    return e;
  }
};

/** Ask the browser to keep our data (helps on iPhone, which can clear site data). */
export async function askPersist(): Promise<boolean> {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch { /* ignore */ }
  return false;
}
