import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CheckCircle2, ChevronLeft, CloudDownload, Ellipsis, Heart, Play, Shuffle } from 'lucide-preact';
import { WORDMARK, GRADIENTS, MARK } from './logo.js';
import * as lib from '../lib/library.js';
import * as pl from '../lib/player.js';
import { openTrackMenu } from './menus.jsx';

// Cada logo usa sus propios identificadores: si comparten degradado y uno está oculto, el otro sale sin color.
let logos = 0;
export function Logo(p) {
  const [n] = useState(() => ++logos);
  const own = (svg) => ({ __html: svg.replace(/id="([gh])"/g, `id="$1${n}"`).replace(/url\(#([gh])\)/g, `url(#$1${n})`) });
  return (
    <svg viewBox="0 0 1172 528" role="img" aria-label="ATV Vault" {...p}>
      <defs dangerouslySetInnerHTML={own(GRADIENTS)} />
      <path fill="currentColor" fill-rule="evenodd" d={WORDMARK} />
      <g dangerouslySetInnerHTML={own(MARK)} />
    </svg>
  );
}

export const route = signal(parse());
function parse() {
  const [name = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  let id = '';
  try {
    id = decodeURIComponent(rest.join('/'));
  } catch {}
  return { name: name || 'inicio', id };
}
// Cada entrada del historial guarda su número y de dónde vino. Así el botón Volver sabe si hay a dónde regresar
// dentro de la app, también en iPhone, donde la app instalada no tiene barra del navegador.
const NAMES = {
  inicio: 'Inicio',
  biblioteca: 'Biblioteca',
  fuentes: 'Fuentes',
  buscar: 'Buscar',
  canciones: 'Canciones',
  albumes: 'Álbumes',
  artistas: 'Artistas',
  playlists: 'Playlists',
  favoritas: 'Favoritas',
  album: 'Álbum',
  artista: 'Artista',
  playlist: 'Playlist',
};
const PARENT = {
  album: 'albumes',
  artista: 'artistas',
  playlist: 'playlists',
  canciones: 'biblioteca',
  albumes: 'biblioteca',
  artistas: 'biblioteca',
  playlists: 'biblioteca',
  favoritas: 'biblioteca',
};
const place = signal(history.state?.i >= 0 ? history.state : { i: 0, from: '' });
let replacing = false;
history.replaceState(place.value, '');
addEventListener('hashchange', () => {
  if (!(history.state?.i >= 0)) history.replaceState(replacing ? place.value : { i: place.value.i + 1, from: route.value.name }, '');
  replacing = false;
  place.value = history.state;
  route.value = parse();
});
export const go = (name, id) => (location.hash = href(name, id));
// Cambia de pantalla sin dejar la anterior en el historial, por ejemplo cuando ya no existe.
export function swap(name, id) {
  if (location.hash === href(name, id)) return;
  replacing = true;
  location.replace(href(name, id));
}
export function BackBar() {
  const parent = PARENT[route.value.name];
  if (!parent) return null;
  const inside = place.value.i > 0;
  const to = inside ? place.value.from : parent;
  return (
    <nav class="backbar" aria-label="Volver">
      <button onClick={() => (inside ? history.back() : swap(parent))}>
        <ChevronLeft size={26} /> {NAMES[to] || 'Volver'}
      </button>
    </nav>
  );
}
export const href = (name, id) => `#/${name}${id ? `/${encodeURIComponent(id)}` : ''}`;

export const clock = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
export const attempt = (p) => Promise.resolve(p).catch((e) => lib.say(e.message || 'Algo falló. Inténtalo de nuevo.'));

// Portada de reserva: la barra y el punto del logo, con color y giro propios de cada álbum.
const TINTS = [
  ['#2b0a4f', '#a62bf9', '#f3a6ff'],
  ['#e552ff', '#4a0a78', '#fff'],
  ['#10203f', '#4c7dff', '#ffd4fb'],
  ['#ff8fb4', '#7a0f45', '#fff3d6'],
  ['#0d3b38', '#35c9a5', '#e9d7ff'],
  ['#f0b84a', '#6a2208', '#fff'],
];
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function Art({ of: t, seed, class: cls = '', round }) {
  const [url, setUrl] = useState('');
  const id = t?.artId || t?.coverUrl || t?.coverId;
  useEffect(() => {
    let live = true;
    setUrl('');
    if (id) lib.artUrl(t).then((u) => live && setUrl(u));
    return () => (live = false);
  }, [id]);
  const h = hash(seed || t?.album || t?.title || '');
  const [bg, bar, dot] = TINTS[h % TINTS.length];
  return (
    <span class={`art ${round ? 'round' : ''} ${cls}`} style={{ background: url ? undefined : bg }}>
      {url ? (
        <img src={url} alt="" loading="lazy" onError={() => setUrl('')} />
      ) : (
        !id && (
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <g transform={`rotate(${((h >> 4) % 4) * 90} 50 50)`}>
              <path d="M28 27L55 73" stroke={bar} stroke-width="23" stroke-linecap="round" />
              <circle cx="74" cy="29" r="13.5" fill={dot} />
            </g>
          </svg>
        )
      )}
    </span>
  );
}

export const Beat = ({ on }) => (
  <svg class={`beat ${on ? 'on' : ''}`} viewBox="0 0 24 24" aria-label={on ? 'Sonando' : 'En pausa'}>
    <path d="M7 6.500L12.500 17.500" stroke="currentColor" stroke-width="5" stroke-linecap="round" />
    <circle cx="18" cy="7" r="3" fill="currentColor" />
  </svg>
);

const ROW = 58;
export function SongList({ list, numbered, playlist, limit }) {
  const ref = useRef();
  const [range, setRange] = useState([0, 40]);
  const shown = limit ? list.slice(0, limit) : list;
  useLayoutEffect(() => {
    const scroller = document.getElementById('main');
    const update = () => {
      if (!ref.current) return;
      const top = scroller.getBoundingClientRect().top - ref.current.getBoundingClientRect().top;
      const a = Math.max(0, Math.floor(top / ROW) - 12);
      const b = Math.ceil((top + scroller.clientHeight) / ROW) + 12;
      setRange((r) => (r[0] === a && r[1] === b ? r : [a, b]));
    };
    update();
    scroller.addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    return () => {
      scroller.removeEventListener('scroll', update);
      removeEventListener('resize', update);
    };
  }, [shown.length]);
  return (
    <ul class="songs" ref={ref} style={{ height: `${shown.length * ROW}px` }}>
      {shown.slice(range[0], range[1]).map((t, k) => {
        const i = range[0] + k;
        return (
          <SongRow
            key={t.id}
            t={t}
            y={i * ROW}
            n={numbered && t.trackNo}
            numbered={numbered}
            onPlay={() => pl.playList(list, i, { mixed: false })}
            playlist={playlist}
          />
        );
      })}
    </ul>
  );
}

function SongRow({ t, y, n, numbered, onPlay, playlist }) {
  const active = pl.current.value?.id === t.id;
  const off = lib.offline.value.get(t.id);
  return (
    <li
      class={`song ${active ? 'active' : ''}`}
      style={{ transform: `translateY(${y}px)` }}
      onContextMenu={(e) => (e.preventDefault(), openTrackMenu(t, playlist))}
    >
      <button class="song-main" onClick={() => (active ? pl.toggle() : onPlay())}>
        <span class="lead">
          {numbered ? <span class="num">{n || ''}</span> : <Art of={t} />}
          {active && (
            <span class="lead-beat">
              <Beat on={pl.playing.value} />
            </span>
          )}
        </span>
        <span class="names">
          <span class="t">{t.title}</span>
          <span class="s">{t.artist || 'Artista desconocido'}</span>
        </span>
        {!numbered && <span class="album">{t.album}</span>}
      </button>
      {off?.pinned && lib.isCloud(t) && <CheckCircle2 class="mini" size={15} aria-label="Disponible sin conexión" />}
      {lib.favs.value.has(t.id) && <Heart class="mini fav" size={14} fill="currentColor" aria-label="Favorita" />}
      <span class="time">{t.duration ? clock(t.duration) : ''}</span>
      <button class="icon" aria-label={`Opciones de ${t.title}`} onClick={() => openTrackMenu(t, playlist)}>
        <Ellipsis size={20} />
      </button>
    </li>
  );
}

export const AlbumCard = ({ a }) => (
  <a class="card" href={href('album', a.key)}>
    <Art of={a.cover} seed={a.title} />
    <span class="t">{a.title}</span>
    <span class="s">{a.artist || 'Artista desconocido'}</span>
  </a>
);

export function Actions({ list, save = true }) {
  const cloud = list.filter(lib.isCloud);
  const all = cloud.length && cloud.every(lib.isPinned);
  return (
    <div class="actions">
      <button class="btn primary" disabled={!list.length} onClick={() => pl.playList(list, 0, { mixed: false })}>
        <Play size={18} fill="currentColor" /> Reproducir
      </button>
      <button class="btn" disabled={!list.length} onClick={() => pl.playList(list, 0, { mixed: true })}>
        <Shuffle size={18} /> Mezclar
      </button>
      {save && cloud.length > 0 && !all && (
        <button
          class="btn round"
          disabled={!!lib.saving.value}
          aria-label="Guardar sin conexión"
          title="Guardar sin conexión"
          onClick={() => attempt(lib.saveOffline(cloud))}
        >
          <CloudDownload size={20} />
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div class="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
