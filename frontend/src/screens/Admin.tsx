import { useState } from 'preact/hooks';
import { call } from '../lib/api';
import { categories, findExpo, refreshBoot, signOut, toast, useStore } from '../lib/store';
import { fillTemplate } from '../lib/util';
import { back, go, Header, InstallHint, SyncNowButton } from '../components';

export function AdminScreen() {
  const s = useStore();
  const isAdmin = s.session?.role === 'Admin';
  const [tpl, setTpl] = useState<Record<string, string>>(() => ({ ...(s.boot?.templates || {}) }));
  const [tags, setTags] = useState((s.boot?.settings.tags || []).join(', '));
  const [busy, setBusy] = useState(false);
  const [gkey, setGkey] = useState('');

  const saveAll = async () => {
    setBusy(true);
    try {
      await call('saveTemplates', { templates: tpl, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) });
      await refreshBoot();
      toast('Saved. Everyone gets the new messages on their next sync.');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const retryContacts = async () => {
    setBusy(true);
    try {
      const r = await call<{ created: number; failed: number }>('retryContacts', {}, 300000);
      toast(`Contacts created: ${r.created}. Still failing: ${r.failed}.`, r.failed ? 'err' : 'ok', 6000);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const saveKey = async () => {
    const k = gkey.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9_.-]{20,300}$/.test(k)) { toast('That does not look like a Gemini key. It starts with AQ. or AIza.', 'err'); return; }
    setBusy(true);
    try {
      await call('saveGeminiKey', { key: k });
      setGkey('');
      await refreshBoot();
      toast('Card-reading key saved.');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  const sample = { first_name: 'Rahul', my_name: s.session?.name || '', brand: s.boot?.settings.brand || '', website: s.boot?.settings.website || '', expo: 'Aahar Delhi' };

  return (
    <>
      <Header title="Settings" sub={`${s.session?.name} · ${s.session?.role}`} onBack={() => back('')} />
      <main class="page">
        <InstallHint />
        <section class="card">
          <h3>This phone</h3>
          <div class="row gap wrap">
            <SyncNowButton />
            <button class="btn ghost" onClick={() => go('queue')}>Open sync queue</button>
            <button class="btn ghost" onClick={() => { refreshBoot().then(() => toast('Updated.')).catch((e) => toast(e.message, 'err')); }}>Refresh lists</button>
          </div>
          <button class="btn plain danger" onClick={() => {
            const waiting = s.entries.filter((e) => e.status !== 'synced').length;
            if (waiting && !confirm(`${waiting} card(s) are not synced yet. They stay safely on this phone and sync after the next sign-in. Sign out?`)) return;
            signOut(); go('', true);
          }}>Sign out</button>
        </section>

        {isAdmin && (
          <>
            <section class="card">
              <h3>WhatsApp messages</h3>
              <p class="muted small">Placeholders: {'{first_name} {my_name} {brand} {expo} {website}'}. These are also editable in the Templates sheet.</p>
              {categories().map((c) => (
                <label key={c.key} class="field">
                  <span>{c.label}</span>
                  <textarea rows={4} value={tpl[c.key] || ''} onInput={(e) => { const v = (e.target as HTMLTextAreaElement).value; setTpl((cur) => ({ ...cur, [c.key]: v })); }} />
                  <span class="muted small preview">{fillTemplate(tpl[c.key] || '', sample)}</span>
                </label>
              ))}
              <label class="field">
                <span>Quick tags (comma separated)</span>
                <input class="input" value={tags} onInput={(e) => setTags((e.target as HTMLInputElement).value)} />
              </label>
              <button class="btn primary" disabled={busy} onClick={saveAll}>Save messages and tags</button>
            </section>
            <section class="card">
              <h3>Card reading (Gemini key)</h3>
              <p class="muted small">{s.boot?.geminiSet ? 'A key is saved. Paste a new one only to replace it.' : 'No key yet, so cards are not read automatically. Get one at aistudio.google.com → Get API key.'}</p>
              <div class="row gap">
                <input class="input" type="password" autoComplete="off" spellcheck={false} placeholder="Starts with AQ. or AIza…" value={gkey} onInput={(e) => setGkey((e.target as HTMLInputElement).value)} />
                <button class="btn primary" disabled={busy || !gkey.trim()} onClick={saveKey}>Save</button>
              </div>
            </section>
            <section class="card">
              <h3>Google Contacts</h3>
              <p class="muted small">If a contact could not be created (the sheet's Sync Note says so), this tries again.</p>
              <button class="btn ghost" disabled={busy} onClick={retryContacts}>Retry failed contacts</button>
            </section>
          </>
        )}
        <p class="muted small center">Expo Cards · {s.boot?.settings.brand}</p>
      </main>
    </>
  );
}

export function ExpoFormScreen({ id }: { id?: string }) {
  const s = useStore();
  const existing = id ? findExpo(id) : undefined;
  const [x, setX] = useState({
    name: existing?.name || '', city: existing?.city || '', venue: existing?.venue || '',
    start: existing?.start || '', end: existing?.end || '', stallCost: existing?.stallCost || '', status: existing?.status || 'Active'
  });
  const [busy, setBusy] = useState(false);
  if (s.session?.role !== 'Admin') return <><Header title="Exhibition" onBack={() => back('')} /><main class="page"><p>Only the admin can change exhibitions.</p></main></>;

  const upd = (k: keyof typeof x) => (e: Event) => { const v = (e.target as HTMLInputElement).value; setX((cur) => ({ ...cur, [k]: v })); };
  const submit = async (ev: Event, status?: 'Active' | 'Closed') => {
    ev.preventDefault();
    if (!x.name.trim()) { toast('Name is required.', 'err'); return; }
    if (!s.online) { toast('Connect to the internet to save an exhibition.', 'err'); return; }
    setBusy(true);
    try {
      const r = await call<{ exhibition: { id: string } }>('saveExhibition', { exhibition: { ...x, status: status || x.status, id: existing?.id } });
      await refreshBoot();
      toast(existing ? 'Exhibition updated.' : 'Exhibition created with its Drive folder.');
      go('expo/' + r.exhibition.id, true);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <>
      <Header title={existing ? 'Edit exhibition' : 'New exhibition'} onBack={() => back('')} />
      <main class="page">
        <form class="card form" onSubmit={(e) => submit(e)}>
          <label class="field"><span>Name *</span><input class="input" value={x.name} onInput={upd('name')} placeholder="e.g. Aahar" autoCapitalize="words" /></label>
          <label class="field"><span>City</span><input class="input" value={x.city} onInput={upd('city')} autoCapitalize="words" /></label>
          <label class="field"><span>Venue</span><input class="input" value={x.venue} onInput={upd('venue')} autoCapitalize="words" /></label>
          <div class="two">
            <label class="field"><span>Start date</span><input class="input" type="date" value={x.start} onInput={upd('start')} /></label>
            <label class="field"><span>End date</span><input class="input" type="date" value={x.end} onInput={upd('end')} /></label>
          </div>
          <label class="field"><span>Stall cost ₹ (optional)</span><input class="input" inputMode="numeric" value={x.stallCost} onInput={upd('stallCost')} /></label>
          <button class="btn primary big" disabled={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Create exhibition'}</button>
          {existing && (existing.status === 'Active'
            ? <button type="button" class="btn ghost" disabled={busy} onClick={(e) => submit(e, 'Closed')}>Close exhibition</button>
            : <button type="button" class="btn ghost" disabled={busy} onClick={(e) => submit(e, 'Active')}>Re-open exhibition</button>)}
        </form>
      </main>
    </>
  );
}
