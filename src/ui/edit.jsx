import { useState } from 'preact/hooks';
import { Image as ImageIcon, RefreshCw, RotateCcw, Search } from 'lucide-preact';
import * as lib from '../lib/library.js';
import * as dz from '../lib/deezer.js';
import { cleanTitle, mainArtist, pairAlbum } from '../lib/match.js';
import { saveArt } from '../lib/tags.js';
import { Art, attempt, clock, route, swap } from './parts.jsx';
import { SheetHead, closeSheet, show } from './menus.jsx';

const NUMBERS = ['year', 'trackNo', 'disc'];
const LABEL = {
  title: 'Título',
  artist: 'Artista',
  album: 'Álbum',
  albumArtist: 'Artista del álbum',
  genre: 'Género',
  year: 'Año',
  trackNo: 'Pista',
  disc: 'Disco',
};
const NOTE = 'Los cambios se guardan en ATV Vault y en tu respaldo. Tus archivos originales no se modifican.';

export const editSong = (t) => show(() => <SongEditor key={t.id} t={lib.tracks.value.get(t.id) || t} />);
export const editAlbum = (a) => show(() => <AlbumEditor key={a.key} a={a} />);

function pickImage(done) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () =>
    attempt(
      saveArt(input.files[0]).then((id) => {
        if (!id) throw new Error('No se pudo abrir esa imagen.');
        done({ artId: id });
      }),
    );
  input.click();
}

const Field = ({ name, v, set, was, size = '', hint }) => (
  <label class={`field ${size} ${v[name] !== was[name] ? 'changed' : ''}`}>
    {LABEL[name]}
    <input
      value={v[name]}
      placeholder={hint}
      inputMode={NUMBERS.includes(name) ? 'numeric' : undefined}
      maxLength={300}
      onInput={(e) => set({ ...v, [name]: e.currentTarget.value })}
    />
  </label>
);
function CoverEdit({ of: t, cover, seed, onPick, onSearch, busy }) {
  const shown = cover ? { ...t, artId: cover.artId || '', coverUrl: cover.cover || '' } : t;
  return (
    <div class="cover-edit">
      <Art of={shown} seed={seed} />
      <div>
        <button type="button" class="btn primary" disabled={busy} onClick={onSearch}>
          <Search size={18} /> {busy ? 'Buscando…' : 'Buscar en Deezer'}
        </button>
        <button type="button" class="btn" onClick={() => pickImage(onPick)}>
          <ImageIcon size={18} /> Elegir portada
        </button>
      </div>
    </div>
  );
}
const changed = (v, was) => {
  const out = {};
  for (const f of Object.keys(was)) {
    if (v[f] === was[f]) continue;
    out[f] = NUMBERS.includes(f) ? Math.max(0, parseInt(v[f], 10) || 0) : v[f].trim();
  }
  if (out.disc === 0) out.disc = 1;
  return out;
};
const toForm = (x, fields) => Object.fromEntries(fields.map((f) => [f, x[f] ? String(x[f]) : '']));

// Resultados de Deezer. Permite corregir la búsqueda cuando lo que trae el archivo no sirve.
function Results({ title, first, second, labels, find, render, onUse, onBack }) {
  const [q, setQ] = useState([first, second]);
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const [started, setStarted] = useState(false);
  const run = async (a, b) => {
    setList(null);
    setMsg('Buscando en Deezer…');
    try {
      const r = await find(a.trim(), b.trim());
      setList(r);
      setMsg(r.length ? '' : 'Nada coincide. Cambia el texto y busca de nuevo.');
    } catch (e) {
      setMsg(e.message);
    }
  };
  if (!started) {
    setStarted(true);
    run(first, second);
  }
  const use = async (h) => {
    setMsg('Leyendo los datos…');
    try {
      await onUse(h);
    } catch (e) {
      setMsg(e.message);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setQ([f.get('a'), f.get('b')]);
        run(f.get('a'), f.get('b'));
      }}
    >
      <SheetHead title={title} onBack={onBack} />
      <div class="fields">
        <label class="field half">
          {labels[0]}
          <input name="a" required defaultValue={q[0]} />
        </label>
        <label class="field half">
          {labels[1]}
          <input name="b" defaultValue={q[1]} />
        </label>
      </div>
      <button class="btn wide">Buscar</button>
      {msg && (
        <p class="note" role="status">
          {msg}
        </p>
      )}
      {list?.map((h) => (
        <button type="button" class="item hit" key={h.id} onClick={() => use(h)}>
          <Art of={{ coverUrl: h.cover }} seed={h.title} />
          {render(h)}
        </button>
      ))}
      {list?.length > 0 && <p class="note small">Datos de Deezer. Nada cambia hasta que guardes.</p>}
    </form>
  );
}
const Names = ({ t, lines }) => (
  <span class="names">
    <span class="t">{t}</span>
    {lines.filter(Boolean).map((l) => (
      <span class="s" key={l}>
        {l}
      </span>
    ))}
  </span>
);

