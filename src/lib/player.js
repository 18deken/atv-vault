import { signal, computed, effect, batch } from '@preact/signals';
import * as db from './db.js';
import { tracks, openTrack, artUrl, markPlayed, say, updateDuration, isCloud, albumKey } from './library.js';

// Un <audio> normal, sin Web Audio, para que siga sonando con la pantalla del iPhone bloqueada.
// Hay dos: mientras uno suena, el otro prepara la canción siguiente para enlazarla sin corte.
const players = [new Audio(), new Audio()];
for (const p of players) p.preload = 'auto';
let audio = players[0];
const ready = { el: players[1], id: null, url: '', busy: null };
let fade = null;

export const queue = signal([]);
export const index = signal(-1);
export const playing = signal(false);
export const loading = signal(false);
export const time = signal(0);
export const duration = signal(0);
export const shuffle = signal(false);
export const repeat = signal('off'); // off | all | one
export const volume = signal(Number(localStorage.getItem('vault-volume') ?? 1));
export const sleepAt = signal(null); // marca de tiempo, 'track' o null
export const current = computed(() => tracks.value.get(queue.value[index.value]) || null);
export const canSetVolume = !/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Segundos de mezcla entre canciones. El iPhone no deja cambiar el volumen desde una web, así que ahí no se usa.
export const crossfade = signal(Number(localStorage.getItem('vault-crossfade') ?? 5));
export function setCrossfade(v) {
  crossfade.value = v;
  localStorage.setItem('vault-crossfade', v);
}

let original = [];
let loadedId = null;
let token = 0;
let objectUrl = '';
let resumeAt = 0;
let failures = 0;
let counted = null;
let unlocked = false;

// Safari solo deja sonar un audio que empezó dentro de un toque. Un silencio breve lo desbloquea mientras se abre el archivo.
const SILENCE = `data:audio/wav;base64,${btoa('RIFF\xb4\x01\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x90\x01\0\0' + '\x80'.repeat(400))}`;
function unlock() {
  if (unlocked) return;
  unlocked = true;
  if (audio.src) return;
  audio.src = SILENCE;
  audio.play().catch(() => {});
}

async function start(play = true, ask = false) {
  const t = current.value;
  const mine = ++token;
  endFade();
  dropReady();
  if (!t) return stop();
  if (play) loading.value = true;
  time.value = resumeAt;
  duration.value = t.duration || 0;
  if (loadedId !== t.id) audio.pause();
  announce(t);
  try {
    const blob = await openTrack(t, { ask });
    if (mine !== token) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(blob);
    loadedId = t.id;
    audio.src = objectUrl;
    audio.volume = volume.value;
    if (resumeAt) audio.currentTime = resumeAt;
    resumeAt = 0;
    if (play) await audio.play();
  } catch (e) {
    if (mine !== token || e.name === 'AbortError') return;
    loading.value = false;
    if (e.name === 'NotAllowedError') return;
    fail(t, e.name === 'NotSupportedError' ? `Este navegador no puede reproducir “${t.title}”.` : e.message);
  }
}

function fail(t, message) {
  loading.value = false;
  playing.value = false;
  loadedId = null;
  say(message);
  // Un archivo dañado no detiene la cola; una fuente caída sí.
  if (/no puede reproducir|ya no está/.test(message) && ++failures < 4 && index.value < queue.value.length - 1)
    setTimeout(() => current.value?.id === t.id && next(true), 1200);
}

function stop() {
  token++;
  endFade();
  dropReady();
  audio.pause();
  audio.removeAttribute('src');
  loadedId = null;
  loading.value = playing.value = false;
  time.value = duration.value = 0;
}

