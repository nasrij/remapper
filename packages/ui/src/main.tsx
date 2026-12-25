import { render } from 'preact';
import { App } from './App.tsx';
import { getHost } from './host.ts';
import './style.css';

const root = document.getElementById('app')!;
root.textContent = '';
render(<App host={getHost()} />, root);
