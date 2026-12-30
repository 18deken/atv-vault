import { useMemo, useState } from 'preact/hooks';
import { ChevronRight, FolderPlus, Heart, ListMusic, Pencil, Plus, Search as SearchIcon, Trash2 } from 'lucide-preact';
import * as lib from '../lib/library.js';
import * as pl from '../lib/player.js';
import { Actions, AlbumCard, Art, Empty, Logo, SongList, clock, go, href, route, swap } from './parts.jsx';
import { askName, confirmSheet } from './menus.jsx';
import { editAlbum } from './edit.jsx';
import { AddSource } from './sources.jsx';

const Shelf = ({ title, to, children }) => (
  <section class="shelf">
    <h2>
      {to ? (
        <a href={to}>
          {title} <ChevronRight size={20} />
        </a>
      ) : (
        title
      )}
    </h2>
    <div class="rail">{children}</div>
  </section>
);

export function Home() {
  const { tracks, history, recentAlbums, sources } = lib;
  if (!sources.value.length) return <Welcome />;
  const played = [];
  for (const h of history.value) {
    const t = tracks.value.get(h.id);
    const a = t && lib.albums.value.get(lib.albumKey(t));
    if (a && !played.includes(a)) played.push(a);
    if (played.length === 16) break;
  }
  const list = lib.songs.value;
  if (!list.length)
    return (
      <>
        <h1>Inicio</h1>
        <Empty title="Aún no hay canciones">
          <p>Las fuentes que conectaste no tienen audio compatible, o falta terminar de leerlas.</p>
          <a class="btn primary" href={href('fuentes')}>
            Ver fuentes
          </a>
        </Empty>
      </>
    );
  const favs = lib.byIds([...lib.favs.value]);
  return (
    <>
      <h1>Inicio</h1>
      <div class="mixes">
        <button class="mix all" onClick={() => pl.playList(list, 0, { mixed: true })}>
          <strong>Mezclar todo</strong>
          <span>{lib.count(list.length, 'canción', 'canciones')}</span>
        </button>
        <a class="mix favs" href={href('favoritas')}>
          <strong>Favoritas</strong>
          <span>{lib.count(favs.length, 'canción', 'canciones')}</span>
        </a>
      </div>
      {played.length > 0 && (
        <Shelf title="Escuchado hace poco">
          {played.map((a) => (
            <AlbumCard key={a.key} a={a} />
          ))}
        </Shelf>
      )}
      {recentAlbums.value.length > 0 && (
        <Shelf title="Añadido hace poco" to={href('albumes')}>
          {recentAlbums.value.slice(0, 20).map((a) => (
            <AlbumCard key={a.key} a={a} />
          ))}
        </Shelf>
      )}
      {lib.playlists.value.length > 0 && (
        <Shelf title="Tus playlists" to={href('playlists')}>
          {lib.playlists.value.map((p) => (
            <PlaylistCard key={p.id} p={p} />
          ))}
        </Shelf>
      )}
      <Shelf title="Artistas" to={href('artistas')}>
        {[...lib.artists.value.values()].slice(0, 20).map((a) => (
          <ArtistCard key={a.key} a={a} />
        ))}
      </Shelf>
    </>
  );
}

const Welcome = () => (
  <div class="welcome">
    <Logo class="welcome-logo" />
    <h1>Tu música, desde donde la guardes</h1>
    <p>Elige una carpeta de este dispositivo o conecta tu nube. Tus canciones se reproducen aquí y nunca pasan por un servidor nuestro.</p>
    <AddSource />
  </div>
);

const ArtistCard = ({ a }) => (
  <a class="card person" href={href('artista', a.key)}>
    <Art of={a.cover} seed={a.name} round />
    <span class="t">{a.name}</span>
  </a>
);
const PlaylistCard = ({ p }) => {
  const list = lib.byIds(p.ids);
  return (
    <a class="card" href={href('playlist', p.id)}>
      <Art of={list[0]} seed={p.name} />
      <span class="t">{p.name}</span>
      <span class="s">{lib.count(list.length, 'canción', 'canciones')}</span>
    </a>
  );
};

const LINKS = [
  ['playlists', 'Playlists'],
  ['artistas', 'Artistas'],
  ['albumes', 'Álbumes'],
  ['canciones', 'Canciones'],
  ['favoritas', 'Favoritas'],
];
export const Library = () => (
  <>
    <h1>Biblioteca</h1>
    <nav class="links">
      {LINKS.map(([to, label]) => (
        <a key={to} href={href(to)}>
          {label}
          <ChevronRight size={20} />
        </a>
      ))}
    </nav>
    {lib.recentAlbums.value.length > 0 && (
      <>
        <h2>Añadido hace poco</h2>
        <div class="grid">
          {lib.recentAlbums.value.slice(0, 30).map((a) => (
            <AlbumCard key={a.key} a={a} />
          ))}
        </div>
      </>
    )}
  </>
);

