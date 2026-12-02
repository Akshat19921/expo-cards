import { useEffect, useState } from 'preact/hooks';
import { call, ApiError } from '../lib/api';
import { signIn, toast, type Session } from '../lib/store';

export function LoginScreen() {
  const [names, setNames] = useState<string[] | null>(null);
  const [name, setName] = useState(localStorage.getItem('lastName') || '');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadNames = () => {
    setError('');
    call<{ names: string[] }>('teamList', {}, 20000)
      .then((r) => setNames(r.names))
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
