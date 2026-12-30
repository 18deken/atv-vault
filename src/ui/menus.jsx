import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  CheckCircle2,
  ChevronLeft,
  CloudDownload,
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  ListX,
  Mic2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-preact';
import * as lib from '../lib/library.js';
import * as pl from '../lib/player.js';
import { editSong } from './edit.jsx';
import { Art, attempt, go } from './parts.jsx';

export const sheet = signal(null); // contenido del diálogo abierto
export const nowOpen = signal(false);
// Un menú abierto desde otro permite volver al anterior.
const earlier = signal([]);
export function show(body) {
  earlier.value = sheet.value ? [...earlier.value, sheet.value] : [];
  sheet.value = body;
}
export function closeSheet() {
  earlier.value = [];
  sheet.value = null;
}
function sheetBack() {
  sheet.value = earlier.value.at(-1);
  earlier.value = earlier.value.slice(0, -1);
}

export function SheetHost() {
  const ref = useRef();
  const body = sheet.value;
  useEffect(() => {
    const d = ref.current;
    if (body && !d.open) d.showModal();
    if (!body && d.open) d.close();
  }, [body]);
  return (
    <dialog ref={ref} class="sheet" onClose={closeSheet} onClick={(e) => e.target === ref.current && closeSheet()}>
      <div class="sheet-body">{body?.()}</div>
    </dialog>
  );
}

export const SheetHead = ({ title, onBack }) => (
  <header class="sheet-head">
    {(onBack || earlier.value.length > 0) && (
      <button type="button" class="icon sheet-back" aria-label="Volver" onClick={onBack || sheetBack}>
        <ChevronLeft size={26} />
      </button>
    )}
    <h2>{title}</h2>
    <button type="button" class="icon" aria-label="Cerrar" onClick={closeSheet}>
      <X size={20} />
    </button>
  </header>
);

const Item = ({ icon: I, children, onClick, danger, fill }) => (
  <button class={`item ${danger ? 'danger' : ''}`} onClick={() => (closeSheet(), onClick())}>
    <I size={20} fill={fill ? 'currentColor' : 'none'} /> {children}
  </button>
);
const leave = (name, id) => {
  nowOpen.value = false;
  go(name, id);
};

export const openTrackMenu = (t, playlist) => show(() => <TrackMenu t={t} playlist={playlist} />);

function TrackMenu({ t, playlist }) {
  const fav = lib.favs.value.has(t.id);
  const src = lib.sourceOf(t);
  return (
    <>
      <header class="sheet-song">
        <Art of={t} />
        <span class="names">
          <strong>{t.title}</strong>
          <span class="s">{t.artist || 'Artista desconocido'}</span>
        </span>
        <button class="icon" aria-label="Cerrar" onClick={closeSheet}>
          <X size={20} />
        </button>
      </header>
      <Item icon={ListStart} onClick={() => pl.playNext([t])}>
        Reproducir a continuación
      </Item>
      <Item icon={ListEnd} onClick={() => pl.playLater([t])}>
        Añadir a la cola
      </Item>
      <button class="item" onClick={() => openAddTo([t.id])}>
        <ListPlus size={20} /> Añadir a una playlist
      </button>
      <Item icon={Heart} fill={fav} onClick={() => lib.toggleFav(t)}>
        {fav ? 'Quitar de favoritas' : 'Añadir a favoritas'}
      </Item>
      {lib.albumKey(t) && (
        <Item icon={Disc3} onClick={() => leave('album', lib.albumKey(t))}>
          Ir al álbum
        </Item>
      )}
      <Item icon={Mic2} onClick={() => leave('artista', lib.fold(lib.artistName(t)))}>
        Ir al artista
      </Item>
      <button class="item" onClick={() => editSong(t)}>
        <Pencil size={20} /> Editar información
      </button>
      {lib.isCloud(t) &&
        (lib.isPinned(t) ? (
          <Item icon={CheckCircle2} onClick={() => attempt(lib.dropOffline([t.id]))}>
            Quitar la descarga
          </Item>
        ) : (
          <Item icon={CloudDownload} onClick={() => attempt(lib.saveOffline([t]))}>
            Guardar sin conexión
          </Item>
        ))}
      {playlist && (
        <Item icon={ListX} onClick={() => attempt(lib.removeFromPlaylist(playlist, t.id))}>
          Quitar de {playlist.name}
        </Item>
      )}
      {src?.type === 'copy' && (
        <Item icon={Trash2} danger onClick={() => attempt(lib.removeTracks([t.id]))}>
          Eliminar la copia de la app
        </Item>
      )}
    </>
  );
}

export const openAddTo = (ids) => show(() => <AddTo ids={ids} />);
function AddTo({ ids }) {
  return (
    <>
      <SheetHead title="Añadir a una playlist" />
      <button
        class="item"
        onClick={() => askName('Nueva playlist', '', 'Crear playlist', async (n) => (await lib.createPlaylist(n, ids), lib.say(`Se creó ${n}.`)))}
      >
        <Plus size={20} /> Nueva playlist
      </button>
      {lib.playlists.value.map((p) => (
        <button
          key={p.id}
          class="item"
          onClick={async () => (closeSheet(), await attempt(lib.addToPlaylist(p, ids)), lib.say(`Añadida a ${p.name}.`))}
        >
          <Art of={lib.byIds(p.ids)[0]} seed={p.name} /> {p.name}
        </button>
      ))}
    </>
  );
}

export const askName = (title, value, action, done) => show(() => <NameForm {...{ title, value, action, done }} />);
function NameForm({ title, value, action, done }) {
  const [v, set] = useState(value);
  return (
    <form onSubmit={(e) => (e.preventDefault(), v.trim() && (closeSheet(), attempt(done(v.trim()))))}>
      <SheetHead title={title} />
      <label class="field">
        Nombre
        <input autofocus value={v} onInput={(e) => set(e.currentTarget.value)} maxLength={80} />
      </label>
      <button class="btn primary wide" disabled={!v.trim()}>
        {action}
      </button>
    </form>
  );
}

export const confirmSheet = (title, text, action, done) =>
  show(() => (
    <>
      <SheetHead title={title} />
      <p class="note">{text}</p>
      <button class="btn danger wide" onClick={() => (closeSheet(), attempt(done()))}>
        {action}
      </button>
    </>
  ));

export const sleepSheet = () =>
  show(() => (
    <>
      <SheetHead title="Temporizador" />
      {[15, 30, 45, 60].map((m) => (
        <button key={m} class="item" onClick={() => (closeSheet(), pl.setSleep(m), lib.say(`La música parará en ${m} minutos.`))}>
          {m} minutos
        </button>
      ))}
      <button class="item" onClick={() => (closeSheet(), pl.setSleep('track'), lib.say('La música parará al acabar esta canción.'))}>
        Al acabar esta canción
      </button>
      {pl.sleepAt.value && (
        <button class="item danger" onClick={() => (closeSheet(), pl.setSleep(0))}>
          Desactivar
        </button>
      )}
    </>
  ));
