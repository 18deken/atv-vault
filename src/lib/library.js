import { signal, computed, batch } from '@preact/signals';
import * as db from './db.js';
import { fromName, readTags, saveArt, saveLyrics, suspicious } from './tags.js';
import { remoteFile } from './head.js';
import { extOf, mimeOf } from './names.js';
import * as local from '../sources/local.js';
import { CLOUDS } from '../sources/cloud.js';
import * as sub from '../sources/subsonic.js';
import { ensure as ensureLyrics } from './lyrics.js';
import { fold } from './match.js';
import { finder, join, refOf, split } from './refs.js';
import { AuthError } from '../sources/oauth.js';

export const ready = signal(false);
export const tracks = signal(new Map());
export const sources = signal([]);
export const playlists = signal([]);
export const favs = signal(new Set());
export const history = signal([]);
export const offline = signal(new Map()); // id -> { size, at, pinned }
// Historial de favoritas con fecha, para combinarlo entre dispositivos: clave -> { on, at, r }
export const favLog = signal({});
export const editLog = signal({}); // etiquetas editadas: clave -> { at, r, e }, con e nulo si se restauraron
export const gone = signal({}); // playlists eliminadas: id -> fecha
export const scan = signal(null); // { name, done, total }
export const saving = signal(null); // { done, total }
export const toast = signal(null);

const CACHE_LIMIT = 600 * 1024 * 1024;
let toastTimer;
export function say(text) {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), 4500);
}

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export const cmp = collator.compare;
export { fold };

export const hasCover = (t) => !!(t.artId || t.coverUrl || t.coverId);
export const songs = computed(() => [...tracks.value.values()].sort((a, b) => cmp(a.title, b.title)));
const folderOf = (p) => p.slice(0, p.lastIndexOf('/')).replace(/\/(cd|disc|disco|disk)\s*\d+$/i, '');
export const albumKey = (t) => (t.album ? `${fold(t.album)}|${t.albumArtist ? fold(t.albumArtist) : `${t.sourceId}:${folderOf(t.path)}`}` : '');

export const albums = computed(() => {
  const m = new Map();
  for (const t of tracks.value.values()) {
    const key = albumKey(t);
    if (!key) continue;
    let a = m.get(key);
    if (!a) m.set(key, (a = { key, title: t.album, artist: t.albumArtist || t.artist, year: 0, addedAt: 0, tracks: [], cover: null }));
    a.tracks.push(t);
    if (!t.albumArtist && t.artist !== a.artist) a.artist = 'Varios artistas';
    a.year ||= t.year;
    a.addedAt = Math.max(a.addedAt, t.addedAt);
    if (!a.cover && hasCover(t)) a.cover = t;
  }
  for (const a of m.values()) {
    a.cover ||= a.tracks[0];
    a.tracks.sort((x, y) => x.disc - y.disc || x.trackNo - y.trackNo || cmp(x.path, y.path));
  }
  return new Map([...m].sort((x, y) => cmp(x[1].title, y[1].title)));
});

export const artistName = (t) => t.albumArtist || t.artist || 'Artista desconocido';
export const artists = computed(() => {
  const m = new Map();
  for (const t of tracks.value.values()) {
    const name = artistName(t);
    const key = fold(name);
    if (!m.has(key)) m.set(key, { key, name, tracks: [], cover: null });
    const a = m.get(key);
    a.tracks.push(t);
    if (!a.cover && hasCover(t)) a.cover = t;
  }
  for (const a of m.values()) a.cover ||= a.tracks[0];
  return new Map([...m].sort((x, y) => cmp(x[1].name, y[1].name)));
});
export const recentAlbums = computed(() => [...albums.value.values()].sort((a, b) => b.addedAt - a.addedAt));
export const refHere = (t) => refOf(t, sourceOf(t));
export const sourceOf = (t) => sources.value.find((s) => s.id === t.sourceId);

