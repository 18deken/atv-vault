// Genera los SVG del logo y los iconos PNG. Uso: node tools/build-logo.mjs <trazo.txt>
import fs from 'node:fs';
const d = fs.readFileSync(process.argv[2], 'utf8');
const grad = `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="50" y1="215" x2="140" y2="510"><stop offset="0" stop-color="#e552ff"/><stop offset=".45" stop-color="#b736fb"/><stop offset="1" stop-color="#7010ee"/></linearGradient><linearGradient id="h" gradientUnits="userSpaceOnUse" x1="270" y1="205" x2="300" y2="330"><stop offset="0" stop-color="#e552ff"/><stop offset="1" stop-color="#a62bf9"/></linearGradient>`;
const mark = `<path d="M60 256.500L187 467.500" stroke="url(#g)" stroke-width="107" stroke-linecap="round" fill="none"/><ellipse cx="285" cy="265" rx="65" ry="63" fill="url(#h)"/>`;
fs.writeFileSync(
  'src/ui/logo.js',
  `export const WORDMARK = ${JSON.stringify(d)};\nexport const GRADIENTS = ${JSON.stringify(grad)};\nexport const MARK = ${JSON.stringify(mark)};\n`,
);
const logo = (c) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1172 528"><title>ATV Vault</title><defs>${grad}</defs><path fill="${c}" fill-rule="evenodd" d="${d}"/>${mark}</svg>\n`;
fs.writeFileSync('public/logo-dark.svg', logo('#fff'));
fs.writeFileSync('public/logo-light.svg', logo('#000'));
const icon = (s, r) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>${grad}</defs><rect width="512" height="512" rx="${r}"/><g transform="translate(256 256) scale(${s}) translate(-178 -362)">${mark}</g></svg>\n`;
fs.writeFileSync('public/icon.svg', icon(0.92, 112));
fs.writeFileSync('/tmp/icon-full.svg', icon(0.86, 0));
fs.writeFileSync('/tmp/icon-round.svg', icon(0.92, 112));
