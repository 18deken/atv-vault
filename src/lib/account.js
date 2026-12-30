// Cuenta y respaldo. La información se guarda en la carpeta oculta que Google Drive reserva para esta app
// dentro de la cuenta del usuario. Nunca se guardan contraseñas, sesiones ni archivos de audio.
import { signal, effect } from '@preact/signals';
import * as db from './db.js';
import * as lib from './library.js';
import { merge, stable, EMPTY } from './merge.js';
import { api, AuthError } from '../sources/oauth.js';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
export const DRIVE_READ = 'https://www.googleapis.com/auth/drive.readonly';

export const account = signal(null); // { id, email, name, auth, syncedAt }
export const status = signal('idle'); // idle | working | expired | error
export const others = signal([]); // carpetas de otros dispositivos

const deviceId = () => {
  let id = localStorage.getItem('vault-device');
  if (!id) localStorage.setItem('vault-device', (id = crypto.randomUUID().slice(0, 8)));
  return id;
};
const deviceName = () => {
  const u = navigator.userAgent;
  return /iPhone/.test(u)
    ? 'iPhone'
    : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)
      ? 'iPad'
      : /Android/.test(u)
        ? 'Android'
        : /Windows/.test(u)
          ? 'Windows'
          : /Mac/.test(u)
            ? 'Mac'
            : 'Computadora';
};

async function save(a) {
  account.value = { ...a };
  await db.setKV('account', account.value);
}
const call = async (url, init) => {
  const a = { ...account.value, type: 'drive' };
  return api(a, async () => {}, url, init);
};

// ---------- Información de este dispositivo ----------
const isCloudType = (s) => !['folder', 'copy'].includes(s.type);
const sourceKey = (s) => (isCloudType(s) ? `${s.type}|${s.accountId}` : `local|${deviceId()}|${s.name}`);

export function snapshot() {
  const counts = new Map();
  for (const t of lib.tracks.value.values()) counts.set(t.sourceId, (counts.get(t.sourceId) || 0) + 1);
  const playlists = {};
  for (const p of lib.playlists.value)
    playlists[p.id] = { name: p.name, createdAt: p.createdAt, items: lib.itemsOf(p), at: p.updatedAt || p.createdAt || 1 };
  for (const [id, at] of Object.entries(lib.gone.value)) playlists[id] = { deleted: true, at };
  const sources = {};
  for (const s of lib.sources.value) {
    if (s.type === 'subsonic' || s.accountId || !isCloudType(s))
      sources[sourceKey(s)] = {
        type: s.type,
        name: s.name,
        accountId: s.accountId,
        folders: s.folders,
        count: counts.get(s.id) || 0,
        at: s.scannedAt || s.addedAt,
        ...(s.type === 'subsonic' ? { url: s.auth.url, user: s.auth.user } : {}),
        ...(isCloudType(s) ? {} : { device: deviceId(), deviceName: deviceName() }),
      };
  }
  const history = {};
  for (const h of lib.history.value) {
    const t = lib.tracks.value.get(h.id);
    if (t) {
      const r = lib.refHere(t);
      history[r.k] = { r, at: h.at };
    }
  }
  return { v: 1, playlists, favs: lib.favLog.value, sources, history, edits: lib.editLog.value };
}

const FIELDS = ['path', 'remoteId', 'title', 'artist', 'albumArtist', 'album', 'genre', 'year', 'trackNo', 'disc', 'duration', 'size'];
export function catalog() {
  const out = {};
  const keys = new Map(lib.sources.value.map((s) => [s.id, sourceKey(s)]));
  for (const row of lib.tracks.value.values()) {
    const t = { ...row, ...row.orig };
    const k = keys.get(t.sourceId);
    if (k) (out[k] ||= []).push(Object.fromEntries(FIELDS.filter((f) => t[f]).map((f) => [f, f === 'duration' ? Math.round(t[f]) : t[f]])));
  }
  for (const l of Object.values(out)) l.sort((a, b) => (a.path < b.path ? -1 : 1));
  return out;
}

// Añade las fuentes de nube del respaldo. Llegan sin sesión: hay que volver a conectarlas aquí.
async function restoreSources(doc, readCatalog) {
  const hidden = new Set(await db.getKV('hiddenSources', []));
  const have = new Set(lib.sources.value.map(sourceKey));
  const missing = Object.entries(doc.sources).filter(([k, s]) => isCloudType(s) && !have.has(k) && !hidden.has(k));
  if (missing.length) {
    const cat = await readCatalog();
    for (const [k, x] of missing) {
      const s = lib.newSource(x.type, x.name, {
        accountId: x.accountId,
        folders: x.folders || [],
        auth: x.url ? { url: x.url, user: x.user } : {},
        expired: true,
        restored: true,
      });
      await lib.saveSource(s);
      // mtime 0 obliga a releer etiquetas y portada en la primera actualización, sin perder el identificador.
      await lib.addRestoredTracks(
        (cat?.[k] || []).map((t) => ({
          artist: '',
          albumArtist: '',
          album: '',
          genre: '',
          year: 0,
          trackNo: 0,
          disc: 1,
          duration: 0,
          size: 0,
          ...t,
          id: crypto.randomUUID(),
          sourceId: s.id,
          mtime: 0,
          addedAt: Date.now(),
          artId: '',
        })),
      );
    }
  }
  others.value = Object.values(doc.sources).filter((s) => s.device && s.device !== deviceId());
}

