import { useEffect, useRef, useState } from 'preact/hooks';
import { db, type Entry, type Img } from '../lib/db';
import { captureVideoFrame, compressFile } from '../lib/image';
import { categories, findExpo, getState, reloadEntries, toast, useStore } from '../lib/store';
import { syncNow } from '../lib/sync';
import { emptyFields, uuid } from '../lib/util';
import { back, Chip, go, Header, Icon } from '../components';

/** Rush hour: camera stays live; one tap per card. Cards go to the review queue and are read in the background. */
export function RapidScreen({ expoId }: { expoId: string }) {
  const s = useStore();
  const expo = findExpo(expoId);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState(localStorage.getItem('rapidCat') || 'BUYER');
  const [camError, setCamError] = useState('');
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(0);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamError('Live camera is not available here. Use the button below to take photos.');
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((st) => {
        if (stopped) { st.getTracks().forEach((t) => t.stop()); return; }
        stream = st;
        const v = videoRef.current!;
        v.srcObject = st;
        v.play().then(() => setReady(true)).catch(() => setReady(true));
      })
      .catch(() => setCamError('Camera permission was not given. Use the button below to take photos, or allow the camera in your phone settings.'));
    return () => { stopped = true; if (stream) stream.getTracks().forEach((t) => t.stop()); };
  }, []);

  const store = async (img: Img, thumb: string) => {
    const e: Entry = {
      entryId: uuid(), createdAt: Date.now(), updatedAt: Date.now(), exhibitionId: expoId,
      exhibitionName: expo ? expo.name : '', category: cat, fields: emptyFields(), priority: '', followUp: '',
      tags: [], notes: '', images: { front: img }, thumb, status: 'review', read: 'pending', mode: 'new',
      capturedBy: getState().session?.name || '', attempts: 0
    };
    await db.put(e);
    setCount((n) => n + 1);
    await reloadEntries();
    syncNow('rapid');
  };

  const snap = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { img, thumb } = captureVideoFrame(videoRef.current!);
      setFlash((n) => n + 1);
      if (navigator.vibrate) navigator.vibrate(30);
      await store(img, thumb);
    } catch (err: any) {
      toast(err.message || 'Could not take photo.', 'err');
    } finally { setBusy(false); }
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try { const { img, thumb } = await compressFile(file); await store(img, thumb); } catch (err: any) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  const reviewCount = s.entries.filter((e) => e.status === 'review' && e.exhibitionId === expoId).length;
  const readingCount = s.entries.filter((e) => e.status === 'review' && e.exhibitionId === expoId && (e.read === 'pending' || e.read === 'reading')).length;

  return (
    <>
      <Header title="Rapid scan" sub={expo?.name} onBack={() => back('expo/' + expoId)} right={
        <button class="btn small gold" onClick={() => go('review/' + expoId)}>Review {reviewCount}</button>
      } />
      <main class="page rapid">
        <div class="chips scroll" role="group" aria-label="Category for next cards">
          {categories().map((c) => <Chip key={c.key} on={cat === c.key} onClick={() => { setCat(c.key); localStorage.setItem('rapidCat', c.key); }}>{c.label}</Chip>)}
        </div>
        <div class="viewfinder">
          {!camError && <video ref={videoRef} playsInline muted autoPlay />}
          {!camError && <div class="frame" aria-hidden="true" />}
          {flash > 0 && <div key={flash} class="flash" />}
          {camError && <div class="cam-error">{camError}</div>}
        </div>
        <p class="center small muted">
          {count ? `${count} card(s) this session` : 'Hold the card inside the frame and tap the button.'}
          {readingCount ? ` · reading ${readingCount}${s.online ? '' : ' when online'}` : ''}
        </p>
        <div class="shutter-row">
          {!camError
            ? <button class="shutter" disabled={!ready || busy} onClick={snap} aria-label="Take photo of card"><span /></button>
            : <button class="btn primary big" onClick={() => fileRef.current?.click()}><Icon name="camera" /> Take photo</button>}
        </div>
        {!camError && <button class="btn plain" onClick={() => fileRef.current?.click()}>Use phone camera instead</button>}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(ev) => { const t = ev.target as HTMLInputElement; onFile(t.files?.[0]); t.value = ''; }} />
      </main>
    </>
  );
}
