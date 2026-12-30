// Catálogo público de Deezer, a través del marco aislado de public/deezer.html.
let frame;
let seq = 0;
const waiting = new Map();

function bridge() {
  frame ||= new Promise((ok, fail) => {
    const el = document.createElement('iframe');
    el.setAttribute('sandbox', 'allow-scripts');
    el.hidden = true;
    el.title = 'Consulta a Deezer';
    const timer = setTimeout(() => {
      el.remove();
      frame = null;
      fail(new Error('No se pudo abrir la consulta a Deezer.'));
    }, 10_000);
    addEventListener('message', (e) => {
      if (e.source !== el.contentWindow) return;
      if (e.data?.ready) {
        clearTimeout(timer);
        return ok(el);
      }
      waiting.get(e.data?.id)?.(e.data);
    });
    el.src = './deezer.html';
    document.body.append(el);
  });
  return frame;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let line = Promise.resolve();
// Las consultas van de una en una: Deezer admite unas 50 cada 5 segundos.
function get(path, params = {}) {
  const job = line.then(() => ask(path, params));
  line = job.then(
    () => pause(110),
    () => pause(110),
  );
  return job;
}
async function ask(path, params) {
  for (let attempt = 0; ; attempt++) {
    const el = await bridge();
    const id = ++seq;
    const m = await new Promise((ok) => {
      const timer = setTimeout(() => ok({ failed: true }), 12_000);
      waiting.set(id, (x) => (clearTimeout(timer), ok(x)));
      el.contentWindow.postMessage({ id, path: `${path}?${new URLSearchParams(params)}` }, '*');
    });
    waiting.delete(id);
    if (m.failed) throw new Error('Deezer no respondió. Revisa tu conexión e inténtalo de nuevo.');
    if (m.data?.error?.code === 4 && attempt < 3) {
      await pause(5000);
      continue;
    }
    if (m.data?.error) throw new Error('Deezer no pudo completar la búsqueda.');
    return m.data;
  }
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const num = (v) => (Number.isFinite(+v) && +v > 0 ? Math.round(+v) : 0);
const yearOf = (d) => num(text(d).slice(0, 4));
// Solo se aceptan portadas del servidor de imágenes de Deezer.
const cover = (a) => [a?.cover_xl, a?.cover_big, a?.cover_medium].find((u) => /^https:\/\/[a-z0-9-]+\.dzcdn\.net\//.test(u || '')) || '';
const quote = (s) => `"${s.replace(/"/g, ' ').trim()}"`;

const song = (x) => ({
  id: num(x.id),
  title: text(x.title),
  artist: text(x.artist?.name),
  album: text(x.album?.title),
  albumId: num(x.album?.id),
  duration: num(x.duration),
  cover: cover(x.album),
});
export async function searchSongs(title, artist, strict = false) {
  let r = artist ? await get('search', { q: `artist:${quote(artist)} track:${quote(title)}`, limit: 15 }) : null;
  if (!r?.data?.length && !strict) r = await get('search', { q: `${title} ${artist}`.trim(), limit: 15 });
  return (r?.data || []).map(song).filter((s) => s.id && s.title);
}
export async function searchAlbums(album, artist) {
  let r = artist ? await get('search/album', { q: `artist:${quote(artist)} album:${quote(album)}`, limit: 15 }) : null;
  if (!r?.data?.length) r = await get('search/album', { q: `${album} ${artist}`.trim(), limit: 15 });
  return (r?.data || [])
    .map((a) => ({ id: num(a.id), title: text(a.title), artist: text(a.artist?.name), count: num(a.nb_tracks), cover: cover(a) }))
    .filter((a) => a.id && a.title);
}

const albums = new Map();
function album(id) {
  if (!albums.has(id)) {
    const p = get(`album/${id}`).then((a) => ({
      album: text(a.title),
      albumArtist: text(a.artist?.name),
      year: yearOf(a.release_date),
      genre: text(a.genres?.data?.[0]?.name),
      cover: cover(a),
    }));
    albums.set(id, p);
    p.catch(() => albums.delete(id));
  }
  return albums.get(id);
}
// Todos los campos de una canción, listos para el editor.
export async function songDetails(s) {
  const [t, a] = await Promise.all([get(`track/${s.id}`), s.albumId ? album(s.albumId) : {}]);
  const names = (t.contributors || []).map((c) => text(c?.name)).filter(Boolean);
  return {
    title: s.title,
    artist: names.length > 1 ? [...new Set(names)].join(', ') : s.artist,
    album: a.album || s.album,
    albumArtist: a.albumArtist || s.artist,
    year: a.year || yearOf(t.release_date),
    genre: a.genre || '',
    trackNo: num(t.track_position),
    disc: num(t.disk_number) || 1,
    cover: a.cover || s.cover,
  };
}
export async function albumDetails(id) {
  const [a, l] = await Promise.all([album(id), get(`album/${id}/tracks`, { limit: 300 })]);
  return {
    ...a,
    tracks: (l.data || []).map((x) => ({
      title: text(x.title),
      artist: text(x.artist?.name),
      trackNo: num(x.track_position),
      disc: num(x.disk_number) || 1,
      duration: num(x.duration),
    })),
  };
}