export async function apply(doc, readCatalog) {
  await restoreSources(doc, readCatalog);
  await lib.applyBackup(doc);
}

// ---------- Drive ----------
async function listFiles() {
  const r = await call(`${FILES}?spaces=appDataFolder&orderBy=createdTime&pageSize=100&fields=${encodeURIComponent('files(id,name)')}`);
  const out = {};
  for (const f of (await r.json()).files) out[f.name] ||= f.id;
  return out;
}
const readFile = async (id) => (id ? (await call(`${FILES}/${id}?alt=media`)).json() : null);
async function writeFile(name, id, body) {
  if (id) return call(`${UPLOAD}/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  const b = `vault${crypto.randomUUID()}`;
  const part = (x) => `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${x}\r\n`;
  return call(`${UPLOAD}?uploadType=multipart`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${b}` },
    body: `${part(JSON.stringify({ name, parents: ['appDataFolder'] }))}${part(body)}--${b}--`,
  });
}

let last = '';
let lastCatalog = '';
let running = null;
export function sync() {
  if (!account.value) return Promise.resolve();
  running ||= work().finally(() => (running = null));
  return running;
}
async function work() {
  status.value = 'working';
  try {
    const files = await listFiles();
    const remote = (await readFile(files['estado.json'])) || EMPTY;
    let library;
    const readCatalog = async () => (library ??= (await readFile(files['biblioteca.json'])) || {});
    await apply(merge(snapshot(), remote), readCatalog);
    const doc = merge(remote, snapshot());
    if (stable(doc) !== stable(remote)) await writeFile('estado.json', files['estado.json'], JSON.stringify(doc));
    last = stable(snapshot());
    const mine = catalog();
    const text = stable(mine);
    if (text !== lastCatalog) {
      const all = await readCatalog();
      const next = { ...all, ...mine };
      if (stable(next) !== stable(all)) await writeFile('biblioteca.json', files['biblioteca.json'], JSON.stringify(next));
      lastCatalog = text;
    }
    if (!account.value) return;
    await save({ ...account.value, syncedAt: Date.now() });
    status.value = 'idle';
  } catch (e) {
    status.value = e instanceof AuthError ? 'expired' : 'error';
    throw e;
  }
}

// ---------- Sesión ----------
export async function signIn(auth) {
  const probe = { type: 'drive', auth };
  const r = await api(probe, async () => {}, 'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,permissionId)');
  const { user } = await r.json();
  if (account.value && account.value.id !== user.permissionId) last = lastCatalog = '';
  await save({
    id: user.permissionId,
    email: user.emailAddress,
    name: user.displayName,
    auth,
    syncedAt: account.value?.id === user.permissionId ? account.value.syncedAt : 0,
  });
  await sync();
  return account.value;
}
export async function signOut() {
  account.value = null;
  status.value = 'idle';
  others.value = [];
  last = lastCatalog = '';
  await db.del('kv', 'account');
}
export async function deleteBackup() {
  const files = await listFiles();
  for (const id of Object.values(files)) await call(`${FILES}/${id}`, { method: 'DELETE' });
  await signOut();
}

const fresh = () => account.value?.auth.expires > Date.now() + 60_000;
export async function start() {
  account.value = await db.getKV('account', null);
  if (account.value && !fresh()) status.value = 'expired';
  let timer;
  const quiet = () => sync().catch(() => {});
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!account.value) return;
    if (!fresh()) return void (status.value = 'expired');
    if (!running && (stable(snapshot()) !== last || stable(catalog()) !== lastCatalog)) quiet();
  };
  effect(() => {
    (lib.playlists.value, lib.favLog.value, lib.history.value, lib.sources.value, lib.tracks.value, lib.gone.value, lib.editLog.value);
    if (!account.value) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 4000);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // Al salir de la app no se espera más para respaldar lo pendiente.
      if (timer) flush();
    } else if (fresh() && Date.now() - (account.value.syncedAt || 0) > 5 * 60_000) quiet();
  });
}

// ---------- Archivo ----------
export const exportFile = () =>
  new Blob([JSON.stringify({ app: 'ATV Vault', at: Date.now(), state: snapshot(), library: catalog() })], { type: 'application/json' });
export async function importFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {}
  if (data?.app !== 'ATV Vault' || !data.state) throw new Error('Ese archivo no es un respaldo de ATV Vault.');
  await apply(merge(snapshot(), data.state), async () => data.library);
}
