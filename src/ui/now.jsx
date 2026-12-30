import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ChevronDown,
  ChevronUp,
  Ellipsis,
  Heart,
  ListMusic,
  LoaderCircle,
  MessageSquareQuote,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  X,
} from 'lucide-preact';
import * as db from '../lib/db.js';
import * as lib from '../lib/library.js';
import * as pl from '../lib/player.js';
import { Art, clock } from './parts.jsx';
import { nowOpen, openTrackMenu, sleepSheet } from './menus.jsx';

const PlayIcon = ({ size }) =>
  pl.loading.value ? (
    <LoaderCircle class="spin" size={size} />
  ) : pl.playing.value ? (
    <Pause size={size} fill="currentColor" strokeWidth={1} />
  ) : (
    <Play size={size} fill="currentColor" strokeWidth={1} />
  );
export const PlayButton = ({ size = 26, cls = '' }) => (
  <button class={`icon ${cls}`} aria-label={pl.playing.value ? 'Pausar' : 'Reproducir'} onClick={pl.toggle}>
    <PlayIcon size={size} />
  </button>
);
const Prev = ({ size }) => (
  <button class="icon" aria-label="Anterior" onClick={pl.prev}>
    <SkipBack size={size} fill="currentColor" />
  </button>
);
const Next = ({ size }) => (
  <button class="icon" aria-label="Siguiente" onClick={() => pl.next()}>
    <SkipForward size={size} fill="currentColor" />
  </button>
);
const Mix = () => (
  <button class={`icon ${pl.shuffle.value ? 'on' : ''}`} aria-label="Mezclar" aria-pressed={pl.shuffle.value} onClick={pl.toggleShuffle}>
    <Shuffle size={19} />
  </button>
);
const Loop = () => {
  const r = pl.repeat.value;
  return (
    <button
      class={`icon ${r !== 'off' ? 'on' : ''}`}
      aria-label={{ off: 'Repetir: no', all: 'Repetir: todo', one: 'Repetir: esta canción' }[r]}
      onClick={pl.cycleRepeat}
    >
      {r === 'one' ? <Repeat1 size={19} /> : <Repeat size={19} />}
    </button>
  );
};

function Scrub() {
  const [drag, setDrag] = useState(null);
  const d = pl.duration.value || 0;
  const v = drag ?? Math.min(pl.time.value, d);
  return (
    <div class="scrub">
      <input
        type="range"
        class="bar"
        min="0"
        max={d || 1}
        step="0.1"
        value={v}
        style={{ '--p': `${d ? (v / d) * 100 : 0}%` }}
        aria-label="Posición"
        aria-valuetext={`${clock(v)} de ${clock(d)}`}
        onInput={(e) => setDrag(+e.currentTarget.value)}
        onChange={(e) => (pl.seek(+e.currentTarget.value), setDrag(null))}
      />
      <span>{clock(v)}</span>
      <span>{d ? `-${clock(d - v)}` : ''}</span>
    </div>
  );
}
const Volume = () =>
  pl.canSetVolume && (
    <div class="volume">
      <Volume1 size={18} />
      <input
        type="range"
        class="bar"
        min="0"
        max="1"
        step="0.01"
        value={pl.volume.value}
        style={{ '--p': `${pl.volume.value * 100}%` }}
        aria-label="Volumen"
        onInput={(e) => pl.setVolume(+e.currentTarget.value)}
      />
      <Volume2 size={18} />
    </div>
  );

const panel = (v) => {
  tab.current = v;
  nowOpen.value = v || true;
};
const tab = { current: '' };

export function Bar() {
  const t = pl.current.value;
  if (!t) return null;
  return (
    <section class="playbar" aria-label="Reproductor">
      <button class="playbar-song" onClick={() => panel('')} aria-label={`Abrir ${t.title}`}>
        <Art of={t} />
        <span class="names">
          <span class="t">{t.title}</span>
          <span class="s">{t.artist || 'Artista desconocido'}</span>
        </span>
      </button>
      <div class="playbar-mid">
        <div class="transport">
          <span class="wide-only">
            <Mix />
          </span>
          <span class="wide-only">
            <Prev size={22} />
          </span>
          <PlayButton size={28} />
          <Next size={22} />
          <span class="wide-only">
            <Loop />
          </span>
        </div>
        <div class="wide-only">
          <Scrub />
        </div>
      </div>
      <div class="playbar-end wide-only">
        <button class="icon" aria-label="Letra" onClick={() => panel('letra')}>
          <MessageSquareQuote size={20} />
        </button>
        <button class="icon" aria-label="Cola" onClick={() => panel('cola')}>
          <ListMusic size={20} />
        </button>
        <Volume />
      </div>
    </section>
  );
}

