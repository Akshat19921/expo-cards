import { useEffect, useState } from 'preact/hooks';
import { db, type Entry } from '../lib/db';
import { categoryOf, findExpo, useStore } from '../lib/store';
import { syncNow } from '../lib/sync';
import { buildVcf, fillTemplate, firstNameOf, toE164, waLink } from '../lib/util';
import { go, Header, Icon, SyncBadge } from '../components';

export function AfterSaveScreen({ id }: { id: string }) {
  const s = useStore();
  const [e, setE] = useState<Entry | null>(null);
  const [missing, setMissing] = useState(false);

  // Re-read whenever sync state changes, so card details read on the server show up here.
  const light = s.entries.find((x) => x.entryId === id);
  useEffect(() => {
    db.get(id).then((x) => { if (x) setE(x); else setMissing(true); });
  }, [id, light && light.updatedAt]);

  if (missing) return <><Header title="Card" onBack={() => go('', true)} /><main class="page"><p>This card is no longer on this phone.</p></main></>;
  if (!e) return <><Header title="Saved" /><main class="page" /></>;

  const expo = findExpo(e.exhibitionId);
  const cat = categoryOf(e.category);
  const st = s.boot?.settings;
  const cc = st?.countryCode || '91';
  const f = e.fields;
  const tpl = s.boot?.templates?.[e.category] || 'Hi {first_name}, this is {my_name} from {brand}. Great meeting you at {expo}. {website}';
  const message = fillTemplate(tpl, {
    first_name: firstNameOf(f), my_name: s.session?.name || st?.myName || '', brand: st?.brand || 'The Gourmet Stories',
    website: st?.website || '', expo: expo ? [expo.name, expo.city].filter(Boolean).join(' ') : e.exhibitionName
  });
  const phone = f.mobile ? toE164(f.mobile, cc) : '';
  const title = f.fullName || f.company || (e.read === 'pending' || e.read === 'reading' ? 'Card saved, not read yet' : 'Card saved');

  const statusText =
    e.status === 'synced' ? (e.result?.action === 'merged' ? 'Added to the existing contact in Google.' : 'Saved to Google Sheet, Drive and Contacts.')
      : e.status === 'failed' ? 'Could not sync: ' + (e.error || 'unknown error')
        : e.status === 'syncing' ? 'Sending to Google…'
          : s.online ? 'Waiting to sync…' : 'Saved on this phone. It will sync when you are online.';

  const downloadVcf = async () => {
    const note = `${cat.label} | Met at ${e.exhibitionName}` + (e.notes ? ' | ' + e.notes : '');
    const vcf = buildVcf(f, note, cc);
    const name = (f.fullName || f.company || 'contact').replace(/[^\w\- ]+/g, '').trim() || 'contact';
    const file = new File([vcf], name + '.vcf', { type: 'text/vcard' });
    const nav: any = navigator;
    if (nav.canShare && nav.canShare({ files: [file] })) {
      try { await nav.share({ files: [file], title: name }); return; } catch { /* user cancelled or not allowed: fall back */ }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name + '.vcf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <>
      <Header title="Saved" sub={e.exhibitionName} onBack={() => go('expo/' + e.exhibitionId, true)} right={<SyncBadge />} />
      <main class="page after">
        <div class="saved-card">
          <div class="saved-tick"><Icon name="check" size={30} /></div>
          <h2>{title}</h2>
          {f.fullName && f.company && <div class="muted">{f.designation ? f.designation + ', ' : ''}{f.company}</div>}
          <div class="small">{cat.label}{e.priority ? ' · ' + e.priority : ''}{e.followUp ? ' · follow up ' + e.followUp : ''}</div>
          <div class={'sync-line ' + e.status}>{statusText}</div>
          {e.result?.duplicateOf && <div class="small muted">Note: this number or email was already in the sheet. Marked as a possible duplicate.</div>}
          {e.result?.syncNote && <div class="small muted">{e.result.syncNote}</div>}
          {e.status === 'failed' && <button class="btn ghost small" onClick={() => syncNow('manual')}>Try again</button>}
        </div>

        <div class="actions">
          <a class={'btn wa big' + (phone ? '' : ' disabled')} href={phone ? waLink(phone, message, cc) : undefined} target="_blank" rel="noopener"
            aria-disabled={!phone} onClick={(ev) => { if (!phone) ev.preventDefault(); }}>
            <Icon name="wa" /> Send WhatsApp
          </a>
          <a class={'btn ghost big' + (phone ? '' : ' disabled')} href={phone ? 'tel:' + phone : undefined} aria-disabled={!phone}>
            <Icon name="phone" /> Call
          </a>
          <button class="btn ghost big" disabled={!f.fullName && !f.company && !f.mobile} onClick={downloadVcf}>
            <Icon name="download" /> Save to my phone
          </button>
        </div>
        {!phone && <p class="muted small center">{e.read === 'pending' ? 'WhatsApp and Call will work once the card is read.' : 'No mobile number on this card.'}</p>}
        {phone && <details class="msg-preview"><summary>Message preview</summary><p>{message}</p></details>}

        <div class="row gap">
          <button class="btn primary big grow" onClick={() => go(`capture/${e.exhibitionId}/${e.category}`, true)}><Icon name="camera" /> Next card</button>
        </div>
        <button class="btn plain" onClick={() => go('expo/' + e.exhibitionId, true)}>Back to exhibition</button>
      </main>
    </>
  );
}