// ---------- Enlace entre canciones ----------
function release(el, url) {
  el.pause();
  el.removeAttribute('src');
  el.load();
  if (url) URL.revokeObjectURL(url);
}
function dropReady() {
  if (ready.id) release(ready.el, ready.url);
  ready.id = ready.busy = null;
  ready.url = '';
}
function endFade() {
  if (!fade) return;
  clearInterval(fade.timer);
  release(fade.el, fade.url);
  fade = null;
  audio.volume = volume.value;
}
function nextIndex() {
  if (repeat.value === 'one' || sleepAt.value === 'track') return -1;
  if (index.value < queue.value.length - 1) return index.value + 1;
  return repeat.value === 'all' && queue.value.length > 1 ? 0 : -1;
}
// Las canciones seguidas de un mismo álbum se enlazan sin mezclarlas, como las grabó el artista.
function fadeLength(a, b) {
  if (!crossfade.value || !a || !b) return 0;
  const key = albumKey(a);
  if (key && key === albumKey(b) && a.disc === b.disc && b.trackNo === a.trackNo + 1) return 0;
  return Math.min(crossfade.value, audio.duration / 3, (b.duration || Infinity) / 3);
}
async function prepare(id) {
  if (fade || ready.id === id || ready.busy === id) return;
  dropReady();
  ready.busy = id;
  const mine = token;
  try {
    const blob = await openTrack(tracks.value.get(id));
    if (mine !== token || ready.busy !== id || queue.value[nextIndex()] !== id) return;
    ready.url = URL.createObjectURL(blob);
    ready.id = id;
    ready.el.src = ready.url;
  } catch {
    // Se intentará de la forma normal al terminar la canción.
  }
}
function handOver(seconds) {
  const at = nextIndex();
  const old = { el: audio, url: objectUrl };
  if (counted !== token) markPlayed(loadedId);
  token++;
  audio = ready.el;
  objectUrl = ready.url;
  loadedId = ready.id;
  ready.el = old.el;
  ready.id = ready.busy = null;
  ready.url = '';
  batch(() => {
    index.value = at;
    time.value = 0;
    duration.value = audio.duration || current.value?.duration || 0;
  });
  announce(current.value);
  if (audio.duration > 0) updateDuration(current.value, audio.duration);
  if (seconds > 0) {
    const from = performance.now();
    audio.volume = 0;
    fade = { ...old };
    fade.timer = setInterval(() => {
      const k = Math.min(1, (performance.now() - from) / (seconds * 1000));
      // Curva de igual potencia: el volumen total no cae a la mitad del cruce.
      audio.volume = volume.value * Math.sin((k * Math.PI) / 2);
      old.el.volume = volume.value * Math.cos((k * Math.PI) / 2);
      if (k === 1) endFade();
    }, 50);
  } else {
    release(old.el, old.url);
    audio.volume = volume.value;
  }
  audio.play().catch(() => start());
}
function approach() {
  const id = queue.value[nextIndex()];
  const left = audio.duration - audio.currentTime;
  if (!canSetVolume || !id || fade || !Number.isFinite(left) || audio.paused) return;
  const gap = fadeLength(current.value, tracks.value.get(id));
  if (left < gap + 15) prepare(id);
  if (gap && left <= gap && left > 0.4 && ready.id === id && ready.el.readyState >= 3) handOver(left);
}

