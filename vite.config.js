import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Lista de archivos que el service worker guarda para abrir la app sin conexión.
const assetList = {
  name: 'asset-list',
  generateBundle(_, bundle) {
    const skip = /cyrillic|greek|vietnamese|\.map$|\.html$/;
    const files = Object.keys(bundle).filter((f) => !skip.test(f));
    const fixed = ['theme.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
    this.emitFile({ type: 'asset', fileName: 'assets.json', source: JSON.stringify([...files, ...fixed].map((f) => `./${f}`)) });
  },
};

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' blob: data: https:",
  'media-src blob: data:',
  "connect-src 'self' https:",
  "frame-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
const csp = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  },
};

// base relativa: la app funciona igual en un dominio propio o en una subcarpeta.
export default defineConfig({ base: './', plugins: [preact(), assetList, csp], build: { target: 'es2022' } });
