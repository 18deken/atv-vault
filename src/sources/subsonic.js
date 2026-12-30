// Servidores Navidrome y compatibles con Subsonic. Se guarda un token derivado, no la contraseña.
import { AuthError } from './oauth.js';

// La API de Subsonic exige MD5, que el navegador no ofrece.
export function md5(str) {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const msg = new TextEncoder().encode(str);
  const len = (((msg.length + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(len);
  buf.set(msg);
  buf[msg.length] = 128;
  const dv = new DataView(buf.buffer);
  dv.setUint32(len - 8, msg.length * 8, true);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let o = 0; o < len; o += 64) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const x = (a + f + K[i] + dv.getUint32(o + g * 4, true)) | 0;
      const s = S[r * 4 + (i % 4)];
      [a, d, c, b] = [d, c, b, (b + ((x << s) | (x >>> (32 - s)))) | 0];
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setInt32(i * 4, v, true));
  return [...new Uint8Array(out.buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function makeAuth(url, user, password) {
  const salt = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return {
    url: url
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/rest$/, ''),
    user,
    salt,
    token: md5(password + salt),
  };
}

export function subUrl(s, method, params = {}) {
  const { url, user, salt, token } = s.auth;
  return `${url}/rest/${method}.view?${new URLSearchParams({ u: user, t: token, s: salt, v: '1.16.1', c: 'ATVVault', f: 'json', ...params })}`;
}

async function call(s, method, params) {
  let r;
  try {
    r = await fetch(subUrl(s, method, params));
  } catch {
    throw new Error('No se pudo llegar al servidor. Revisa la dirección, que use https y que permita conexiones desde esta web (CORS).');
  }
  if (!r.ok) throw new Error(`El servidor respondió con un error (${r.status}).`);
  const j = (await r.json().catch(() => ({})))['subsonic-response'];
  if (!j) throw new Error('Esa dirección no es un servidor Navidrome o Subsonic.');
  if (j.status !== 'ok') {
    if ([40, 41, 44].includes(j.error?.code)) throw new AuthError('Usuario o contraseña incorrectos.');
    throw new Error(j.error?.message || 'El servidor rechazó la petición.');
  }
  return j;
}

export const ping = (s) => call(s, 'ping');
export const musicFolders = async (s) =>
  ((await call(s, 'getMusicFolders')).musicFolders?.musicFolder || []).map((f) => ({ id: String(f.id), name: f.name || `Carpeta ${f.id}` }));

export async function walk(s, onCount) {
  const found = new Map();
  for (const f of s.folders) {
    for (let offset = 0; ; offset += 500) {
      const j = await call(s, 'search3', { query: '', songCount: 500, songOffset: offset, albumCount: 0, artistCount: 0, musicFolderId: f.id });
      const songs = j.searchResult3?.song || [];
      for (const x of songs) {
        found.set(x.id, {
          remoteId: x.id,
          path: x.path || `${x.artist}/${x.album}/${x.title}.${x.suffix || 'mp3'}`,
          size: x.size || 0,
          mtime: Date.parse(x.created) || 0,
          meta: {
            title: x.title,
            artist: x.artist || '',
            albumArtist: x.displayAlbumArtist || x.albumArtist || '',
            album: x.album || '',
            genre: x.genre || '',
            year: x.year || 0,
            trackNo: x.track || 0,
            disc: x.discNumber || 1,
            duration: x.duration || 0,
            coverId: x.coverArt || '',
          },
        });
      }
      onCount(found.size);
      if (songs.length < 500) break;
    }
  }
  return [...found.values()];
}

export async function read(s, t) {
  const r = await fetch(subUrl(s, 'stream', { id: t.remoteId, format: 'raw' }));
  if (!r.ok || r.headers.get('Content-Type')?.includes('json')) throw new Error('El servidor no entregó la canción.');
  return r;
}

// Letra guardada en el servidor (extensión de OpenSubsonic).
export async function lyrics(s, t) {
  const list = (await call(s, 'getLyricsBySongId', { id: t.remoteId })).lyricsList?.structuredLyrics || [];
  const l = list.find((x) => x.synced) || list[0];
  if (!l?.line?.length) return null;
  const off = (l.offset || 0) / 1000;
  return {
    synced: !!l.synced,
    lines: l.line.map((x) => (l.synced ? { t: Math.max(0, (x.start || 0) / 1000 - off), text: x.value || '' } : { text: x.value || '' })),
    from: 'server',
  };
}
