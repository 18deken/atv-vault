import { parseBlob, parseBuffer } from 'music-metadata';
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

// src: Blob completo o los primeros bytes (Uint8Array) de un archivo remoto.
export async function readTags(src, { id, path, size }) {
  const g = guess(path);
  let c = {};
  let f = {};
  try {
    const opts = { duration: false, skipPostHeaders: true };
    const m = src instanceof Blob ? await parseBlob(src, opts) : await parseBuffer(src, { mimeType: mimeOf(path), size, path }, opts);
    c = m.common;
    f = m.format;
  } catch {
    // Archivo sin etiquetas legibles: se usa el nombre.
  }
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
  };
}
