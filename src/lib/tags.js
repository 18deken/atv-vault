import { parseFromTokenizer } from 'music-metadata';
import { blobFile, FileTokenizer, findId3 } from './head.js';
import { put } from './db.js';
import { guess, mimeOf } from './names.js';
import { parseLrc } from './lrc.js';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const seen = new Set();

// Guarda la portada una sola vez aunque la compartan todas las canciones del álbum.
export async function saveArt(blob) {
  const id = hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())).slice(0, 24);
  if (seen.has(id)) return id;
  let out = blob;
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 720 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    out = (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86))) || blob;
  } catch {
    return '';
  }
  await put('art', { id, blob: out });
  seen.add(id);
  return id;
}

export async function saveLyrics(id, text) {
  const lyrics = parseLrc(text);
  if (lyrics) await put('lyrics', { id, ...lyrics });
}

// Versión del lector. Al subirla, las canciones que quedaron sin etiquetas se vuelven a leer solas.
export const READER = 2;

// Prueba de lo más barato a lo más completo hasta encontrar título y artista.
async function parse(file, path, local) {
  const info = { path, mimeType: mimeOf(path) };
  const tries = [
    ...(local ? [] : [() => [info, 0, true]]), // solo el principio
    () => [info, 0, false], // también el final: ID3v1, APE, WAV
    () => [{}, 0, false], // extensión equivocada: decide el contenido
    async () => {
      const at = await findId3(file); // basura delante de las etiquetas
      return at ? [{ mimeType: 'audio/mpeg' }, at, false] : null;
    },
  ];
  let best = null;
  const score = (m) => (m ? !!m.common.title * 2 + !!m.common.artist * 2 + !!m.common.album : 0);
  for (const next of tries) {
    try {
      const args = await next();
      if (!args) continue;
      const [fileInfo, base, skipPostHeaders] = args;
      const m = await parseFromTokenizer(new FileTokenizer(file, fileInfo, base), { duration: false, skipPostHeaders });
      if (!best || score(m) > score(best)) best = m;
    } catch {
      if (file.failure) throw file.failure;
    }
    if (score(best) >= 4) break;
  }
  return best;
}

// src: Blob completo o archivo remoto de remoteFile. Lanza un error solo si no se pudo leer.
export async function readTags(src, { id, path }) {
  const g = guess(path);
  const local = src instanceof Blob;
  const m = await parse(local ? blobFile(src) : src, path, local);
  const c = m?.common || {};
  const f = m?.format || {};
  const pic = c.picture?.find((p) => /front/i.test(p.type || '')) || c.picture?.[0];
  const artId = pic ? await saveArt(new Blob([pic.data], { type: pic.format })) : '';
  const ly = c.lyrics?.[0];
  if (ly?.syncText?.length) {
    await put('lyrics', { id, synced: true, lines: ly.syncText.map((l) => ({ t: (l.timestamp || 0) / 1000, text: l.text.trim() })) });
  } else if (ly?.text) await saveLyrics(id, ly.text);
  return {
    title: c.title?.trim() || g.title,
    artist: c.artist?.trim() || c.albumArtist?.trim() || g.artist,
    albumArtist: c.albumArtist?.trim() || '',
    album: c.album?.trim() || g.album,
    genre: c.genres?.[0] || '',
    year: c.year || 0,
    trackNo: c.trackNumber || g.trackNo,
    disc: c.discNumber || 1,
    duration: Number.isFinite(f.duration) ? f.duration : 0,
    artId,
    tv: READER,
  };
}

// Lo que se puede saber de un archivo que no se pudo leer.
export const fromName = (path) => ({ ...guess(path), albumArtist: '', genre: '', year: 0, disc: 1, duration: 0, artId: '', unread: true });

// Canción que probablemente tiene etiquetas que un lector anterior no vio.
export function suspicious(t) {
  if (t.unread) return true;
  if (t.tv === READER) return false;
  const o = { ...t, ...t.orig };
  return !o.artist || (o.title === guess(t.path).title && !o.year);
}
