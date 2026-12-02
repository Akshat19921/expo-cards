// Talks to the Google Apps Script web app.
//
// CORS GOTCHA: Apps Script cannot answer CORS preflight (OPTIONS) requests.
// So every call is a "simple" POST: Content-Type text/plain, body = JSON string,
// and we follow the 302 redirect Google sends to script.googleusercontent.com.
// Do NOT change the content type to application/json or add custom headers.

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
  get isNetwork() { return this.code === 'network' || this.code === 'timeout' || this.code === 'busy' || this.code === 'gemini_busy'; }
}

declare global { interface Window { EXPO_CONFIG?: { apiUrl?: string } } }

export function apiUrl(): string {
  const fromFile = (window.EXPO_CONFIG && window.EXPO_CONFIG.apiUrl) || '';
  return (fromFile || localStorage.getItem('apiUrl') || '').trim();
}

let token = '';
export function setToken(t: string) { token = t; }

export async function call<T = any>(action: string, payload: Record<string, unknown> = {}, timeoutMs = 60000): Promise<T> {
  const url = apiUrl();
  if (!url) throw new ApiError('no_config', 'The app is not connected to the server yet.');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action, token }),
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined
    });
  } catch (e: any) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') throw new ApiError('timeout', 'The server took too long. Will retry.');
    throw new ApiError('network', 'No internet connection.');
  }
  clearTimeout(timer);
  if (!res.ok) throw new ApiError('network', 'Server error ' + res.status + '. Will retry.');
  let data: any;
  try {
    data = await res.json();
  } catch {
    // Usually means the web app is not deployed with "Who has access: Anyone".
    throw new ApiError('network', 'The server sent an unexpected reply. Check the web app deployment (Who has access: Anyone).');
  }
  if (!data || data.ok !== true) throw new ApiError((data && data.error) || 'server_error', (data && data.message) || 'Server error.');
  return data as T;
}