export async function load() {
  const [t, s, p, m, f, h, fl, g, el] = await Promise.all([
    db.all('tracks'),
    db.all('sources'),
    db.all('playlists'),
    db.all('blobMeta'),
    db.getKV('favs', []),
    db.getKV('history', []),
    db.getKV('favLog', {}),
    db.getKV('gone', {}),
    db.getKV('editLog', {}),
  ]);
  batch(() => {
    tracks.value = new Map(t.map((x) => [x.id, x]));
    sources.value = s;
    playlists.value = p.sort((a, b) => cmp(a.name, b.name));
    offline.value = new Map(m.map(({ id, ...x }) => [id, x]));
    favs.value = new Set(f);
    history.value = h;
    gone.value = g;
    editLog.value = el;
    // Favoritas marcadas antes de que existiera el respaldo.
    const log = { ...fl };
    for (const id of f) {
      const x = tracks.value.get(id);
      const ref = x && refHere(x);
      if (ref && !log[ref.k]) log[ref.k] = { on: true, at: 1, r: ref };
    }
    favLog.value = log;
    ready.value = true;
  });
  for (const x of s) if (x.handle) checkAccess(x, false);
}

// ---------- Portadas ----------
const artUrls = new Map();
export function artUrl(t) {
  if (!t) return Promise.resolve('');
  if (t.artId) {
    if (!artUrls.has(t.artId))
      artUrls.set(
        t.artId,
        db.get('art', t.artId).then(
          (r) => (r ? URL.createObjectURL(r.blob) : ''),
          () => '',
        ),
      );
    return artUrls.get(t.artId);
  }
  if (t.coverUrl) return Promise.resolve(t.coverUrl);
  const s = t.coverId && sourceOf(t);
  return Promise.resolve(s ? sub.subUrl(s, 'getCoverArt', { id: t.coverId, size: 600 }) : '');
}

// ---------- Fuentes ----------
export async function saveSource(s) {
  await db.put('sources', s);
  const list = sources.value.filter((x) => x.id !== s.id);
  sources.value = [...list, s].sort((a, b) => a.addedAt - b.addedAt);
}
const touch = () => (sources.value = [...sources.value]);

export async function checkAccess(s, ask) {
  const ok = await local.access(s.handle, ask).catch(() => false);
  if (s.locked !== !ok) {
    s.locked = !ok;
    touch();
  }
  return ok;
}

export const newSource = (type, name, extra) => ({ id: crypto.randomUUID(), type, name, addedAt: Date.now(), ...extra });

export async function addFolder() {
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: 'vault', mode: 'read', startIn: 'music' });
  } catch (e) {
    if (e.name === 'AbortError') return;
    throw e;
  }
  for (const s of sources.value) {
    if (s.handle && (await s.handle.isSameEntry(handle))) return rescan(s);
  }
  const s = newSource('folder', handle.name, { handle });
  await saveSource(s);
  await rescan(s);
}

export async function importFiles(mode) {
  const picked = await local.pickFiles(mode);
  if (!picked.entries.length) return say('No hay archivos de audio compatibles en lo que elegiste.');
  navigator.storage?.persist?.();
  const s = sources.value.find((x) => x.type === 'copy' && x.name === picked.name) || newSource('copy', picked.name, {});
  await saveSource(s);
  await index(s, picked.entries, { keepMissing: mode === 'files' });
}

