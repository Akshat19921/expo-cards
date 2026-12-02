import { useEffect } from 'preact/hooks';
import { apiUrl } from './lib/api';
import { askPersist } from './lib/db';
import { refreshBoot, reloadEntries, selectedExpoId, useStore } from './lib/store';
import { recoverInterrupted, startAutoSync, syncNow } from './lib/sync';
import { go, OfflineNote, PracticeNote, Toast, UpdateBanner, useRoute } from './components';
import { ConnectScreen, LoginScreen } from './screens/Login';
import { HomeScreen } from './screens/Home';
import { ExhibitionScreen } from './screens/Exhibition';
import { CaptureScreen } from './screens/Capture';
import { AfterSaveScreen } from './screens/AfterSave';
import { RapidScreen } from './screens/Rapid';
import { ReviewScreen } from './screens/Review';
import { QueueScreen } from './screens/Queue';
import { AdminScreen, ExpoFormScreen } from './screens/Admin';

let started = false;

export function App() {
  const s = useStore();
  const route = useRoute();

  useEffect(() => {
    if (started) return;
    started = true;
    askPersist();
    recoverInterrupted().then(() => { startAutoSync(); syncNow('open'); });
    reloadEntries();
    if (getSession()) refreshBoot().catch(() => { /* offline: cached data is used */ });
    // Open the last exhibition straight away.
    if (!location.hash || location.hash === '#/' ) {
      const id = selectedExpoId();
      if (id) go('expo/' + id, true);
    }
  }, []);

  useEffect(() => {
    if (s.session) { refreshBoot().catch(() => {}); syncNow('login'); }
  }, [s.session && s.session.token]);

  if (!apiUrl()) return <Shell><ConnectScreen /></Shell>;
  if (!s.session) return <Shell><LoginScreen /></Shell>;

  const [page, a, b] = route;
  let screen;
  switch (page) {
    case 'expo': screen = <ExhibitionScreen id={a} />; break;
    case 'capture': screen = <CaptureScreen key={'n' + a + b} expoId={a} category={b} />; break;
    case 'edit': screen = <CaptureScreen key={'e' + a} entryId={a} />; break;
    case 'done': screen = <AfterSaveScreen id={a} />; break;
    case 'rapid': screen = <RapidScreen expoId={a} />; break;
    case 'review': screen = <ReviewScreen expoId={a} />; break;
    case 'queue': screen = <QueueScreen />; break;
    case 'admin': screen = <AdminScreen />; break;
    case 'expo-form': screen = <ExpoFormScreen id={a} />; break;
    default: screen = <HomeScreen />;
  }
  return <Shell>{screen}</Shell>;
}

function getSession() {
  try { return localStorage.getItem('session'); } catch { return null; }
}

function Shell({ children }: { children: any }) {
  return (
    <div class="app">
      <UpdateBanner />
      <OfflineNote />
      <PracticeNote />
      {children}
      <Toast />
    </div>
  );
}
