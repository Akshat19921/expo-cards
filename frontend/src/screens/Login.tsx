import { useEffect, useState } from 'preact/hooks';
import { call, ApiError } from '../lib/api';
import { signIn, toast, type Session } from '../lib/store';

export function LoginScreen() {
  const [names, setNames] = useState<string[] | null>(null);
  const [name, setName] = useState(localStorage.getItem('lastName') || '');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [firstRun, setFirstRun] = useState<string>('');

  const loadNames = () => {
    setError('');
    call<{ names: string[]; firstRun?: boolean; adminName?: string }>('teamList', {}, 20000)
      .then((r) => { setNames(r.names); setFirstRun(r.firstRun ? (r.adminName || 'Admin') : ''); })
      .catch((e: ApiError) => { setNames([]); setError(e.isNetwork ? 'Connect to the internet to sign in the first time.' : e.message); });
  };
  useEffect(loadNames, []);

  const submit = async (ev: Event) => {
    ev.preventDefault();
    if (!name || pin.length < 4) { setError('Pick your name and enter your PIN.'); return; }
    setBusy(true); setError('');
    try {
      const r = await call<Session>('login', { name, pin }, 20000);
      localStorage.setItem('lastName', r.name);
      signIn({ token: r.token, name: r.name, role: r.role });
      toast('Welcome, ' + r.name);
    } catch (e: any) {
      setError(e.message || 'Could not sign in.');
      setPin('');
    } finally { setBusy(false); }
  };

  if (firstRun) return <FirstRunScreen adminName={firstRun} />;

  return (
    <main class="login">
      <div class="brand-mark" aria-hidden="true" />
      <h1>Expo Cards</h1>
      <p class="muted">Scan visiting cards. They go straight to Google Sheets, Drive and Contacts.</p>
      <form onSubmit={submit} class="card form">
        <label class="lbl">Your name</label>
        {names === null ? <div class="muted">Loading team…</div> : (
          <div class="name-grid">
            {names.map((n) => (
              <button type="button" key={n} class={'chip big' + (n === name ? ' on' : '')} onClick={() => setName(n)}>{n}</button>
            ))}
          </div>
        )}
        {names && !names.length && <button type="button" class="btn ghost" onClick={loadNames}>Try again</button>}
        <label class="lbl" for="pin">PIN</label>
        <input id="pin" class="pin" type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="current-password"
          maxLength={6} value={pin} onInput={(e) => setPin((e.target as HTMLInputElement).value.replace(/\D/g, ''))} placeholder="4 to 6 digits" />
        {error && <div class="err">{error}</div>}
        <button class="btn primary big" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p class="muted small">New staff? Ask the admin to add your name and PIN in the Team sheet.</p>
    </main>
  );
}

/**
 * Shown once, right after the server is set up: the admin chooses a PIN and pastes
 * the Gemini key here. Both are saved in the server's private Script Properties.
 */
function FirstRunScreen({ adminName }: { adminName: string }) {
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (ev: Event) => {
    ev.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) { setError('Choose a PIN of 4 to 6 digits.'); return; }
    if (pin !== pin2) { setError('The two PINs do not match.'); setPin2(''); return; }
    const k = key.replace(/\s+/g, '');
    if (k && !/^[A-Za-z0-9_.-]{20,300}$/.test(k)) { setError('That does not look like a Gemini key. It starts with AQ. or AIza.'); return; }
    setBusy(true); setError('');
    try {
      const r = await call<Session>('claimAdmin', { pin, geminiKey: k }, 30000);
      localStorage.setItem('lastName', r.name);
      signIn({ token: r.token, name: r.name, role: r.role });
      toast(k ? 'All set. Your PIN and card-reading key are saved.' : 'PIN saved. Add the card-reading key in Settings.', 'ok', 6000);
    } catch (e: any) {
      setError(e.message || 'Could not save. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <main class="login">
      <div class="brand-mark" aria-hidden="true" />
      <h1>Welcome, {adminName}</h1>
      <p class="muted">One-time setup. Choose your admin PIN and paste your Gemini key. They are saved privately on your Google server, never in the app.</p>
      <form onSubmit={submit} class="card form">
        <label class="lbl" for="np">Choose your PIN</label>
        <input id="np" class="pin" type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="new-password"
          maxLength={6} value={pin} onInput={(e) => setPin((e.target as HTMLInputElement).value.replace(/\D/g, ''))} placeholder="4 to 6 digits" />
        <label class="lbl" for="np2">Type it again</label>
        <input id="np2" class="pin" type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="new-password"
          maxLength={6} value={pin2} onInput={(e) => setPin2((e.target as HTMLInputElement).value.replace(/\D/g, ''))} placeholder="Same PIN" />
        <label class="lbl" for="gk">Gemini API key (reads the cards)</label>
        <input id="gk" class="input" type="password" autoComplete="off" spellcheck={false}
          value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} placeholder="Starts with AQ. or AIza…" />
        <p class="muted small">Get it at aistudio.google.com → Get API key → copy. You can also add it later in Settings.</p>
        {error && <div class="err">{error}</div>}
        <button class="btn primary big" disabled={busy}>{busy ? 'Saving…' : 'Save and sign in'}</button>
      </form>
    </main>
  );
}

/** Shown only if config.js has no server address (first run on a dev machine, or a setup slip). */
export function ConnectScreen() {
  const [url, setUrl] = useState('');
  return (
    <main class="login">
      <div class="brand-mark" aria-hidden="true" />
      <h1>Connect Expo Cards</h1>
      <p class="muted">Paste the web app address from Apps Script (it ends with <code>/exec</code>). The admin usually puts this in <code>config.js</code> so staff never see this screen.</p>
      <form class="card form" onSubmit={(e) => { e.preventDefault(); if (/^https?:\/\//.test(url.trim())) { localStorage.setItem('apiUrl', url.trim()); location.reload(); } }}>
        <input class="input" type="url" placeholder="https://script.google.com/macros/s/…/exec" value={url} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        <button class="btn primary big">Connect</button>
      </form>
    </main>
  );
}