function SongEditor({ t }) {
  const [was] = useState(() => toForm(t, lib.FIELDS));
  const [v, set] = useState(was);
  const [cover, setCover] = useState(null);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  if (searching)
    return (
      <Results
        title="Buscar en Deezer"
        labels={['Título', 'Artista']}
        first={cleanTitle(v.title || t.title)}
        second={mainArtist(v.artist)}
        find={async (a, b) => {
          const r = await dz.searchSongs(a, b);
          return t.duration ? r.sort((x, y) => (Math.abs(x.duration - t.duration) > 4) - (Math.abs(y.duration - t.duration) > 4)) : r;
        }}
        render={(h) => <Names t={h.title} lines={[[h.artist, h.album].filter(Boolean).join(', '), clock(h.duration)]} />}
        onUse={async (h) => {
          const d = await dz.songDetails(h);
          const f = toForm(d, lib.FIELDS);
          // Un dato que Deezer no tiene no borra el que ya estaba.
          set(Object.fromEntries(lib.FIELDS.map((k) => [k, f[k] || v[k]])));
          if (d.cover) {
            setCover({ cover: d.cover });
            lib.keepCover(d.cover);
          }
          setSearching(false);
        }}
        onBack={() => setSearching(false)}
      />
    );
  const c = { ...changed(v, was), ...cover };
  const reread = async () => {
    const n = await lib.rereadTags([t], t.title);
    const now = lib.tracks.value.get(t.id);
    if (now?.unread) throw new Error('No se pudo leer el archivo. Revisa que su fuente esté conectada.');
    closeSheet();
    lib.say(n ? 'Se actualizaron las etiquetas del archivo.' : 'El archivo no trae más etiquetas que las que ya ves.');
  };
  const save = async () => {
    const before = route.value;
    const key = lib.albumKey(t);
    await lib.editTracks([{ t, changes: c }]);
    closeSheet();
    lib.say('Información guardada.');
    // Si la vista abierta era un álbum que cambió de nombre, se sigue a la canción.
    if (before.name === 'album' && before.id === key && !lib.albums.value.has(key)) swap('album', lib.albumKey(lib.tracks.value.get(t.id)));
  };
  return (
    <form onSubmit={(e) => (e.preventDefault(), setSaving(true), attempt(save()).then(() => setSaving(false)))}>
      <SheetHead title="Editar información" />
      <CoverEdit of={t} cover={cover} seed={v.album || v.title} onPick={setCover} onSearch={() => setSearching(true)} />
      <div class="fields">
        {['title', 'artist', 'album', 'albumArtist', 'genre'].map((f) => (
          <Field key={f} name={f} {...{ v, set, was }} />
        ))}
        {['year', 'trackNo', 'disc'].map((f) => (
          <Field key={f} name={f} size="third" {...{ v, set, was }} />
        ))}
      </div>
      <button class="btn primary wide" disabled={saving || !v.title.trim() || !Object.keys(c).length}>
        {saving ? 'Guardando…' : 'Guardar'}
      </button>
      <p class="note small">{NOTE}</p>
      {lib.sourceOf(t)?.type !== 'subsonic' && (
        <button type="button" class="item" disabled={saving} onClick={() => (setSaving(true), attempt(reread()).then(() => setSaving(false)))}>
          <RefreshCw size={20} /> {saving ? 'Leyendo…' : 'Volver a leer el archivo'}
        </button>
      )}
      {t.edits && (
        <button
          type="button"
          class="item"
          onClick={() => attempt(lib.restoreTags([t]).then(() => (closeSheet(), lib.say('Se restauraron las etiquetas del archivo.'))))}
        >
          <RotateCcw size={20} /> Restaurar las etiquetas del archivo
        </button>
      )}
    </form>
  );
}

