import { render } from 'preact';
import { App } from './app';
import { registerServiceWorker } from './lib/pwa';
import './styles.css';

render(<App />, document.getElementById('app')!);
registerServiceWorker();
