import { useEffect, useRef, useState } from 'preact/hooks';
import { call, ApiError } from '../lib/api';
import { db, type Entry, type Img } from '../lib/db';
import { compressFile, dataUrl } from '../lib/image';
import { categories, categoryOf, findExpo, getState, reloadEntries, toast, useStore } from '../lib/store';
import { syncNow } from '../lib/sync';
import { addDays, emptyFields, fillEmpty, hasDetails, prettyDate, todayYmd, uuid, type Fields } from '../lib/util';
import { back, Chip, go, Header, Icon, SyncBadge } from '../components';

type Dup = { entryId: string; name: string; company: string; exhibitionName: string; savedAt: string; capturedBy: string; category: string };
type Side = 'front' | 'back' | 'extra';

function newDraft(expoId: string, category: string): Entry {
  const expo = findExpo(expoId);
  return {
    entryId: uuid(), createdAt: Date.now(), updatedAt: Date.now(),
    exhibitionId: expoId, exhibitionName: expo ? expo.name : '',
    category: category || 'BUYER', fields: emptyFields(), priority: '', followUp: '', tags: [], notes: '',
    images: {}, status: 'queued', read: 'none', mode: 'new', capturedBy: getState().session?.name || '', attempts: 0
  };
}

export function CaptureScreen({ expoId, category, entryId }: { expoId?: string; category?: string; entryId?: string }) {
  const s = useStore();
  const [e, setE] = useState<Entry | null>(entryId ? null : newDraft(expoId || '', category || 'BUYER'));
  const [reading, setReading] = useState<Side | ''>('');
  const [readMsg, setReadMsg] = useState('');
  const [dup, setDup] = useState<Dup | null>(null);
  const [saving, setSaving] = useState(false);
  const inputs = { front: useRef<HTMLInputElement>(null), back: useRef<HTMLInputElement>(null), extra: useRef<HTMLInputElement>(null) };
  const eRef = useRef<Entry | null>(e);
  eRef.current = e;

  // Editing an entry from the review queue or the sync queue.
  useEffect(() => {
    if (!entryId) return;
    db.get(entryId).then((x) => {
      if (!x) { toast('That card is no longer on this phone.', 'err'); go('', true); return; }
      if (x.status === 'synced' || x.status === 'syncing') { go('done/' + x.entryId, true); return; }
      setE(x);
      if (x.read === 'failed' && x.readError) setReadMsg(x.readError);
    });
  }, [entryId]);

  // Duplicate check (debounced) when mobile or email change.
  const mobile = e?.fields.mobile || '';
  const email = e?.fields.email || '';
  useEffect(() => {
    if (!e || (!mobile && !email) || !navigator.onLine) { setDup(null); return; }
    if (mobile.replace(/\D/g, '').length < 10 && !/@.+\./.test(email)) { setDup(null); return; }
    const t = setTimeout(() => {
      call<{ match: Dup | null }>('checkDuplicate', { mobile, email, altPhone: e.fields.altPhone, excludeEntryId: e.entryId }, 15000)
        .then((r) => setDup(r.match)).catch(() => {});
    }, 700);
    return () => clearTimeout(t);
  }, [mobile, email]);

  if (!e) return <><Header title="Loading…" onBack={() => back('')} /><main class="page" /></>;

  const expoId2 = e.exhibitionId;
  const cat = categoryOf(e.category);
  const tags = s.boot?.settings.tags || [];
  const set = (patch: Partial<Entry>) => setE((cur) => (cur ? { ...cur, ...patch } : cur));
  const setField = (k: keyof Fields, v: string) => setE((cur) => (cur ? { ...cur, fields: { ...cur.fields, [k]: v } } : cur));

  async function readCard(images: Img[], side: Side) {
    if (!navigator.onLine) {
      set({ read: 'pending' });
      setReadMsg('You are offline. The card will be read automatically when you are back online.');
      return;
    }
    setReading(side); setReadMsg('');
    try {
      const r = await call<{ fields: Fields }>('readCard', { images }, 45000);
      const f = r.fields;
      setE((cur) => {
        if (!cur) return cur;
        const incoming = { ...f, interest: cur.category === 'VENDOR' ? f.interest : '' };
        return { ...cur, fields: fillEmpty(cur.fields, incoming), read: 'done' };
      });
      if (getState().boot?.practice === 'sample') toast('Practice mode: sample details filled in (not from your photo).', 'info', 4000);
      else toast(side === 'back' ? 'Back read. Empty fields filled.' : 'Card read. Please check the details.', 'ok', 2500);
    } catch (err) {
      const ae = err as ApiError;
      if (ae.isNetwork) {
        set({ read: 'pending' });
        setReadMsg('No connection right now. The card will be read when you sync.');
      } else {
        set({ read: 'failed' });
        setReadMsg((ae.message || 'Could not read card.') + ' Your photo is kept.');
      }
    } finally { setReading(''); }
  }

  async function onPhoto(side: Side, file: File | undefined) {
    if (!file) return;
    try {
      const { img, thumb } = await compressFile(file);
      const cur = eRef.current!;
      const images = { ...cur.images, [side]: img };
      set({ images, ...(side === 'front' ? { thumb } : {}) });
      if (side === 'front') await readCard([img, ...(images.back ? [images.back] : [])], 'front');
      if (side === 'back') await readCard(images.front ? [images.front, img] : [img], 'back');
    } catch (err: any) {
      toast(err.message || 'Could not use that photo.', 'err');
    }
  }

  function removePhoto(side: Side) {
    const images = { ...e!.images };
    delete images[side];
    set({ images, ...(side === 'front' ? { thumb: '' } : {}) });
  }

  async function save(next: boolean) {
    const cur = eRef.current!;
    if (!hasDetails(cur.fields) && !cur.images.front) {
      toast('Add a card photo or type at least a name, company or number.', 'err');
      return;
    }
    setSaving(true);
    try {
      const needsRead = !!cur.images.front && cur.read !== 'done' && cur.read !== 'failed';
      const entry: Entry = {
        ...cur,
        status: 'queued',
        read: needsRead ? 'pending' : cur.read,
        capturedBy: cur.capturedBy || s.session?.name || '',
        attempts: 0, error: ''
      };
      await db.put(entry);
      await reloadEntries();
      syncNow('capture');
      if (next) {
        toast('Saved. Ready for the next card.');
        setE(newDraft(expoId2, cur.category));
        setDup(null); setReadMsg('');
        window.scrollTo(0, 0);
        if (entryId) go(`capture/${expoId2}/${cur.category}`, true);
      } else {
        go('done/' + entry.entryId, true);
      }
    } catch (err: any) {
      toast('Could not save on this phone: ' + (err.message || err), 'err', 6000);
    } finally { setSaving(false); }
  }

  const photoTile = (side: Side, label: string, hint: string) => {
    const img = e.images[side];
    return (
      <div class={'photo-tile' + (img ? ' has' : '')}>
        <button type="button" class="photo-btn" onClick={() => inputs[side].current?.click()} aria-label={label}>
          {img ? <img src={dataUrl(img)} alt={label} /> : <Icon name="camera" size={28} />}
          <span class="photo-label">{img ? 'Retake' : label}</span>
          {!img && <span class="photo-hint">{hint}</span>}
          {reading === side && <span class="reading"><span class="spinner" />Reading…</span>}
        </button>
        {img && side !== 'front' && <button type="button" class="photo-x" aria-label={'Remove ' + label} onClick={() => removePhoto(side)}><Icon name="x" size={16} /></button>}
        <input ref={inputs[side]} type="file" accept="image/*" capture="environment" hidden
          onChange={(ev) => { const t = ev.target as HTMLInputElement; onPhoto(side, t.files?.[0]); t.value = ''; }} />
      </div>
    );
  };

  const F = (k: keyof Fields, label: string, opts: { type?: string; mode?: string; ac?: string; cap?: string; area?: boolean } = {}) => (
    <label class="field">
      <span>{label}</span>
      {opts.area
        ? <textarea rows={2} value={e.fields[k]} autoComplete="off" onInput={(ev) => setField(k, (ev.target as HTMLTextAreaElement).value)} />
        : <input type={opts.type || 'text'} inputMode={opts.mode as any} autoComplete={opts.ac || 'off'} autoCapitalize={(opts.cap || 'sentences') as any}
          value={e.fields[k]} onInput={(ev) => setField(k, (ev.target as HTMLInputElement).value)} />}
    </label>
  );

  const today = todayYmd();
  const quick: [string, number][] = [['Tomorrow', 1], ['3 days', 3], ['1 week', 7], ['2 weeks', 14]];

  return (
    <>
      <Header title={entryId && e.status === 'review' ? 'Review card' : 'New card'} sub={e.exhibitionName} onBack={() => back('expo/' + expoId2)} right={<SyncBadge />} />
      <main class="page capture">
        <div class="chips scroll" role="group" aria-label="Category">
          {categories().map((c) => <Chip key={c.key} on={e.category === c.key} onClick={() => set({ category: c.key })}>{c.label}</Chip>)}
        </div>
        <p class="muted small">{cat.who}</p>

        <div class="photos">
          {photoTile('front', 'Scan front', 'Reads the card')}
          {photoTile('back', 'Scan back', 'Optional')}
          {photoTile('extra', 'Extra photo', 'Product or stall')}
        </div>
        {readMsg && <div class={'note ' + (e.read === 'failed' ? 'err' : 'info')}>{readMsg}</div>}
        {e.read === 'pending' && !readMsg && <div class="note info">Card will be read automatically when online.</div>}
        {!e.images.front && <p class="muted small">No card? Just type the details below.</p>}

        {dup && (
          <div class="dup">
            <b>Already saved:</b> {dup.name || dup.company}{dup.name && dup.company ? ` (${dup.company})` : ''}
            <div class="small">{categoryOf(dup.category).label} · {dup.exhibitionName} · {dup.savedAt} · by {dup.capturedBy}</div>
            <div class="row gap">
              <Chip on={e.mode === 'update' && e.duplicateOf === dup.entryId} onClick={() => set({ mode: 'update', duplicateOf: dup.entryId })}>Update existing</Chip>
              <Chip on={e.mode === 'new'} onClick={() => set({ mode: 'new', duplicateOf: '' })}>Save as new</Chip>
            </div>
            {e.mode === 'update' && <div class="small muted">This expo will be added to the existing contact and your notes appended. No new contact is made.</div>}
          </div>
        )}

        <div class="form-grid">
          {F('fullName', 'Full name', { ac: 'off', cap: 'words' })}
          {F('designation', 'Designation', { cap: 'words' })}
          {F('company', 'Company', { cap: 'words' })}
          {F('mobile', 'Mobile', { type: 'tel', mode: 'tel' })}
          {F('altPhone', 'Alt phone', { type: 'tel', mode: 'tel' })}
          {F('email', 'Email', { type: 'email', mode: 'email', cap: 'none' })}
          {F('website', 'Website', { mode: 'url', cap: 'none' })}
          {F('address', 'Address', { area: true })}
          {F('city', 'City', { cap: 'words' })}
          {F('state', 'State', { cap: 'words' })}
          {F('pincode', 'Pincode', { mode: 'numeric' })}
          {F('gstin', 'GSTIN', { cap: 'characters' })}
          {F('interest', cat.extra)}
        </div>

        <div class="group">
          <div class="lbl">Priority</div>
          <div class="chips">
            {(['Hot', 'Warm', 'Cold'] as const).map((p) => (
              <Chip key={p} tone={p.toLowerCase()} on={e.priority === p} onClick={() => set({ priority: e.priority === p ? '' : p })}>{p}</Chip>
            ))}
          </div>
        </div>

        <div class="group">
          <div class="lbl">Follow up {e.followUp && <span class="muted">· {prettyDate(e.followUp)}</span>}</div>
          <div class="chips">
            {quick.map(([l, n]) => {
              const d = addDays(today, n);
              return <Chip key={l} on={e.followUp === d} onClick={() => set({ followUp: e.followUp === d ? '' : d })}>{l}</Chip>;
            })}
          </div>
          <input class="input" type="date" value={e.followUp} min={today} onInput={(ev) => set({ followUp: (ev.target as HTMLInputElement).value })} aria-label="Follow-up date" />
        </div>

        {tags.length > 0 && (
          <div class="group">
            <div class="lbl">Tags</div>
            <div class="chips">
              {tags.map((t) => (
                <Chip key={t} on={e.tags.includes(t)} onClick={() => set({ tags: e.tags.includes(t) ? e.tags.filter((x) => x !== t) : [...e.tags, t] })}>{t}</Chip>
              ))}
            </div>
          </div>
        )}

        <label class="field">
          <span>Notes <span class="muted small">(tap the mic on your keyboard to speak)</span></span>
          <textarea rows={3} value={e.notes} onInput={(ev) => set({ notes: (ev.target as HTMLTextAreaElement).value })} />
        </label>
        <div class="spacer" />
      </main>
      <div class="bottom-bar">
        <button class="btn ghost big" disabled={saving || !!reading} onClick={() => save(true)}>Save + Next</button>
        <button class="btn primary big" disabled={saving || !!reading} onClick={() => save(false)}><Icon name="check" /> Save</button>
      </div>
    </>
  );
}