const SORTS = { titulo: 'Título', artista: 'Artista', reciente: 'Añadidas' };
export function Songs() {
  const [sort, setSort] = useState('titulo');
  const list = useMemo(() => {
    const l = lib.songs.value;
    if (sort === 'artista')
      return [...l].sort((a, b) => lib.cmp(a.artist, b.artist) || lib.cmp(a.album, b.album) || a.disc - b.disc || a.trackNo - b.trackNo);
    if (sort === 'reciente') return [...l].sort((a, b) => b.addedAt - a.addedAt);
    return l;
  }, [lib.songs.value, sort]);
  return (
    <>
      <div class="title-row">
        <h1>Canciones</h1>
        <label class="select">
          Ordenar por{' '}
          <select value={sort} onChange={(e) => setSort(e.currentTarget.value)}>
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {list.length ? (
        <>
          <Actions list={list} save={false} />
          <SongList list={list} />
        </>
      ) : (
        <Nothing />
      )}
    </>
  );
}
const Nothing = () => (
  <Empty title="Aquí aparecerá tu música">
    <p>Añade una carpeta o conecta tu nube para llenar la biblioteca.</p>
    <a class="btn primary" href={href('fuentes')}>
      <FolderPlus size={18} /> Añadir música
    </a>
  </Empty>
);

export const Albums = () => (
  <>
    <h1>Álbumes</h1>
    {lib.albums.value.size ? (
      <div class="grid">
        {[...lib.albums.value.values()].map((a) => (
          <AlbumCard key={a.key} a={a} />
        ))}
      </div>
    ) : (
      <Nothing />
    )}
  </>
);
export const Artists = () => (
  <>
    <h1>Artistas</h1>
    {lib.artists.value.size ? (
      <div class="grid">
        {[...lib.artists.value.values()].map((a) => (
          <ArtistCard key={a.key} a={a} />
        ))}
      </div>
    ) : (
      <Nothing />
    )}
  </>
);

const total = (list) => {
  const s = list.reduce((n, t) => n + (t.duration || 0), 0);
  if (!s) return '';
  const m = Math.round(s / 60);
  return m >= 60 ? `, ${Math.floor(m / 60)} h ${m % 60} min` : `, ${Math.max(1, m)} min`;
};

function Header({ cover, seed, title, sub, meta, list, extra, round }) {
  return (
    <header class="hero">
      <Art of={cover} seed={seed} round={round} />
      <div>
        <h1>{title}</h1>
        {sub}
        <p class="meta">{meta}</p>
        <div class="hero-actions">
          <Actions list={list} />
          {extra}
        </div>
      </div>
    </header>
  );
}

export function Album() {
  const a = lib.albums.value.get(route.value.id);
  if (!a) return <Gone />;
  const discs = [...new Set(a.tracks.map((t) => t.disc))];
  const info = [a.tracks[0].genre, a.year].filter(Boolean).join(', ');
  return (
    <>
      <Header
        cover={a.cover}
        seed={a.title}
        title={a.title}
        list={a.tracks}
        sub={
          a.artist === 'Varios artistas' ? (
            <p class="by">{a.artist}</p>
          ) : (
            <a class="by" href={href('artista', lib.fold(lib.artistName(a.tracks[0])))}>
              {a.artist || 'Artista desconocido'}
            </a>
          )
        }
        meta={info}
        extra={
          <button class="btn round" aria-label="Editar álbum" title="Editar álbum" onClick={() => editAlbum(a)}>
            <Pencil size={18} />
          </button>
        }
      />
      {discs.map((d) => (
        <section key={d}>
          {discs.length > 1 && <h2>Disco {d}</h2>}
          <SongList list={a.tracks.filter((t) => t.disc === d)} numbered />
        </section>
      ))}
      <p class="foot">
        {lib.count(a.tracks.length, 'canción', 'canciones')}
        {total(a.tracks)}
      </p>
    </>
  );
}
const Gone = () => (
  <Empty title="Esto ya no está en tu biblioteca">
    <button class="btn" onClick={() => go('biblioteca')}>
      Ir a la biblioteca
    </button>
  </Empty>
);

