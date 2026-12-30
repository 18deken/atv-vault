// Una canción tiene un identificador distinto en cada dispositivo. Esta referencia permite reconocerla en todos.
import { fold } from './match.js';

const meta = (title, artist, album) => `m|${fold(title || '')}|${fold(artist || '')}|${fold(album || '')}`;
const metaOf = (r) => meta(r.t, r.a, r.l);

// Se usan las etiquetas originales: editar una canción no rompe sus playlists en otros dispositivos.
export function refOf(track, source) {
  const t = { ...track, ...track.orig };
  const k = source?.accountId && t.remoteId ? `${source.type}|${source.accountId}|${t.remoteId}` : meta(t.title, t.artist, t.album);
  return { k, t: t.title, a: t.artist, l: t.album };
}
export function finder(tracks, sources) {
  const src = new Map(sources.map((s) => [s.id, s]));
  const exact = new Map();
  const similar = new Map();
  for (const t of tracks.values()) if (t.orig) similar.set(meta(t.title, t.artist, t.album), t.id);
  for (const t of tracks.values()) {
    const r = refOf(t, src.get(t.sourceId));
    exact.set(r.k, t.id);
    similar.set(metaOf(r), t.id);
  }
  return (r) => exact.get(r.k) ?? similar.get(metaOf(r));
}

// Una playlist guarda las canciones que están aquí en ids y las que faltan en pending, con su posición.
export function split(items, find) {
  const ids = [];
  const pending = [];
  items.forEach((r, i) => {
    const id = find(r);
    if (!id) pending.push({ i, r });
    else if (!ids.includes(id)) ids.push(id);
  });
  return { ids, pending };
}
export function join(ids, pending = [], ref) {
  const items = ids.map(ref).filter(Boolean);
  for (const p of [...pending].sort((a, b) => a.i - b.i)) items.splice(Math.min(p.i, items.length), 0, p.r);
  return items;
}