function Lyrics({ t }) {
  const [ly, setLy] = useState(undefined);
  const box = useRef();
  useEffect(() => {
    let live = true;
    setLy(undefined);
    db.get('lyrics', t.id).then((r) => live && setLy(r || null));
    return () => (live = false);
  }, [t.id]);
  const at = ly?.synced ? ly.lines.findLastIndex((l) => l.t <= pl.time.value + 0.25) : -1;
  useEffect(() => {
    const el = box.current?.children[at];
    if (el)
      box.current.scrollTo({
        top: el.offsetTop - box.current.clientHeight * 0.32,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
  }, [at]);
  if (ly === undefined) return <div class="lyrics" />;
  if (!ly)
    return (
      <div class="panel-empty">
        <strong>Sin letra</strong>
        <p>Pon un archivo .lrc con el mismo nombre junto a la canción y actualiza la carpeta.</p>
      </div>
    );
  return (
    <div class={`lyrics ${ly.synced ? 'synced' : ''}`} ref={box}>
      {ly.lines.map((l, i) =>
        ly.synced ? (
          <button key={i} class={i === at ? 'is-now' : ''} onClick={() => pl.seek(l.t)}>
            {l.text || '…'}
          </button>
        ) : (
          <p key={i}>{l.text}</p>
        ),
      )}
    </div>
  );
}

function Queue() {
  const list = lib.byIds(pl.queue.value);
  const i = pl.index.value;
  const upcoming = pl.queue.value.slice(i + 1, i + 101);
  return (
    <div class="queue">
      <header>
        <h2>A continuación</h2>
        {upcoming.length > 0 && (
          <button class="btn" onClick={pl.clearUpcoming}>
            Vaciar
          </button>
        )}
      </header>
      {!upcoming.length && <p class="note">Es la última canción de la cola.</p>}
      <ul>
        {upcoming.map((id, k) => {
          const t = lib.tracks.value.get(id);
          const n = i + 1 + k;
          return (
            t && (
              <li key={id}>
                <button class="q-song" onClick={() => pl.jump(n)}>
                  <Art of={t} />
                  <span class="names">
                    <span class="t">{t.title}</span>
                    <span class="s">{t.artist}</span>
                  </span>
                </button>
                <button class="icon" aria-label={`Subir ${t.title}`} disabled={k === 0} onClick={() => pl.moveItem(n, n - 1)}>
                  <ChevronUp size={18} />
                </button>
                <button class="icon" aria-label={`Quitar ${t.title} de la cola`} onClick={() => pl.removeAt(n)}>
                  <X size={18} />
                </button>
              </li>
            )
          );
        })}
      </ul>
      {list.length > i + 101 && <p class="note">Y {lib.count(list.length - i - 101, 'canción más', 'canciones más')}</p>}
    </div>
  );
}

export function NowPlaying() {
  const ref = useRef();
  const t = pl.current.value;
  const open = !!nowOpen.value && !!t;
  const [view, setView] = useState('');
  const [bg, setBg] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (open) setView(tab.current);
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (!t) nowOpen.value = false;
  }, [open, nowOpen.value]);
  useEffect(() => {
    let live = true;
    lib.artUrl(t).then((u) => live && setBg(u));
    return () => (live = false);
  }, [t?.artId, t?.coverId]);
  // Deslizar hacia abajo para cerrar.
  const y0 = useRef(null);
  const drag = {
    onTouchStart: (e) => (y0.current = e.target.closest('input,.lyrics,.queue') ? null : e.touches[0].clientY),
    onTouchMove: (e) => y0.current != null && (ref.current.style.translate = `0 ${Math.max(0, e.touches[0].clientY - y0.current)}px`),
    onTouchEnd: (e) => {
      if (y0.current != null && e.changedTouches[0].clientY - y0.current > 110) nowOpen.value = false;
      ref.current.style.translate = '';
      y0.current = null;
    },
  };
  const flip = (v) => setView(view === v ? '' : v);
  const fav = t && lib.favs.value.has(t.id);
  return (
    <dialog class={`now ${view ? 'split' : ''}`} ref={ref} onClose={() => (nowOpen.value = false)} aria-label="Ahora suena" {...drag}>
      {t && open && (
        <>
          <div class="now-bg" style={bg ? { backgroundImage: `url("${bg}")` } : undefined} />
          <button class="icon now-close" aria-label="Cerrar" onClick={() => (nowOpen.value = false)}>
            <ChevronDown size={26} />
          </button>
          <div class="now-grid">
            <div class="now-main">
              <Art of={t} class={`now-art ${pl.playing.value ? 'live' : ''}`} />
              <div class="now-title">
                <div class="names">
                  <strong>{t.title}</strong>
                  <span class="s">{t.artist || 'Artista desconocido'}</span>
                </div>
                <button
                  class={`icon ${fav ? 'on' : ''}`}
                  aria-label={fav ? 'Quitar de favoritas' : 'Añadir a favoritas'}
                  onClick={() => lib.toggleFav(t)}
                >
                  <Heart size={22} fill={fav ? 'currentColor' : 'none'} />
                </button>
                <button class="icon" aria-label="Más opciones" onClick={() => openTrackMenu(t)}>
                  <Ellipsis size={22} />
                </button>
              </div>
              <Scrub />
              <div class="transport big">
                <Mix />
                <Prev size={34} />
                <PlayButton size={50} cls="main" />
                <Next size={34} />
                <Loop />
              </div>
              <Volume />
              <div class="now-tabs">
                <button
                  class={`icon ${view === 'letra' ? 'on' : ''}`}
                  aria-label="Letra"
                  aria-pressed={view === 'letra'}
                  onClick={() => flip('letra')}
                >
                  <MessageSquareQuote size={22} />
                </button>
                <button class={`icon ${pl.sleepAt.value ? 'on' : ''}`} aria-label="Temporizador" onClick={sleepSheet}>
                  <Moon size={21} />
                </button>
                <button class={`icon ${view === 'cola' ? 'on' : ''}`} aria-label="Cola" aria-pressed={view === 'cola'} onClick={() => flip('cola')}>
                  <ListMusic size={22} />
                </button>
              </div>
            </div>
            {view && <aside class="now-side">{view === 'letra' ? <Lyrics t={t} /> : <Queue />}</aside>}
          </div>
        </>
      )}
    </dialog>
  );
}
