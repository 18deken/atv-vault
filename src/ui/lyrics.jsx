import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { FileUp, LocateFixed, Minus, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-preact';
import * as lib from '../lib/library.js';
import * as pl from '../lib/player.js';
import * as ly from '../lib/lyrics.js';
import { parseLrc, withIntro } from '../lib/lrc.js';
import { attempt, clock } from './parts.jsx';
import { SheetHead, closeSheet, sheet } from './menus.jsx';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const lineAt = (lines, t) => {
  let i = lines.length - 1;
  while (i >= 0 && lines[i].t > t) i--;
  return i;
};

// Sigue el audio en cada cuadro, no 4 veces por segundo, para que la línea cambie a tiempo.
function useLine(lines, offset, onFrame) {
  const [at, setAt] = useState(-1);
  const playing = pl.playing.value;
  const time = playing ? 0 : pl.time.value;
  useEffect(() => {
    if (!lines) return;
    let raf;
    const tick = () => {
      const now = pl.now() - offset + 0.12;
      const i = lineAt(lines, now);
      setAt(i);
      onFrame?.(i, now);
      if (playing) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [lines, offset, playing, time]);
  return at;
}

export function useLyrics(t, open) {
  const known = pl.duration.value > 0;
  const on = ly.online.value;
  useEffect(() => {
    if (t && open) ly.loadFor(t, pl.duration.value || t.duration);
  }, [t?.id, open, known, on]);
}
const currentFor = (t) => (ly.lyrics.value.id === t.id ? ly.lyrics.value : { state: 'loading', data: null });

// Una línea de la letra bajo el título, para no tener que abrir la vista completa.
export function Peek({ t, onOpen }) {
  const { data } = currentFor(t);
  const lines = data?.synced ? data.lines : null;
  const at = useLine(lines, data?.offset || 0);
  if (!lines) return null;
  return (
    <button class="peek" onClick={onOpen} aria-label="Abrir la letra">
      <span key={at}>{lines[at]?.text || '♪'}</span>
    </button>
  );
}

export function Lyrics({ t }) {
  const { state, data } = currentFor(t);
  const box = useRef();
  const [free, setFree] = useState(false);
  const lines = useMemo(() => (data?.synced ? withIntro(data.lines) : null), [data]);
  const at = useLine(lines, data?.offset || 0, (i, now) => {
    const el = box.current?.children[i];
    const l = lines[i];
    if (!el || !l) return;
    if (l.words) for (let k = 0; k < l.words.length; k++) el.children[k]?.classList.toggle('sung', l.words[k].t <= now);
    if (!l.text) {
      const end = lines[i + 1]?.t ?? l.t + 4;
      el.style.setProperty('--fill', Math.min(1, (now - l.t) / Math.max(0.5, end - l.t)));
    }
  });
  const follow = (smooth) => {
    const el = box.current?.children[Math.max(0, at)];
    if (el) box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight * 0.3, behavior: smooth && !calm() ? 'smooth' : 'instant' });
  };
  useEffect(() => setFree(false), [t.id]);
  useEffect(() => {
    if (!free) follow(true);
  }, [at, free, lines]);

  // La pantalla no se apaga mientras se lee la letra.
  const playing = pl.playing.value;
  useEffect(() => {
    if (!playing || !lines || !navigator.wakeLock) return;
    let lock;
    let done = false;
    const ask = () =>
      document.visibilityState === 'visible' &&
      navigator.wakeLock.request('screen').then(
        (l) => (done ? l.release() : (lock = l)),
        () => {},
      );
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', ask);
      lock?.release().catch(() => {});
    };
  }, [playing, lines]);

  if (state === 'loading')
    return (
      <div class="panel-empty">
        <p>Buscando la letra…</p>
      </div>
    );
  if (state === 'error')
    return (
      <div class="panel-empty">
        <strong>No se pudo buscar la letra</strong>
        <p>Revisa tu conexión y vuelve a intentarlo.</p>
        <button class="btn" onClick={() => ly.loadFor(t, pl.duration.value, true)}>
          Reintentar
        </button>
      </div>
    );
  if (data?.instrumental)
    return (
      <div class="panel-empty">
        <strong>Es instrumental</strong>
        <p>Esta canción no tiene letra.</p>
      </div>
    );
  if (state === 'none')
    return (
      <div class="panel-empty">
        <strong>Sin letra</strong>
        <p>{ly.online.value ? 'No apareció con el título y el artista de esta canción.' : 'La búsqueda en internet está desactivada en Fuentes.'}</p>
        <div class="actions">
          <button class="btn" onClick={() => openSearch(t)}>
            <Search size={18} /> Buscar letra
          </button>
          <button class="btn" onClick={() => pickLrc(t)}>
            <FileUp size={18} /> Abrir archivo .lrc
          </button>
        </div>
      </div>
    );
  return (
    <div class="lyrics-wrap">
      <button class="icon lyrics-tools" aria-label="Ajustar la letra" onClick={() => openTools(t)}>
        <SlidersHorizontal size={20} />
      </button>
      <div class={`lyrics ${lines ? 'synced' : ''}`} ref={box} onWheel={() => lines && setFree(true)} onTouchMove={() => lines && setFree(true)}>
        {lines
          ? lines.map((l, i) => (
              <button
                key={`${i}-${l.t}`}
                class={`${i === at ? 'is-now' : i < at ? 'is-past' : ''} ${l.text ? '' : 'pause'}`}
                aria-current={i === at ? 'true' : undefined}
                aria-label={l.text ? undefined : 'Pausa instrumental'}
                onClick={() => (pl.seek(Math.max(0, l.t + (data.offset || 0))), setFree(false))}
              >
                {l.words ? l.words.map((w, k) => <span key={k}>{w.text}</span>) : l.text || <i />}
              </button>
            ))
          : data.lines.map((l, i) => <p key={i}>{l.text}</p>)}
      </div>
      {free && (
        <button class="btn lyrics-back" onClick={() => setFree(false)}>
          <LocateFixed size={18} /> Seguir la letra
        </button>
      )}
    </div>
  );
}

