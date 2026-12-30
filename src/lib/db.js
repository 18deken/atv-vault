// Envoltura mínima de IndexedDB.
const STORES = { tracks: 'id', sources: 'id', playlists: 'id', art: 'id', lyrics: 'id', blobs: 'id', blobMeta: 'id', kv: 'id' };
let opening;

function open() {
  opening ||= new Promise((ok, fail) => {
    const r = indexedDB.open('atv-vault', 1);
    r.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) r.result.createObjectStore(name, { keyPath });
    };
    r.onsuccess = () => {
      r.result.onclose = () => (opening = null);
      ok(r.result);
    };
    r.onerror = () => {
      opening = null;
      fail(r.error);
    };
  });
  return opening;
}

async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(stores, mode);
    const req = fn((s) => tx.objectStore(s));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => fail(tx.error || new Error('No se pudo guardar'));
  });
}

export const get = (s, id) => run([s], 'readonly', (o) => o(s).get(id));
export const all = (s) => run([s], 'readonly', (o) => o(s).getAll());
export const put = (s, ...rows) => run([s], 'readwrite', (o) => void rows.forEach((r) => o(s).put(r)));
export const del = (s, ...ids) => run([s], 'readwrite', (o) => void ids.forEach((i) => o(s).delete(i)));
export const putBlob = (id, blob, meta) =>
  run(['blobs', 'blobMeta'], 'readwrite', (o) => {
    o('blobs').put({ id, blob });
    o('blobMeta').put({ id, ...meta });
  });
export const delBlobs = (ids) =>
  run(['blobs', 'blobMeta'], 'readwrite', (o) => {
    for (const id of ids) {
      o('blobs').delete(id);
      o('blobMeta').delete(id);
    }
  });
export const getKV = async (id, fallback) => (await get('kv', id))?.value ?? fallback;
export const setKV = (id, value) => put('kv', { id, value });
