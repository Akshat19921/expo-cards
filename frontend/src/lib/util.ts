// Small pure helpers. Kept free of browser APIs where possible so they can be tested in Node.

export type Fields = {
  fullName: string; firstName: string; lastName: string; designation: string; company: string;
  mobile: string; altPhone: string; email: string; website: string; address: string; city: string;
  state: string; pincode: string; gstin: string; interest: string;
};

export const FIELD_KEYS: (keyof Fields)[] = ['fullName', 'firstName', 'lastName', 'designation', 'company', 'mobile',
  'altPhone', 'email', 'website', 'address', 'city', 'state', 'pincode', 'gstin', 'interest'];

export function emptyFields(): Fields {
  const f = {} as Fields;
  FIELD_KEYS.forEach((k) => { f[k] = ''; });
  return f;
}

/** Fill only the empty fields of `target` from `src`. Typed values always win. */
export function fillEmpty(target: Fields, src: Partial<Fields> | undefined): Fields {
  const out = { ...target };
  if (!src) return out;
  FIELD_KEYS.forEach((k) => {
    if (!String(out[k] || '').trim() && src[k]) out[k] = String(src[k]);
  });
  return out;
}

export function hasDetails(f: Partial<Fields>): boolean {
  return ['fullName', 'company', 'mobile', 'email', 'altPhone'].some((k) => String((f as any)[k] || '').trim());
}

const HONORIFICS = /^(mr|mrs|ms|miss|dr|shri|smt|sri|ca|er|prof|adv)\.?$/i;

export function firstNameOf(f: Partial<Fields>): string {
  if (f.firstName && f.firstName.trim()) return f.firstName.trim();
  const words = String(f.fullName || '').trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && HONORIFICS.test(words[0])) words.shift();
  return words[0] || '';
}

export function fillTemplate(tpl: string, vars: Record<string, string | undefined>): string {
  return String(tpl || '')
    .replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])))
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.!?])/g, '$1')
    .trim();
}

export function digits(p: string): string {
  return String(p || '').replace(/\D/g, '');
}

/** Best-effort +91 normalisation on the phone for tel:/wa.me links (server does the real one). */
export function toE164(p: string, cc = '91'): string {
  const s = String(p || '').trim();
  if (!s) return '';
  const d = digits(s);
  if (s.startsWith('+')) return '+' + d;
  if (d.length === 10) return '+' + cc + d;
  if (d.length === 11 && d[0] === '0') return '+' + cc + d.slice(1);
  if (d.length === 12 && d.startsWith(cc)) return '+' + d;
  return d.length > 10 ? '+' + d : d;
}

export function waLink(phone: string, text: string, cc = '91'): string {
  return 'https://wa.me/' + digits(toE164(phone, cc)) + (text ? '?text=' + encodeURIComponent(text) : '');
}

function vEsc(s: string): string {
  return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
}

export function buildVcf(f: Fields, note: string, cc = '91'): string {
  const first = f.firstName || firstNameOf(f);
  const last = f.lastName || '';
  const lines = ['BEGIN:VCARD', 'VERSION:3.0',
    'N:' + vEsc(last) + ';' + vEsc(first) + ';;;',
    'FN:' + vEsc(f.fullName || [first, last].filter(Boolean).join(' ') || f.company || 'Contact')];
  if (f.company) lines.push('ORG:' + vEsc(f.company));
  if (f.designation) lines.push('TITLE:' + vEsc(f.designation));
  if (f.mobile) lines.push('TEL;TYPE=CELL:' + toE164(f.mobile, cc));
  String(f.altPhone || '').split(/\s*,\s*/).filter(Boolean).forEach((p) => lines.push('TEL;TYPE=WORK:' + toE164(p, cc)));
  if (f.email) lines.push('EMAIL;TYPE=WORK:' + f.email);
  if (f.website) lines.push('URL:' + f.website);
  if (f.address || f.city || f.pincode) {
    lines.push('ADR;TYPE=WORK:;;' + [f.address, f.city, f.state, f.pincode, 'India'].map(vEsc).join(';'));
  }
  if (note) lines.push('NOTE:' + vEsc(note));
  lines.push('END:VCARD');
  return lines.join('\r\n') + '\r\n';
}

export function pad2(n: number) { return (n < 10 ? '0' : '') + n; }

/** Today's date as yyyy-mm-dd in the phone's local time. */
export function todayYmd(d = new Date()): string {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return todayYmd(dt);
}

export function prettyDate(ymd: string): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function uuid(): string {
  const c: any = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function timeAgo(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}