const openTools = (t) => (sheet.value = () => <Tools t={t} />);
function Tools({ t }) {
  const { data } = currentFor(t);
  const o = data?.offset || 0;
  const step = (n) => attempt(ly.setOffset(t.id, o + n));
  return (
    <>
      <SheetHead title="Ajustar la letra" />
      {data?.synced && (
        <div class="stepper">
          <span>
            Sincronía
            <span class="s">{o === 0 ? 'Sin ajuste' : `${Math.abs(o).toLocaleString('es')} s ${o > 0 ? 'más tarde' : 'antes'}`}</span>
          </span>
          <button class="btn round" aria-label="Mostrar la letra antes" onClick={() => step(-0.1)}>
            <Minus size={18} />
          </button>
          <button class="btn round" aria-label="Mostrar la letra más tarde" onClick={() => step(0.1)}>
            <Plus size={18} />
          </button>
        </div>
      )}
      <button class="item" onClick={() => openSearch(t)}>
        <Search size={20} /> Buscar otra versión
      </button>
      <button class="item" onClick={() => pickLrc(t)}>
        <FileUp size={20} /> Abrir archivo .lrc
      </button>
      <button class="item danger" onClick={() => (closeSheet(), attempt(ly.clear(t.id)))}>
        <Trash2 size={20} /> Quitar la letra
      </button>
      {data?.from === 'lrclib' && <p class="note small">Letra de LRCLIB, una base abierta que mantienen sus usuarios.</p>}
    </>
  );
}

function pickLrc(t) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.lrc,.txt,text/plain';
  input.onchange = async () => {
    const data = parseLrc(await input.files[0].text());
    if (!data) return lib.say('Ese archivo está vacío.');
    closeSheet();
    await attempt(ly.setLyrics(t.id, { ...data, chosen: true }));
  };
  input.click();
}

const openSearch = (t) => (sheet.value = () => <SearchLyrics t={t} />);
function SearchLyrics({ t }) {
  const [title] = useState(ly.cleanTitle(t.title));
  const [artist] = useState(ly.mainArtist(t.artist || ''));
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const go = async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setList(null);
    setMsg('Buscando…');
    try {
      const r = (await ly.search(f.get('title').trim(), f.get('artist').trim())).filter((h) => h.syncedLyrics || h.plainLyrics);
      const d = pl.duration.value || t.duration;
      setList(r.sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics || Math.abs(a.duration - d) - Math.abs(b.duration - d)));
      setMsg(r.length ? '' : 'Nada coincide. Prueba con menos palabras.');
    } catch (err) {
      setMsg('No se pudo buscar. Revisa tu conexión e inténtalo de nuevo.');
    }
  };
  const use = (h) =>
    attempt(
      ly
        .convert(h)
        .then((d) => ly.setLyrics(t.id, { ...d, chosen: true }))
        .then(closeSheet),
    );
  return (
    <form onSubmit={go}>
      <SheetHead title="Buscar letra" />
      <label class="field">
        Título
        <input required name="title" defaultValue={title} />
      </label>
      <label class="field">
        Artista
        <input name="artist" defaultValue={artist} />
      </label>
      <button class="btn primary wide">Buscar</button>
      {msg && (
        <p class="note" role="status">
          {msg}
        </p>
      )}
      {list?.map((h) => (
        <button type="button" class="item hit" key={h.id} onClick={() => use(h)}>
          <span class="names">
            <span class="t">{h.trackName}</span>
            <span class="s">{[h.artistName, h.albumName].filter(Boolean).join(', ')}</span>
            <span class="s">
              {clock(h.duration)}, {h.hasWordSync ? 'sincronizada por palabra' : h.syncedLyrics ? 'sincronizada' : 'solo texto'}
            </span>
          </span>
        </button>
      ))}
    </form>
  );
}
