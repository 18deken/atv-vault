// Letras: primero las del archivo, luego las del servidor propio y por último LRCLIB, una base abierta y gratuita.
import { signal } from '@preact/signals';
import * as db from './db.js';
import { parseLrc, fromLyricsfile } from './lrc.js';
import { fold, sourceOf } from './library.js';
import * as sub from '../sources/subsonic.js';

const API = 'https://lrclib.net/api';
const HEADERS = { 'Lrclib-Client': 'ATV Vault (https://github.com/18deken/atv-vault)' };
const RETRY_MISS = 7 * 24 * 3600_000;

export const online = signal(localStorage.getItem('vault-lyrics') !== 'off');
export function setOnline(v) {
  online.value = v;
  localStorage.setItem('vault-lyrics', v ? 'on' : 'off');
}

// { id, state: 'loading' | 'ready' | 'none' | 'error', data }
export const lyrics = signal({ id: null, state: 'none', data: null });

async function request(path, params) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const r = await fetch(`${API}/${path}?${q}`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error('El servicio de letras no responde. Intenta más tarde.');
  return r.json();
}

export async function convert(hit) {
  if (!hit) return null;
  let out = null;
  if (hit.hasWordSync && hit.lyricsfile) {
    try {
      const { load } = await import('js-yaml');
      out = fromLyricsfile(load(hit.lyricsfile));
    } catch {
      // Si el formato por palabra falla, queda el de línea.
    }
  }
  out ||= hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : null;
  out ||= hit.plainLyrics ? parseLrc(hit.plainLyrics) : null;
  if (out) return { ...out, from: 'lrclib' };
  return hit.instrumental ? { synced: false, lines: [], instrumental: true, from: 'lrclib' } : null;
}

// Quita añadidos que suelen impedir la coincidencia: versión, remasterización o colaboraciones.
export const cleanTitle = (s) =>
  s
    .replace(
      /\s*[([](?:[^)\]]*\b(?:remaster(?:ed|izad[oa])?|feat|ft|featuring|con|with|explicit|official|oficial|audio|video|lyrics?|letra|mono|stereo|bonus)\b[^)\]]*)[)\]]/gi,
      '',
    )
    .replace(/\s+-\s+.*\b(?:remaster(?:ed|izad[oa])?|mono|stereo|bonus track)\b.*$/i, '')
    .trim() || s;
export const mainArtist = (s) => s.split(/\s*(?:;|,|\/|\s&\s|\s(?:feat|ft|featuring)\.?\s)\s*/i)[0].trim() || s;

const rank = (h) => (h.hasWordSync ? 3 : h.syncedLyrics ? 2 : h.plainLyrics ? 1 : 0);
export function best(hits, title, duration) {
  const want = fold(cleanTitle(title));
  return (hits || [])
    .filter((h) => {
      const got = fold(cleanTitle(h.trackName || h.name || ''));
      return rank(h) && Math.abs((h.duration || 0) - duration) <= 3 && got && (got.includes(want) || want.includes(got));
    })
    .sort((a, b) => rank(b) - rank(a) || Math.abs(a.duration - duration) - Math.abs(b.duration - duration))[0];
}

async function lookup(t, duration) {
  if (!t.artist || !duration) return null;
  const title = cleanTitle(t.title);
  const artist = mainArtist(t.artist);
  const exact = await request('get', { track_name: t.title, artist_name: t.artist, album_name: t.album, duration: duration.toFixed(2) });
  if (exact && rank(exact) >= 2) return convert(exact);
  const hit = best(await request('search', { track_name: title, artist_name: artist }), t.title, duration);
  return convert(hit && rank(hit) > rank(exact || {}) ? hit : exact || hit);
}

const jobs = new Map();
// Devuelve la letra de una canción y la guarda. duration es la real, leída del audio, cuando se conoce.
export function ensure(t, duration = t.duration, force = false) {
  if (!jobs.has(t.id))
    jobs.set(
      t.id,
      run(t, duration, force).finally(() => jobs.delete(t.id)),
    );
  return jobs.get(t.id);
}
async function run(t, duration, force) {
  const saved = await db.get('lyrics', t.id);
  if (saved?.synced || saved?.chosen || saved?.instrumental) return saved;
  const own = saved?.lines?.length ? saved : null;
  const s = sourceOf(t);
  if (s?.type === 'subsonic') {
    const mine = await sub.lyrics(s, t).catch(() => null);
    if (mine?.synced || (mine && !own)) return store(t.id, mine);
  }
  const fresh = !force && saved?.checked > Date.now() - RETRY_MISS;
  if (!online.value || fresh || !duration || !navigator.onLine) return own;
  const found = await lookup(t, duration);
  if (found && (found.synced || !own)) return store(t.id, { ...found, checked: Date.now() });
  await db.put('lyrics', { id: t.id, synced: false, lines: [], ...own, checked: Date.now() });
  return own;
}
async function store(id, data) {
  const row = { offset: 0, ...data, id };
  await db.put('lyrics', row);
  return row;
}

const show = (id, data) => (lyrics.value = { id, state: data?.lines?.length || data?.instrumental ? 'ready' : 'none', data });
export async function loadFor(t, duration, force) {
  if (lyrics.value.id !== t.id || force) lyrics.value = { id: t.id, state: 'loading', data: null };
  try {
    const data = await ensure(t, duration, force);
    // Sin duración todavía no se buscó: se espera a que el audio la informe.
    if (lyrics.value.id === t.id && (data || duration || !online.value)) show(t.id, data);
  } catch (e) {
    if (lyrics.value.id === t.id) lyrics.value = { id: t.id, state: 'error', data: null };
  }
}
export async function setLyrics(id, data) {
  const row = await store(id, data);
  if (lyrics.value.id === id) show(id, row);
}
export const setOffset = (id, offset) => setLyrics(id, { ...lyrics.value.data, offset: Math.round(offset * 10) / 10 });
export const clear = (id) => setLyrics(id, { synced: false, lines: [], chosen: true });
export const search = async (title, artist) => (await request('search', { track_name: title, artist_name: artist })) || [];
