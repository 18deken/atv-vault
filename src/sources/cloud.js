// Google Drive, Dropbox y OneDrive. Cada uno ofrece: account, folders (para elegir), walk (listar) y read (leer).
import { api } from './oauth.js';
import { isAudio } from '../lib/names.js';

const enc = encodeURIComponent;
const rangeHeader = (r) => (r ? { Range: `bytes=${r[0]}-${r[1] - 1}` } : {});

// Recorre carpetas con varias peticiones a la vez.
async function walkTree(roots, children, onCount) {
  const files = [];
  const visited = new Set();
  let level = roots.map((r) => ({ id: r.id, path: r.name }));
  while (level.length) {
    const next = [];
    for (let i = 0; i < level.length; i += 4) {
      await Promise.all(
        level.slice(i, i + 4).map(async (dir) => {
          if (visited.has(dir.id)) return;
          visited.add(dir.id);
          for (const c of await children(dir.id)) {
            const path = `${dir.path}/${c.name}`;
            if (c.folder) next.push({ id: c.id, path });
            else if (isAudio(c.name)) files.push({ remoteId: c.id, path, size: c.size, mtime: c.mtime });
          }
          onCount(files.length);
        }),
      );
    }
    level = next;
  }
  return files;
}

const DRIVE = 'https://www.googleapis.com/drive/v3';
async function driveQuery(s, save, q) {
  const out = [];
  let page = '';
  do {
    const r = await api(
      s,
      save,
      `${DRIVE}/files?q=${enc(q)}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&orderBy=name_natural&fields=${enc('nextPageToken,files(id,name,mimeType,size,modifiedTime)')}${page && `&pageToken=${enc(page)}`}`,
    );
    const j = await r.json();
    for (const f of j.files)
      out.push({
        id: f.id,
        name: f.name,
        folder: f.mimeType === 'application/vnd.google-apps.folder',
        size: Number(f.size) || 0,
        mtime: Date.parse(f.modifiedTime),
      });
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

const drive = {
  async account(s, save) {
    const { user } = await (await api(s, save, `${DRIVE}/about?fields=user(emailAddress,permissionId)`)).json();
    return { id: user.permissionId, label: user.emailAddress };
  },
  async folders(s, save, id) {
    if (!id)
      return [
        { id: 'root', name: 'Mi unidad' },
        { id: 'shared', name: 'Compartido conmigo', pick: false },
      ];
    const only = "mimeType='application/vnd.google-apps.folder' and trashed=false";
    return driveQuery(s, save, id === 'shared' ? `sharedWithMe and ${only}` : `'${id}' in parents and ${only}`);
  },
  walk: (s, save, onCount) => walkTree(s.folders, (id) => driveQuery(s, save, `'${id}' in parents and trashed=false`), onCount),
  read: (s, save, t, range) => api(s, save, `${DRIVE}/files/${enc(t.remoteId)}?alt=media&supportsAllDrives=true`, { headers: rangeHeader(range) }),
};

const dbx = (s, save, path, body) =>
  api(s, save, `https://api.dropboxapi.com/2/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json());
async function dbxList(s, save, path, recursive, onPage = () => {}) {
  let j = await dbx(s, save, 'files/list_folder', { path, recursive, limit: 2000 });
  const out = [...j.entries];
  while (j.has_more) {
    onPage(out);
    j = await dbx(s, save, 'files/list_folder/continue', { cursor: j.cursor });
    out.push(...j.entries);
  }
  return out;
}

const dropbox = {
  async account(s, save) {
    const j = await api(s, save, 'https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST' }).then((r) => r.json());
    return { id: j.account_id, label: j.email };
  },
  async folders(s, save, id) {
    if (id === undefined) return [{ id: '', name: 'Dropbox' }];
    return (await dbxList(s, save, id, false))
      .filter((e) => e['.tag'] === 'folder')
      .map((e) => ({ id: e.path_lower, name: e.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  async walk(s, save, onCount) {
    const byId = new Map();
    for (const f of s.folders) {
      for (const e of await dbxList(s, save, f.id, true, (l) => onCount(byId.size + l.length))) {
        if (e['.tag'] === 'file' && isAudio(e.name))
          byId.set(e.id, { remoteId: e.id, path: e.path_display.replace(/^\//, ''), size: e.size, mtime: Date.parse(e.server_modified) });
      }
      onCount(byId.size);
    }
    return [...byId.values()];
  },
  read: (s, save, t, range) =>
    api(s, save, 'https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: { 'Dropbox-API-Arg': JSON.stringify({ path: t.remoteId }), ...rangeHeader(range) },
    }),
};

const GRAPH = 'https://graph.microsoft.com/v1.0/me/drive';
async function graphList(s, save, id) {
  const out = [];
  let url = `${GRAPH}/${id === 'root' ? 'root' : `items/${enc(id)}`}/children?$top=200&$select=id,name,size,lastModifiedDateTime,folder,file`;
  while (url) {
    const j = await (await api(s, save, url)).json();
    for (const e of j.value) out.push({ id: e.id, name: e.name, folder: !!e.folder, size: e.size, mtime: Date.parse(e.lastModifiedDateTime) });
    url = j['@odata.nextLink'];
  }
  return out;
}
const links = new Map();
const onedrive = {
  async account(s, save) {
    const j = await (await api(s, save, GRAPH)).json();
    return { id: j.id, label: j.owner?.user?.email || j.owner?.user?.displayName || 'OneDrive' };
  },
  async folders(s, save, id) {
    if (!id) return [{ id: 'root', name: 'OneDrive' }];
    return (await graphList(s, save, id)).filter((e) => e.folder);
  },
  walk: (s, save, onCount) => walkTree(s.folders, (id) => graphList(s, save, id), onCount),
  async read(s, save, t, range) {
    let link = links.get(t.remoteId);
    if (!link || link.until < Date.now()) {
      const j = await (await api(s, save, `${GRAPH}/items/${enc(t.remoteId)}`)).json();
      link = { url: j['@microsoft.graph.downloadUrl'], until: Date.now() + 20 * 60_000 };
      links.set(t.remoteId, link);
    }
    const r = await fetch(link.url, { headers: rangeHeader(range) });
    if (!r.ok) throw new Error(`OneDrive respondió con un error (${r.status}).`);
    return r;
  },
};

export const CLOUDS = { drive, dropbox, onedrive };