export function Artist() {
  const a = lib.artists.value.get(route.value.id);
  if (!a) return <Gone />;
  const own = [...lib.albums.value.values()]
    .filter((x) => x.tracks.some((t) => lib.fold(lib.artistName(t)) === a.key))
    .sort((x, y) => y.year - x.year);
  const list = [...a.tracks].sort((x, y) => lib.cmp(x.title, y.title));
  return (
    <>
      <Header round cover={a.cover} seed={a.name} title={a.name} list={list} meta={lib.count(list.length, 'canción', 'canciones') + total(list)} />
      {own.length > 0 && (
        <Shelf title="Álbumes">
          {own.map((x) => (
            <AlbumCard key={x.key} a={x} />
          ))}
        </Shelf>
      )}
      <h2>Canciones</h2>
      <SongList list={list} />
    </>
  );
}

export const Playlists = () => (
  <>
    <div class="title-row">
      <h1>Playlists</h1>
      <button class="btn" onClick={newPlaylist}>
        <Plus size={18} /> Nueva playlist
      </button>
    </div>
    {lib.playlists.value.length ? (
      <div class="grid">
        {lib.playlists.value.map((p) => (
          <PlaylistCard key={p.id} p={p} />
        ))}
      </div>
    ) : (
      <Empty title="Crea tu primera playlist">
        <p>Después añade canciones desde el menú de cada una.</p>
      </Empty>
    )}
  </>
);
export const newPlaylist = () => askName('Nueva playlist', '', 'Crear playlist', async (n) => go('playlist', (await lib.createPlaylist(n)).id));

export function Playlist() {
  const p = lib.playlists.value.find((x) => x.id === route.value.id);
  if (!p) return <Gone />;
  const list = lib.byIds(p.ids);
  return (
    <>
      <Header
        cover={list[0]}
        seed={p.name}
        title={p.name}
        list={list}
        meta={lib.count(list.length, 'canción', 'canciones') + total(list)}
        extra={
          <>
            <button
              class="btn round"
              aria-label="Cambiar nombre"
              onClick={() => askName('Cambiar nombre', p.name, 'Guardar nombre', (n) => lib.renamePlaylist(p, n))}
            >
              <Pencil size={18} />
            </button>
            <button
              class="btn round"
              aria-label="Eliminar playlist"
              onClick={() =>
                confirmSheet(
                  `¿Eliminar ${p.name}?`,
                  'Las canciones siguen en tu biblioteca.',
                  'Eliminar playlist',
                  async () => (await lib.deletePlaylist(p), swap('playlists')),
                )
              }
            >
              <Trash2 size={18} />
            </button>
          </>
        }
      />
      {p.pending?.length > 0 && (
        <p class="note">
          {lib.count(p.pending.length, 'canción de esta playlist no está', 'canciones de esta playlist no están')} en este dispositivo. Aparecerán al
          conectar o importar su música.
        </p>
      )}
      {list.length ? (
        <SongList list={list} playlist={p} />
      ) : (
        <Empty title="Esta playlist está vacía">
          <p>Abre el menú de una canción y elige Añadir a una playlist.</p>
        </Empty>
      )}
    </>
  );
}

export function Favorites() {
  const list = lib.byIds([...lib.favs.value].reverse());
  return (
    <>
      <h1>Favoritas</h1>
      {list.length ? (
        <>
          <Actions list={list} />
          <SongList list={list} />
        </>
      ) : (
        <Empty title="Aún no tienes favoritas">
          <p>Toca el corazón mientras suena una canción para guardarla aquí.</p>
        </Empty>
      )}
    </>
  );
}

export function Search() {
  const [q, setQ] = useState('');
  const r = useMemo(() => (q.trim() ? lib.search(q) : null), [q, lib.tracks.value]);
  const none = r && !r.songs.length && !r.albums.length && !r.artists.length;
  return (
    <>
      <h1>Buscar</h1>
      <label class="search">
        <SearchIcon size={20} />
        <input
          type="search"
          autofocus
          placeholder="Canciones, artistas o álbumes"
          aria-label="Buscar en tu biblioteca"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
      </label>
      {none && (
        <Empty title={`Nada coincide con “${q.trim()}”`}>
          <p>Revisa la ortografía o busca por otra palabra.</p>
        </Empty>
      )}
      {r?.artists.length > 0 && (
        <Shelf title="Artistas">
          {r.artists.slice(0, 12).map((a) => (
            <ArtistCard key={a.key} a={a} />
          ))}
        </Shelf>
      )}
      {r?.albums.length > 0 && (
        <Shelf title="Álbumes">
          {r.albums.slice(0, 20).map((a) => (
            <AlbumCard key={a.key} a={a} />
          ))}
        </Shelf>
      )}
      {r?.songs.length > 0 && (
        <>
          <h2>Canciones</h2>
          <SongList list={r.songs} />
        </>
      )}
    </>
  );
}
