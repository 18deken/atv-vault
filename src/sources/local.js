// Carpetas del dispositivo. En Chrome y Edge se leen en su sitio; en Safari y Firefox se guarda una copia en la app.
import { AUDIO_EXT, isAudio, isCover } from '../lib/names.js';

export const canPickFolder = () => 'showDirectoryPicker' in window;
export const canUploadFolder = () => 'webkitdirectory' in HTMLInputElement.prototype;

const skip = (name) => name.startsWith('.') || name === '$RECYCLE.BIN' || name === 'System Volume Information';

export async function walkHandle(root, onCount) {
  const out = [];
  async function dir(h, path) {
    const songs = [];
    const lrc = new Map();
    let cover = null;
    for await (const e of h.values()) {
      if (skip(e.name)) continue;
      if (e.kind === 'directory') await dir(e, `${path}/${e.name}`);
      else if (isAudio(e.name)) songs.push(e);
      else if (/\.lrc$/i.test(e.name)) lrc.set(e.name.slice(0, -4).toLowerCase(), e);
      else if (isCover(e.name)) cover = e;
    }
    for (const e of songs) {
      out.push({ path: `${path}/${e.name}`, handle: e, lrc: lrc.get(e.name.replace(/\.[^.]+$/, '').toLowerCase()), cover });
    }
    onCount(out.length);
  }
  await dir(root, root.name);
  for (const e of out) {
    const f = await e.handle.getFile();
    e.size = f.size;
    e.mtime = f.lastModified;
  }
  return out;
}

export const access = (handle, ask) =>
  (ask ? handle.requestPermission({ mode: 'read' }) : handle.queryPermission({ mode: 'read' })).then((p) => p === 'granted');

export async function openHandle(root, path) {
  const parts = path.split('/').slice(1);
  const name = parts.pop();
  let dir = root;
  for (const p of parts) dir = await dir.getDirectoryHandle(p);
  return (await dir.getFileHandle(name)).getFile();
}

// Abre el selector del sistema. mode: 'folder' o 'files'. Resuelve con entradas listas para importar.
// El campo sigue en la página hasta el próximo uso: hay navegadores que avisan de cancelación y luego entregan archivos.
let input;
export function pickFiles(mode) {
  return new Promise((ok) => {
    input?.remove();
    input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (mode === 'folder') input.webkitdirectory = true;
    else input.accept = ['audio/*', '.lrc', ...AUDIO_EXT.map((e) => `.${e}`)].join(',');
    input.hidden = true;
    input.onchange = () => ok(fromFiles([...input.files]));
    document.body.append(input);
    input.click();
  });
}

export function fromFiles(files) {
  const pathOf = (f) => f.webkitRelativePath || `Archivos/${f.name}`;
  const lrc = new Map();
  const covers = new Map();
  for (const f of files) {
    const p = pathOf(f);
    if (/\.lrc$/i.test(f.name)) lrc.set(p.slice(0, -4).toLowerCase(), f);
    else if (isCover(f.name)) covers.set(p.slice(0, p.lastIndexOf('/')), f);
  }
  const entries = files
    .filter((f) => isAudio(f.name) && !pathOf(f).split('/').some(skip))
    .map((f) => {
      const path = pathOf(f);
      return {
        path,
        file: f,
        size: f.size,
        mtime: f.lastModified,
        lrc: lrc.get(path.replace(/\.[^.]+$/, '').toLowerCase()),
        cover: covers.get(path.slice(0, path.lastIndexOf('/'))),
      };
    });
  return { name: pathOf(files[0] || { name: '' }).split('/')[0], entries };
}