const SHARED = ['album', 'albumArtist', 'genre', 'year'];
function AlbumEditor({ a }) {
  const mixed = SHARED.filter((f) => new Set(a.tracks.map((t) => t[f] || '')).size > 1);
  const [was] = useState(() => toForm(Object.fromEntries(SHARED.map((f) => [f, mixed.includes(f) ? '' : a.tracks[0][f]])), SHARED));
  const [v, set] = useState(was);
  const [cover, setCover] = useState(null);
  const [pairs, setPairs] = useState(null);
  const [titles, setTitles] = useState(true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  if (searching)
    return (
      <Results
        title="Buscar álbum en Deezer"
        labels={['Álbum', 'Artista']}
        first={cleanTitle(v.album || a.title)}
        second={v.albumArtist || (a.artist === 'Varios artistas' ? '' : mainArtist(a.artist))}
        find={dz.searchAlbums}
        render={(h) => <Names t={h.title} lines={[h.artist, h.count ? lib.count(h.count, 'canción', 'canciones') : '']} />}
        onUse={async (h) => {
          const d = await dz.albumDetails(h.id);
          const f = toForm(d, SHARED);
          set(Object.fromEntries(SHARED.map((k) => [k, f[k] || v[k]])));
          if (d.cover) {
            setCover({ cover: d.cover });
            lib.keepCover(d.cover);
          }
          setPairs(pairAlbum(a.tracks, d.tracks));
          setSearching(false);
        }}
        onBack={() => setSearching(false)}
      />
    );
  const shared = { ...changed(v, was), ...cover };
  const list = a.tracks
    .map((t) => {
      const m = titles && pairs?.get(t.id);
      const own = {};
      if (m) for (const f of ['title', 'artist', 'trackNo', 'disc']) if (m[f] && m[f] !== t[f] && (f !== 'artist' || !t.artist)) own[f] = m[f];
      return { t, changes: { ...shared, ...own } };
    })
    .filter((x) => Object.keys(x.changes).length);
  const save = async () => {
    await lib.editTracks(list);
    closeSheet();
    lib.say(`Se actualizaron ${lib.count(list.length, 'canción', 'canciones')}.`);
    if (route.value.name === 'album') swap('album', lib.albumKey(lib.tracks.value.get(a.tracks[0].id)));
  };
  const some = a.tracks.some((t) => t.edits);
  return (
    <form onSubmit={(e) => (e.preventDefault(), setSaving(true), attempt(save()).then(() => setSaving(false)))}>
      <SheetHead title="Editar álbum" />
      <CoverEdit of={a.cover} cover={cover} seed={v.album || a.title} onPick={setCover} onSearch={() => setSearching(true)} />
      <div class="fields">
        {SHARED.map((f) => (
          <Field
            key={f}
            name={f}
            size={f === 'genre' || f === 'year' ? 'half' : ''}
            hint={mixed.includes(f) ? 'Varios valores' : ''}
            {...{ v, set, was }}
          />
        ))}
      </div>
      {pairs && (
        <label class="check">
          <input type="checkbox" checked={titles && pairs.size > 0} disabled={!pairs.size} onChange={(e) => setTitles(e.currentTarget.checked)} />
          {pairs.size
            ? `Corregir también título y número de ${pairs.size} de ${lib.count(a.tracks.length, 'canción', 'canciones')}`
            : 'Ninguna canción coincide con ese álbum: solo cambian los datos de arriba'}
        </label>
      )}
      <button class="btn primary wide" disabled={saving || !list.length || (!v.album.trim() && !mixed.includes('album'))}>
        {saving ? 'Guardando…' : `Guardar en ${lib.count(a.tracks.length, 'canción', 'canciones')}`}
      </button>
      <p class="note small">{NOTE}</p>
      {some && (
        <button
          type="button"
          class="item"
          onClick={() =>
            attempt(
              lib.restoreTags(a.tracks).then(() => {
                closeSheet();
                lib.say('Se restauraron las etiquetas de los archivos.');
                if (route.value.name === 'album') swap('album', lib.albumKey(lib.tracks.value.get(a.tracks[0].id)));
              }),
            )
          }
        >
          <RotateCcw size={20} /> Restaurar las etiquetas de los archivos
        </button>
      )}
    </form>
  );
}