const mix = (list, first) => {
  const rest = list.filter((_, i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first >= 0 ? [list[first], ...rest] : rest;
};

export function playList(list, at = 0, { mixed } = {}) {
  if (!list.length) return;
  unlock();
  failures = 0;
  resumeAt = 0;
  const ids = list.map((t) => t.id);
  original = ids;
  if (mixed !== undefined) shuffle.value = mixed;
  batch(() => {
    if (shuffle.value) {
      queue.value = mix(ids, mixed ? Math.floor(Math.random() * ids.length) : at);
      index.value = 0;
    } else {
      queue.value = ids;
      index.value = at;
    }
  });
  start(true, true);
}
export function toggle() {
  if (!current.value) return;
  if (loadedId === current.value.id) {
    if (audio.paused) audio.play().catch(() => start(true, true));
    else audio.pause();
  } else {
    unlock();
    start(true, true);
  }
}
export function next(auto = false) {
  if (index.value < queue.value.length - 1) index.value++;
  else if (repeat.value === 'all' || (!auto && queue.value.length)) {
    if (repeat.value !== 'all') {
      audio.pause();
      return seek(0);
    }
    index.value = 0;
  } else return seek(0);
  resumeAt = 0;
  start();
}
export function prev() {
  if (audio.currentTime > 4 || index.value <= 0) return seek(0);
  index.value--;
  resumeAt = 0;
  start();
}
export function jump(i) {
  index.value = i;
  resumeAt = 0;
  failures = 0;
  start(true, true);
}
// Posición exacta del audio, sin esperar al siguiente aviso de tiempo.
export const now = () => (loadedId === current.value?.id ? audio.currentTime : time.value);
export function seek(s) {
  endFade();
  if (loadedId === current.value?.id) audio.currentTime = s;
  else resumeAt = s;
  time.value = s;
  position();
}
export function setVolume(v) {
  volume.value = v;
  if (!fade) audio.volume = v;
  localStorage.setItem('vault-volume', v);
}
export const toggleShuffle = () =>
  batch(() => {
    shuffle.value = !shuffle.value;
    const id = queue.value[index.value];
    if (shuffle.value) {
      original = queue.value;
      queue.value = [...queue.value.slice(0, index.value + 1), ...mix(queue.value.slice(index.value + 1), -1)];
    } else {
      const have = new Set(queue.value);
      const kept = original.filter((i) => have.delete(i));
      queue.value = [...kept, ...have];
      index.value = queue.value.indexOf(id);
    }
  });
export const cycleRepeat = () => (repeat.value = { off: 'all', all: 'one', one: 'off' }[repeat.value]);

export const playNext = (list) =>
  batch(() => {
    if (!current.value) return playList(list);
    const cur = queue.value[index.value];
    const ids = list.map((t) => t.id).filter((i) => i !== cur);
    const rest = queue.value.filter((i) => !ids.includes(i));
    const at = rest.indexOf(cur);
    queue.value = [...rest.slice(0, at + 1), ...ids, ...rest.slice(at + 1)];
    index.value = at;
    say('Sonará a continuación.');
  });
export function playLater(list) {
  if (!current.value) return playList(list);
  const have = new Set(queue.value);
  queue.value = [...queue.value, ...list.map((t) => t.id).filter((i) => !have.has(i))];
  say('Añadido a la cola.');
}
export const removeAt = (i) =>
  batch(() => {
    if (i === index.value) return;
    queue.value = queue.value.filter((_, n) => n !== i);
    if (i < index.value) index.value--;
  });
export const moveItem = (from, to) =>
  batch(() => {
    if (to < 0 || to >= queue.value.length) return;
    const cur = queue.value[index.value];
    const q = [...queue.value];
    q.splice(to, 0, ...q.splice(from, 1));
    queue.value = q;
    index.value = q.indexOf(cur);
  });
export const clearUpcoming = () => (queue.value = queue.value.slice(0, index.value + 1));

let sleepTimer;
export function setSleep(v) {
  clearTimeout(sleepTimer);
  sleepAt.value = v === 'track' ? 'track' : v ? Date.now() + v * 60_000 : null;
  if (typeof v === 'number' && v) {
    sleepTimer = setTimeout(() => {
      audio.pause();
      sleepAt.value = null;
    }, v * 60_000);
  }
}

// ---------- Eventos ----------
// Solo cuenta lo que pasa en el reproductor activo; el otro está terminando o preparándose.
const on = (name, fn) => players.forEach((p) => p.addEventListener(name, () => p === audio && fn()));
on('play', () => audio.src !== SILENCE && (playing.value = true));
on('playing', () => {
  if (audio.src === SILENCE) return;
  loading.value = false;
  failures = 0;
  position();
  prefetch();
});
on('waiting', () => audio.src !== SILENCE && (loading.value = true));
on('pause', () => {
  endFade();
  playing.value = false;
  remember();
});
on('durationchange', () => {
  if (audio.src === SILENCE || !Number.isFinite(audio.duration)) return;
  duration.value = audio.duration;
  if (current.value) updateDuration(current.value, audio.duration);
  position();
});
on('timeupdate', () => {
  if (audio.src === SILENCE || loadedId !== current.value?.id) return;
  time.value = audio.currentTime;
  if (audio.currentTime > 10 && counted !== token) {
    counted = token;
    markPlayed(loadedId);
  }
  approach();
});
on('ended', () => {
  if (audio.src === SILENCE) return;
  if (counted !== token) markPlayed(loadedId);
  if (sleepAt.value === 'track') {
    sleepAt.value = null;
    return seek(0);
  }
  if (repeat.value === 'one') {
    seek(0);
    audio.play();
  } else if (ready.id && ready.id === queue.value[nextIndex()]) handOver(0);
  else next(true);
});
on('error', () => {
  if (!audio.getAttribute('src') || audio.src === SILENCE || !current.value || loadedId !== current.value.id) return;
  fail(current.value, `Este navegador no puede reproducir “${current.value.title}”.`);
});

for (const p of players)
  p.addEventListener('error', () => {
    if (p === ready.el && ready.id) dropReady();
  });

function prefetch() {
  const t = tracks.value.get(queue.value[index.value + 1]);
  if (t && isCloud(t)) openTrack(t).catch(() => {});
}

// ---------- Controles del sistema ----------
async function announce(t) {
  document.title = `${t.title}${t.artist ? `, ${t.artist}` : ''} | ATV Vault`;
  const ms = navigator.mediaSession;
  if (!ms) return;
  const src = await artUrl(t);
  if (current.value?.id !== t.id) return;
  ms.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album,
    artwork: src ? [{ src, sizes: '600x600' }] : [{ src: new URL('./icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }],
  });
}
function position() {
  const d = audio.duration;
  if (!Number.isFinite(d) || !d) return;
  try {
    navigator.mediaSession?.setPositionState?.({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: 1 });
  } catch {}
}
if (navigator.mediaSession) {
  const action = (a, f) => {
    try {
      navigator.mediaSession.setActionHandler(a, f);
    } catch {}
  };
  action('play', toggle);
  action('pause', () => audio.pause());
  action('nexttrack', () => next());
  action('previoustrack', prev);
  action('seekto', (e) => seek(e.seekTime));
  effect(() => {
    navigator.mediaSession.playbackState = playing.value ? 'playing' : current.value ? 'paused' : 'none';
  });
}

// ---------- Recordar la sesión ----------
let restored = false;
function remember() {
  if (!restored) return;
  db.setKV('session', { queue: queue.value, original, index: index.value, time: time.value, shuffle: shuffle.value, repeat: repeat.value }).catch(
    () => {},
  );
}
export async function restore() {
  const s = await db.getKV('session', null);
  if (s && !queue.value.length) {
    const id = s.queue[s.index];
    queue.value = s.queue.filter((i) => tracks.value.has(i));
    index.value = queue.value.indexOf(id);
    if (index.value < 0) queue.value = [];
    original = s.original || queue.value;
    shuffle.value = s.shuffle;
    repeat.value = s.repeat;
    if (current.value) {
      resumeAt = time.value = s.time || 0;
      duration.value = current.value.duration || 0;
    }
  }
  restored = true;
  effect(() => {
    (queue.value, index.value, shuffle.value, repeat.value);
    remember();
  });
  addEventListener('pagehide', remember);
  setInterval(() => playing.value && remember(), 10_000);
  // Si se quita la fuente que suena, se detiene.
  effect(() => {
    if (queue.value.length && !current.value) {
      stop();
      queue.value = [];
      index.value = -1;
    }
  });
}