const cloudOf = (s) => CLOUDS[s.type];
async function unhide(s) {
  const k = `${s.type}|${s.accountId}`;
  await db.setKV(
    'hiddenSources',
    (await db.getKV('hiddenSources', [])).filter((x) => x !== k),
  );
}
export async function connectCloud(type, auth) {
  const draft = newSource(type, '', { auth, folders: [] });
  const acc = await cloudOf(draft).account(draft, async () => {});
  const old = sources.value.find((x) => x.type === type && x.accountId === acc.id);
  const s = old || Object.assign(draft, { accountId: acc.id });
  Object.assign(s, { auth: { ...auth, refresh: auth.refresh || old?.auth.refresh || '' }, name: acc.label, expired: false });
  await unhide(s);
  await saveSource(s);
  return s;
}
export async function connectSubsonic(url, user, password) {
  const auth = sub.makeAuth(/^https?:\/\//i.test(url) ? url : `https://${url}`, user, password);
  const s = newSource('subsonic', new URL(auth.url).host, { auth, folders: [], accountId: `${auth.url}|${user}` });
  await sub.ping(s);
  const old = sources.value.find((x) => x.type === 'subsonic' && x.accountId === s.accountId);
  const kept = old ? Object.assign(old, { auth, expired: false }) : s;
  await unhide(kept);
  await saveSource(kept);
  return kept;
}
export function listFolders(s, id) {
  return guard(s, () => (s.type === 'subsonic' ? sub.musicFolders(s) : cloudOf(s).folders(s, saveSource, id)));
}

async function guard(s, fn) {
  try {
    const r = await fn();
    if (s.expired) {
      s.expired = false;
      await saveSource(s);
    }
    return r;
  } catch (e) {
    if (e instanceof AuthError && !s.expired) {
      s.expired = true;
      await saveSource(s);
    }
    throw e;
  }
}

const running = new Set();
export async function rescan(s, { ask = true } = {}) {
  if (running.has(s.id)) return;
  if (s.type === 'copy') return;
  running.add(s.id);
  scan.value = { name: s.name, done: 0, total: 0 };
  const onCount = (n) => (scan.value = { name: s.name, done: 0, total: 0, found: n });
  try {
    let entries;
    if (s.type === 'folder') {
      if (!(await checkAccess(s, ask))) return say(`Falta tu permiso para leer la carpeta ${s.name}.`);
      entries = await local.walkHandle(s.handle, onCount);
    } else if (s.type === 'subsonic') entries = await guard(s, () => sub.walk(s, onCount));
    else entries = await guard(s, () => cloudOf(s).walk(s, saveSource, onCount));
    await index(s, entries);
  } finally {
    running.delete(s.id);
    if (!running.size) scan.value = null;
  }
}

const remote = (s, e) =>
  remoteFile(async (a, b) => {
    const r = await cloudOf(s).read(s, saveSource, e, [a, b]);
    if (r.status !== 206 && b - a < e.size) {
      r.body?.cancel();
      throw new Error('Sin lectura parcial');
    }
    return new Uint8Array(await r.arrayBuffer());
  }, e.size);

async function indexOne(s, e, old) {
  const id = old?.id || crypto.randomUUID();
  const base = { id, sourceId: s.id, path: e.path, size: e.size, mtime: e.mtime, addedAt: old?.addedAt || Date.now(), remoteId: e.remoteId };
  if (e.meta) return withEdits({ ...base, artId: '', ...e.meta }, old);
  let tags;
  try {
    tags = await readTags(e.handle ? await e.handle.getFile() : e.file || remote(s, e), { id, path: e.path });
  } catch (err) {
    if (err instanceof AuthError) throw err;
    tags = fromName(e.path);
  }
  const asFile = (x) => (x.getFile ? x.getFile() : x);
  if (!tags.artId && e.cover) tags.artId = await saveArt(await asFile(e.cover));
  if (e.lrc) await saveLyrics(id, await (await asFile(e.lrc)).text());
  if (e.file) {
    // El Blob debe copiarse: Safari pierde el acceso al archivo original al cerrar.
    const meta = { size: e.size, at: Date.now(), pinned: true };
    await db.putBlob(id, new Blob([await e.file.arrayBuffer()], { type: e.file.type || mimeOf(e.path) }), meta);
    offline.value = new Map(offline.value).set(id, meta);
  }
  return withEdits({ ...base, ...tags }, old);
}

async function index(s, entries, { keepMissing = false } = {}) {
  const known = new Map();
  for (const t of tracks.value.values()) if (t.sourceId === s.id) known.set(t.remoteId || t.path, t);
  const todo = [];
  const present = new Set();
  for (const e of entries) {
    const key = e.remoteId || e.path;
    present.add(key);
    const old = known.get(key);
    if (!old || old.size !== e.size || old.mtime !== e.mtime || old.path !== e.path || e.meta || suspicious(old)) todo.push([e, old]);
  }
  if (!keepMissing) await forget([...known].filter(([k]) => !present.has(k)).map(([, t]) => t.id));

  scan.value = { name: s.name, done: 0, total: todo.length };
  let done = 0;
  let failed = 0;
  let unread = 0;
  const moved = [];
  let fatal = null;
  let pending = [];
  const flush = async () => {
    const rows = pending;
    pending = [];
    if (!rows.length) return;
    await db.put('tracks', ...rows);
    const m = new Map(tracks.value);
    for (const r of rows) m.set(r.id, r);
    tracks.value = m;
  };
  let next = 0;
  let last = Date.now();
  await Promise.all(
    Array.from({ length: s.type === 'copy' ? 1 : 4 }, async () => {
      while (next < todo.length && !fatal) {
        const [e, old] = todo[next++];
        try {
          const row = await indexOne(s, e, old);
          pending.push(row);
          if (row.unread) unread++;
          if (old) moved.push([old, row]);
          // La versión guardada de una canción que cambió en la nube ya no sirve.
          if (old && !e.file && old.mtime !== e.mtime && offline.value.has(old.id)) await dropOffline([old.id]);
        } catch (err) {
          if (err instanceof AuthError || err?.name === 'QuotaExceededError') fatal = err;
          else failed++;
        }
        done++;
        if (Date.now() - last > 400) {
          last = Date.now();
          scan.value = { name: s.name, done, total: todo.length };
          await flush();
        }
      }
    }),
  );
  await flush();
  rekey(moved);
  await relink();
  if (!running.size) scan.value = null;
  s.scannedAt = Date.now();
  s.restored = false;
  if (fatal instanceof AuthError) s.expired = true;
  await saveSource(s);
  if (fatal?.name === 'QuotaExceededError') throw new Error('No queda espacio en este dispositivo. Se guardaron las canciones que cupieron.');
  if (fatal) throw fatal;
  if (unread) say(`No se pudieron leer las etiquetas de ${count(unread, 'canción', 'canciones')}. Toca Actualizar para reintentar.`);
  else if (failed) say(failed === 1 ? 'No se pudo leer 1 archivo.' : `No se pudieron leer ${failed} archivos.`);
  else say(todo.length ? `${s.name}: ${count(todo.length, 'canción lista', 'canciones listas')}.` : `${s.name} ya está al día.`);
}
export const count = (n, one, many) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`;

// Lee de nuevo los archivos de canciones que ya están en la biblioteca. Devuelve cuántas mejoraron.
export async function rereadTags(list, name = 'tu música') {
  let done = 0;
  let better = 0;
  let next = 0;
  let stop = null;
  const rows = [];
  const flush = async () => {
    const b = rows.splice(0);
    if (!b.length) return;
    await putTracks(b.map(([, row]) => row));
    rekey(b);
  };
  const show = () => (scan.value = { name, done, total: list.length });
  show();
  try {
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (next < list.length && !stop) {
          const { id } = list[next++];
          const t = tracks.value.get(id);
          const s = t && sourceOf(t);
          try {
            const have = s && offline.value.has(id) ? (await db.get('blobs', id))?.blob : null;
            const src = have || (s?.type === 'folder' ? await local.openHandle(s.handle, t.path) : s && cloudOf(s) ? remote(s, t) : null);
            if (src) {
              const tags = await readTags(src, { id, path: t.path });
              const now = tracks.value.get(id);
              const was = { ...now, ...now?.orig };
              if (now) {
                const { orig, edits, unread, ...base } = now;
                const row = withEdits({ ...base, ...tags, duration: tags.duration || now.duration, artId: tags.artId || was.artId || '' }, now);
                rows.push([now, row]);
                if (['title', 'artist', 'album', 'artId', 'year'].some((f) => tags[f] && tags[f] !== was[f])) better++;
              }
            }
          } catch (e) {
            if (e instanceof AuthError) stop = e;
          }
          done++;
          if (done % 10 === 0) {
            show();
            await flush();
          }
        }
      }),
    );
    await flush();
    await relink();
  } finally {
    if (!running.size) scan.value = null;
  }
  if (stop) throw stop;
  return better;
}
// Repasa en segundo plano las que un lector anterior dejó sin etiquetas y cuya fuente está disponible.
export async function rereadSuspicious() {
  if (scan.value) return;
  const usable = new Set(
    sources.value
      .filter(
        (s) =>
          s.type === 'copy' ||
          (s.type === 'folder' && !s.locked) ||
          (cloudOf(s) && !s.expired && (s.auth?.refresh || s.auth?.expires > Date.now() + 60_000)),
      )
      .map((s) => s.id),
  );
  const list = [...tracks.value.values()].filter((t) => usable.has(t.sourceId) && suspicious(t));
  if (!list.length) return;
  const n = await rereadTags(list);
  if (n) say(`Se encontraron las etiquetas de ${count(n, 'canción', 'canciones')}.`);
}
// Las canciones locales se reconocen por sus etiquetas: si estas cambian, favoritas y ediciones siguen a la canción.
function rekey(pairs) {
  const logs = [{ ...favLog.value }, { ...editLog.value }];
  let changed = false;
  for (const [old, row] of pairs) {
    const a = refHere(old);
    const b = refHere(row);
    if (a.k === b.k) continue;
    for (const log of logs)
      if (log[a.k] && !log[b.k]) {
        log[b.k] = { ...log[a.k], r: b };
        changed = true;
      }
  }
  if (!changed) return;
  setFavLog(logs[0]);
  setEditLog(logs[1]);
}

async function forget(ids) {
  if (!ids.length) return;
  // Las playlists y favoritas conservan la referencia: si la música vuelve, la canción reaparece en su sitio.
  const out = new Set(ids);
  const kept = playlists.value.filter((p) => p.ids.some((i) => out.has(i))).map((p) => [p, itemsOf(p)]);
  await db.del('tracks', ...ids);
  await db.del('lyrics', ...ids);
  await dropOffline(ids);
  const m = new Map(tracks.value);
  ids.forEach((i) => m.delete(i));
  tracks.value = m;
  for (const [p, items] of kept) await putPlaylist({ ...p, ...split(items, finder(tracks.value, sources.value)) });
  if (ids.some((i) => favs.value.has(i))) setFavs(new Set([...favs.value].filter((i) => !out.has(i))));
}
export const removeTracks = forget;

export async function removeSource(s) {
  if (s.accountId) await db.setKV('hiddenSources', [...new Set([...(await db.getKV('hiddenSources', [])), `${s.type}|${s.accountId}`])]);
  await forget([...tracks.value.values()].filter((t) => t.sourceId === s.id).map((t) => t.id));
  await db.del('sources', s.id);
  sources.value = sources.value.filter((x) => x.id !== s.id);
}

// ---------- Audio ----------
const fetching = new Map();
export async function openTrack(t, { ask = false, pin = false } = {}) {
  const have = offline.value.get(t.id);
  if (have) {
    const row = await db.get('blobs', t.id);
    if (row) {
      const meta = { ...have, at: Date.now(), pinned: have.pinned || pin };
      offline.value.set(t.id, meta);
      if (pin && !have.pinned) offline.value = new Map(offline.value);
      db.put('blobMeta', { id: t.id, ...meta }).catch(() => {});
      return row.blob;
    }
  }
  const s = sourceOf(t);
  if (!s) throw new Error('La fuente de esta canción ya no está conectada.');
  if (s.restored && s.expired) throw new Error(`Vuelve a conectar ${s.name} en Fuentes para escucharla aquí.`);
  if (s.type === 'copy') throw new Error('La copia de esta canción ya no está en el dispositivo. Vuelve a importarla.');
  if (s.type === 'folder') {
    if (!(await checkAccess(s, ask))) throw new Error(`Falta tu permiso para leer la carpeta ${s.name}.`);
    try {
      return await local.openHandle(s.handle, t.path);
    } catch {
      throw new Error('El archivo ya no está en esa carpeta. Actualiza la fuente.');
    }
  }
  if (!fetching.has(t.id)) {
    fetching.set(
      t.id,
      guard(s, async () => {
        const r = await (s.type === 'subsonic' ? sub.read(s, t) : cloudOf(s).read(s, saveSource, t));
        return new Blob([await r.blob()], { type: mimeOf(t.path) });
      }).finally(() => fetching.delete(t.id)),
    );
  }
  const blob = await fetching.get(t.id);
  try {
    const meta = { size: blob.size, at: Date.now(), pinned: pin };
    await db.putBlob(t.id, blob, meta);
    offline.value = new Map(offline.value).set(t.id, meta);
    if (!pin) trimCache(t.id);
  } catch (e) {
    if (pin) throw new Error('No queda espacio en este dispositivo.');
  }
  return blob;
}

async function trimCache(keep) {
  const auto = [...offline.value].filter(([, m]) => !m.pinned).sort((a, b) => a[1].at - b[1].at);
  let total = auto.reduce((n, [, m]) => n + m.size, 0);
  const out = [];
  for (const [id, m] of auto) {
    if (total <= CACHE_LIMIT) break;
    if (id === keep) continue;
    out.push(id);
    total -= m.size;
  }
  if (out.length) await dropOffline(out);
}
export async function dropOffline(ids) {
  await db.delBlobs(ids);
  const m = new Map(offline.value);
  ids.forEach((i) => m.delete(i));
  offline.value = m;
}
export const isCloud = (t) => !['folder', 'copy'].includes(sourceOf(t)?.type);
export const isPinned = (t) => !!offline.value.get(t.id)?.pinned;

let stopSaving = false;
export const cancelSaving = () => (stopSaving = true);
export async function saveOffline(list) {
  const todo = list.filter((t) => isCloud(t) && !isPinned(t));
  if (!todo.length || saving.value) return;
  navigator.storage?.persist?.();
  stopSaving = false;
  let done = 0;
  saving.value = { done, total: todo.length };
  try {
    for (const t of todo) {
      if (stopSaving) break;
      await openTrack(t, { pin: true });
      await ensureLyrics(t).catch(() => {});
      saving.value = { done: ++done, total: todo.length };
    }
    say(`${count(done, 'canción disponible', 'canciones disponibles')} sin conexión.`);
  } finally {
    saving.value = null;
  }
}

// ---------- Edición de etiquetas ----------
// Los cambios viven en la app, encima de las etiquetas del archivo, que nunca se modifica.
export const FIELDS = ['title', 'artist', 'album', 'albumArtist', 'genre', 'year', 'trackNo', 'disc'];
const COVER = ['artId', 'coverUrl'];
const pick = (t) => Object.fromEntries([...FIELDS, ...COVER].map((f) => [f, t[f] ?? (['year', 'trackNo', 'disc'].includes(f) ? 0 : '')]));

function withEdits(row, old) {
  return old?.edits ? { ...row, ...old.edits, orig: pick(row), edits: old.edits, editedAt: old.editedAt } : row;
}
function edited(t, changes, at) {
  const orig = t.orig || pick(t);
  const edits = {};
  for (const [f, v] of Object.entries({ ...t.edits, ...changes })) if (v !== orig[f]) edits[f] = v;
  if (!Object.keys(edits).length) return original(t, at);
  return { ...t, ...orig, ...edits, orig, edits, editedAt: at };
}
function original(t, at) {
  const { orig, edits, ...rest } = t;
  return { ...rest, ...orig, editedAt: at };
}
function setEditLog(log) {
  editLog.value = log;
  db.setKV('editLog', log);
}
async function putTracks(rows) {
  if (!rows.length) return;
  await db.put('tracks', ...rows);
  const m = new Map(tracks.value);
  for (const r of rows) m.set(r.id, r);
  tracks.value = m;
}

const covers = new Map();
// Guarda en el dispositivo una portada de internet. Si no se puede, se muestra desde su dirección.
export function keepCover(url) {
  if (!covers.has(url))
    covers.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => (b ? saveArt(b) : ''))
        .catch(() => ''),
    );
  return covers.get(url);
}

// list: [{ t, changes }]. En changes, cover es una dirección de internet y artId una imagen ya guardada.
export async function editTracks(list) {
  const at = Date.now();
  const rows = [];
  const log = { ...editLog.value };
  for (const { t, changes } of list) {
    const { cover, ...c } = changes;
    if (cover) Object.assign(c, { coverUrl: cover, artId: await keepCover(cover) });
    else if (c.artId) c.coverUrl = '';
    const row = edited(tracks.value.get(t.id) || t, c, at);
    rows.push(row);
    record(log, row, at);
    // Con otro título o artista, la búsqueda de letra que falló puede acertar ahora.
    if (row.title !== t.title || row.artist !== t.artist) {
      const ly = await db.get('lyrics', t.id);
      if (ly && !ly.lines?.length) await db.del('lyrics', t.id);
    }
  }
  setEditLog(log);
  await putTracks(rows);
}
function record(log, row, at) {
  const r = refHere(row);
  // artId solo existe en este dispositivo; una imagen propia no viaja en el respaldo.
  const e = row.edits && Object.fromEntries(Object.entries(row.edits).filter(([f]) => f !== 'artId'));
  log[r.k] = { at, r, e: e && Object.keys(e).length ? e : null };
}
export async function restoreTags(list) {
  const at = Date.now();
  const log = { ...editLog.value };
  const rows = list.filter((t) => t.edits).map((t) => original(t, at));
  for (const row of rows) record(log, row, at);
  setEditLog(log);
  await putTracks(rows);
}
// Aplica ediciones hechas en otro dispositivo o anteriores a que la canción estuviera aquí.
async function applyEditLog(find) {
  const rows = [];
  for (const { at, r, e } of Object.values(editLog.value)) {
    const t = tracks.value.get(find(r));
    if (!t || (t.editedAt || 0) >= at) continue;
    if (!e) rows.push(original(t, at));
    else rows.push(edited(original(t, at), e.coverUrl ? { ...e, artId: await keepCover(e.coverUrl) } : e, at));
  }
  await putTracks(rows);
}

// ---------- Colecciones ----------
function setFavs(f) {
  favs.value = f;
  db.setKV('favs', [...f]);
}
export function toggleFav(t) {
  const f = new Set(favs.value);
  const on = !f.has(t.id);
  on ? f.add(t.id) : f.delete(t.id);
  setFavs(f);
  const r = refHere(t);
  setFavLog({ ...favLog.value, [r.k]: { on, at: Date.now(), r } });
}
export function setFavLog(log) {
  favLog.value = log;
  db.setKV('favLog', log);
}
export function markPlayed(id) {
  history.value = [{ id, at: Date.now() }, ...history.value.filter((h) => h.id !== id)].slice(0, 200);
  db.setKV('history', history.value);
}
async function putPlaylist(p) {
  await db.put('playlists', p);
  playlists.value = [...playlists.value.filter((x) => x.id !== p.id), p].sort((a, b) => cmp(a.name, b.name));
}
const savePlaylist = (p) => putPlaylist({ ...p, updatedAt: Date.now() });
export const itemsOf = (p) => join(p.ids, p.pending, (i) => tracks.value.has(i) && refHere(tracks.value.get(i)));

// Vuelve a unir playlists y favoritas con la música que hay ahora en la biblioteca.
export async function relink() {
  const find = finder(tracks.value, sources.value);
  for (const p of playlists.value)
    if (p.pending?.length) {
      const next = split(itemsOf(p), find);
      if (next.pending.length !== p.pending.length) await putPlaylist({ ...p, ...next });
    }
  const f = new Set(favs.value);
  for (const { on, r } of Object.values(favLog.value)) {
    const id = find(r);
    if (id) on ? f.add(id) : f.delete(id);
  }
  await applyEditLog(find);
  if (f.size !== favs.value.size || [...f].some((i) => !favs.value.has(i))) setFavs(f);
}
// Aplica información llegada del respaldo.
export async function applyBackup(doc) {
  const find = finder(tracks.value, sources.value);
  for (const [id, x] of Object.entries(doc.playlists)) {
    const mine = playlists.value.find((p) => p.id === id);
    if (x.deleted) {
      if (mine) await dropPlaylist(id, x.at);
      else if (!gone.value[id]) setGone(id, x.at);
    } else if (!mine || (mine.updatedAt || mine.createdAt || 1) < x.at)
      await putPlaylist({ id, name: x.name, createdAt: x.createdAt, updatedAt: x.at, ...split(x.items, find) });
  }
  setFavLog(doc.favs);
  setEditLog(doc.edits || {});
  const seen = new Map(history.value.map((h) => [h.id, h.at]));
  for (const h of Object.values(doc.history)) {
    const id = find(h.r);
    if (id && (seen.get(id) || 0) < h.at) seen.set(id, h.at);
  }
  const next = [...seen]
    .map(([id, at]) => ({ id, at }))
    .sort((a, b) => b.at - a.at)
    .slice(0, 200);
  if (JSON.stringify(next) !== JSON.stringify(history.value)) {
    history.value = next;
    db.setKV('history', next);
  }
  await relink();
}
export async function addRestoredTracks(rows) {
  if (!rows.length) return;
  await db.put('tracks', ...rows);
  const m = new Map(tracks.value);
  for (const r of rows) m.set(r.id, r);
  tracks.value = m;
  await relink();
}
function setGone(id, at) {
  gone.value = { ...gone.value, [id]: at };
  db.setKV('gone', gone.value);
}
async function dropPlaylist(id, at) {
  await db.del('playlists', id);
  playlists.value = playlists.value.filter((x) => x.id !== id);
  setGone(id, at);
}
export async function createPlaylist(name, ids = []) {
  const p = { id: crypto.randomUUID(), name, ids, createdAt: Date.now() };
  await savePlaylist(p);
  return p;
}
export const renamePlaylist = (p, name) => savePlaylist({ ...p, name });
export const addToPlaylist = (p, ids) => savePlaylist({ ...p, ids: [...new Set([...p.ids, ...ids])] });
export const removeFromPlaylist = (p, id) => savePlaylist({ ...p, ids: p.ids.filter((i) => i !== id) });
export const deletePlaylist = (p) => dropPlaylist(p.id, Date.now());
export const byIds = (ids) => ids.map((i) => tracks.value.get(i)).filter(Boolean);

export async function updateDuration(t, duration) {
  if (Math.abs((t.duration || 0) - duration) < 1) return;
  const n = { ...(tracks.value.get(t.id) || t), duration };
  await db.put('tracks', n);
  if (tracks.value.has(t.id)) tracks.value = new Map(tracks.value).set(t.id, n);
}
export function search(q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const hit = (s) => words.every((w) => s.includes(w));
  return {
    songs: songs.value.filter((t) => hit(fold(`${t.title} ${t.artist} ${t.album}`))),
    albums: [...albums.value.values()].filter((a) => hit(fold(`${a.title} ${a.artist}`))),
    artists: [...artists.value.values()].filter((a) => hit(a.key)),
  };
}
