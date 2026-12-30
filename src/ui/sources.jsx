import { useEffect, useState } from 'preact/hooks';
import { ChevronRight, Cloud, Files, Folder, FolderOpen, HardDrive, KeyRound, RefreshCw, Server, Trash2 } from 'lucide-preact';
import * as lib from '../lib/library.js';
import { canPickFolder, canUploadFolder } from '../sources/local.js';
import { clientId, redirectUri, setClientId, startLogin } from '../sources/oauth.js';
import * as fix from '../lib/complete.js';
import * as pl from '../lib/player.js';
import * as ly from '../lib/lyrics.js';
import { Account } from './account.jsx';
import { APPDATA, account } from '../lib/account.js';
import { Empty, attempt } from './parts.jsx';
import { SheetHead, closeSheet, confirmSheet, show } from './menus.jsx';

const CLOUD = {
  drive: {
    name: 'Google Drive',
    site: 'Google Cloud Console',
    url: 'https://console.cloud.google.com/apis/credentials',
    steps:
      'Activa la API de Google Drive, crea un ID de cliente OAuth de tipo Aplicación web y añade esta dirección como URI de redirección autorizado:',
  },
  dropbox: {
    name: 'Dropbox',
    site: 'Dropbox App Console',
    url: 'https://www.dropbox.com/developers/apps',
    steps:
      'Crea una app con acceso a Dropbox, activa los permisos files.metadata.read y files.content.read, y añade esta dirección en Redirect URIs:',
  },
  onedrive: {
    name: 'OneDrive',
    site: 'Microsoft Entra',
    url: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
    steps: 'Registra una aplicación que admita cuentas personales y añade esta dirección en la plataforma Aplicación de página única (SPA):',
  },
};
const LABEL = {
  folder: 'Carpeta de este dispositivo',
  copy: 'Copia guardada en la app',
  subsonic: 'Servidor de música',
  drive: 'Google Drive',
  dropbox: 'Dropbox',
  onedrive: 'OneDrive',
};

function connect(type, hint) {
  // Con la cuenta activa, un solo inicio de sesión sirve para la música y para el respaldo.
  if (clientId(type)) return attempt(startLogin(type, hint, type === 'drive' && account.value ? APPDATA : ''));
  show(() => <KeyForm type={type} />);
}

function KeyForm({ type }) {
  const c = CLOUD[type];
  const [v, set] = useState('');
  const uri = redirectUri();
  return (
    <form onSubmit={(e) => (e.preventDefault(), setClientId(type, v), attempt(startLogin(type)))}>
      <SheetHead title={`Preparar ${c.name}`} />
      <p class="note">
        Solo hace falta una vez. {c.name} pide que la app esté registrada en{' '}
        <a href={c.url} target="_blank" rel="noreferrer">
          {c.site}
        </a>
        . {c.steps}
      </p>
      <button
        type="button"
        class="copy"
        onClick={() =>
          navigator.clipboard.writeText(uri).then(
            () => lib.say('Dirección copiada.'),
            () => lib.say('No se pudo copiar. Selecciónala a mano.'),
          )
        }
      >
        {uri}
      </button>
      <label class="field">
        ID de cliente
        <input required value={v} onInput={(e) => set(e.currentTarget.value)} autocomplete="off" spellcheck={false} />
      </label>
      <p class="note small">Es un identificador público. No pegues aquí el secreto de cliente.</p>
      <button class="btn primary wide" disabled={!v.trim()}>
        Conectar {c.name}
      </button>
    </form>
  );
}

function ServerForm({ source }) {
  const [f, set] = useState({ url: source?.auth.url || '', user: source?.auth.user || '', pass: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const on = (k) => (e) => set({ ...f, [k]: e.currentTarget.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      chooseFolders(await lib.connectSubsonic(f.url, f.user, f.pass));
    } catch (err) {
      setError(/Invalid URL/.test(err.message) ? 'La dirección no es válida.' : err.message);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <SheetHead title="Servidor Navidrome o Subsonic" />
      <label class="field">
        Dirección
        <input
          required
          inputMode="url"
          placeholder="https://musica.ejemplo.com"
          value={f.url}
          onInput={on('url')}
          autocapitalize="none"
          spellcheck={false}
        />
      </label>
      <label class="field">
        Usuario
        <input required value={f.user} onInput={on('user')} autocomplete="username" autocapitalize="none" />
      </label>
      <label class="field">
        Contraseña
        <input required type="password" value={f.pass} onInput={on('pass')} autocomplete="current-password" />
      </label>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <button class="btn primary wide" disabled={busy}>
        {busy ? 'Conectando…' : 'Conectar servidor'}
      </button>
    </form>
  );
}

export function chooseFolders(s) {
  // Tras conectar no tiene sentido volver al formulario.
  closeSheet();
  show(() => <FolderPicker key={s.id} s={s} />);
}
function FolderPicker({ s }) {
  const flat = s.type === 'subsonic';
  const [trail, setTrail] = useState([]);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(s.folders);
  const here = trail[trail.length - 1];
  useEffect(() => {
    let live = true;
    setList(null);
    setError('');
    lib.listFolders(s, here?.id).then(
      (l) => live && setList(l),
      (e) => live && setError(e.message),
    );
    return () => (live = false);
  }, [here?.id]);
  const has = (f) => picked.some((p) => p.id === f.id);
  const flip = (f) => setPicked(has(f) ? picked.filter((p) => p.id !== f.id) : [...picked, { id: f.id, name: f.name }]);
  const save = () => {
    closeSheet();
    s.folders = picked;
    attempt(lib.saveSource(s).then(() => lib.rescan(s)));
  };
  return (
    <div class="picker">
      <SheetHead title="Elige tus carpetas de música" />
      {!flat && (
        <nav class="crumbs">
          <button onClick={() => setTrail([])}>{LABEL[s.type]}</button>
          {trail.map((t, i) => (
            <>
              <ChevronRight size={14} />
              <button key={t.id} onClick={() => setTrail(trail.slice(0, i + 1))}>
                {t.name}
              </button>
            </>
          ))}
        </nav>
      )}
      <div class="picker-list" aria-busy={!list && !error}>
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        {!list && !error && <p class="note">Leyendo carpetas…</p>}
        {list?.length === 0 && <p class="note">No hay más carpetas aquí dentro.</p>}
        {list?.map((f) => (
          <div class="pick" key={f.id}>
            {f.pick === false ? (
              <Folder size={20} />
            ) : (
              <input type="checkbox" checked={has(f)} onChange={() => flip(f)} aria-label={`Usar ${f.name}`} />
            )}
            <button onClick={() => (flat ? flip(f) : setTrail([...trail, f]))}>
              {f.name}
              {!flat && <ChevronRight size={18} />}
            </button>
          </div>
        ))}
      </div>
      <button class="btn primary wide" disabled={!picked.length} onClick={save}>
        {picked.length ? `Usar ${lib.count(picked.length, 'carpeta', 'carpetas')}` : 'Marca al menos una carpeta'}
      </button>
    </div>
  );
}

export function AddSource() {
  const O = ({ icon: I, title, text, onClick }) => (
    <button class="option" onClick={onClick}>
      <I size={24} strokeWidth={1.8} />
      <span>
        <strong>{title}</strong>
        <span class="s">{text}</span>
      </span>
    </button>
  );
  const direct = canPickFolder();
  return (
    <div class="options">
      {direct && <O icon={FolderOpen} title="Elegir carpeta" text="Se lee en su sitio, sin copiar nada" onClick={() => attempt(lib.addFolder())} />}
      {!direct && canUploadFolder() && (
        <O icon={FolderOpen} title="Elegir carpeta" text="Se guarda una copia en la app" onClick={() => attempt(lib.importFiles('folder'))} />
      )}
      <O icon={Files} title="Elegir canciones" text="Se guarda una copia en la app" onClick={() => attempt(lib.importFiles('files'))} />
      {Object.entries(CLOUD).map(([k, c]) => (
        <O key={k} icon={k === 'drive' ? HardDrive : Cloud} title={c.name} text="Elige qué carpetas usar" onClick={() => connect(k)} />
      ))}
      <O icon={Server} title="Navidrome o Subsonic" text="Tu propio servidor de música" onClick={() => show(() => <ServerForm />)} />
    </div>
  );
}

const ICON = { folder: Folder, copy: Files, subsonic: Server, drive: HardDrive };
function SourceRow({ s }) {
  const n = [...lib.tracks.value.values()].filter((t) => t.sourceId === s.id).length;
  const I = ICON[s.type] || Cloud;
  const remote = !['folder', 'copy'].includes(s.type);
  const reconnect = () => (s.type === 'subsonic' ? show(() => <ServerForm source={s} />) : connect(s.type, s.name));
  return (
    <li class="source">
      <I size={24} strokeWidth={1.8} />
      <div class="names">
        <strong>{s.name}</strong>
        <span class="s">
          {LABEL[s.type]}, {lib.count(n, 'canción', 'canciones')}
        </span>
        {remote && s.folders.length > 0 && <span class="s">{s.folders.map((f) => f.name).join(', ')}</span>}
      </div>
      <div class="source-actions">
        {s.locked && (
          <button class="btn primary" onClick={() => attempt(lib.checkAccess(s, true))}>
            <KeyRound size={16} /> Permitir acceso
          </button>
        )}
        {s.expired && (
          <button class="btn primary" onClick={reconnect}>
            <KeyRound size={16} /> Volver a conectar
          </button>
        )}
        {remote && !s.expired && (
          <button class="btn" onClick={() => chooseFolders(s)}>
            Carpetas
          </button>
        )}
        {s.type !== 'copy' && !s.expired && (!remote || s.folders.length > 0) && (
          <button
            class="btn round"
            aria-label={`Actualizar ${s.name}`}
            title="Actualizar"
            disabled={!!lib.scan.value}
            onClick={() => attempt(lib.rescan(s))}
          >
            <RefreshCw size={18} />
          </button>
        )}
        <button
          class="btn round"
          aria-label={`Quitar ${s.name}`}
          title="Quitar"
          onClick={() =>
            confirmSheet(
              `¿Quitar ${s.name}?`,
              s.type === 'copy'
                ? 'Se borrarán las copias guardadas en la app. Tus archivos originales no cambian.'
                : 'Sus canciones saldrán de la biblioteca. Tus archivos no cambian.',
              'Quitar fuente',
              () => lib.removeSource(s),
            )
          }
        >
          <Trash2 size={18} />
        </button>
      </div>
    </li>
  );
}

const size = (b) => (b > 1e9 ? `${(b / 1e9).toLocaleString('es', { maximumFractionDigits: 1 })} GB` : `${Math.round(b / 1e6)} MB`);
export function Sources() {
  const [theme, setTheme] = useState(localStorage.getItem('vault-theme') || 'system');
  const [free, setFree] = useState(null);
  useEffect(() => void navigator.storage?.estimate?.().then((e) => setFree(e.quota - e.usage)), [lib.offline.value]);
  const pick = (v) => {
    setTheme(v);
    if (v === 'system') {
      localStorage.removeItem('vault-theme');
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem('vault-theme', v);
      document.documentElement.dataset.theme = v;
    }
  };
  const missing = fix.incomplete().length;
  const cloudIds = [...lib.offline.value.keys()].filter((id) => lib.tracks.value.has(id) && lib.isCloud(lib.tracks.value.get(id)));
  const used = [...lib.offline.value.values()].reduce((n, m) => n + m.size, 0);
  return (
    <>
      <h1>Fuentes</h1>
      {lib.sources.value.length ? (
        <ul class="sources">
          {lib.sources.value.map((s) => (
            <SourceRow key={s.id} s={s} />
          ))}
        </ul>
      ) : (
        <Empty title="Todavía no conectaste ninguna fuente" />
      )}
      <h2>Añadir música</h2>
      <AddSource />
      <Account />
      <h2>Ajustes</h2>
      <div class="settings">
        <label class="setting">
          Tema
          <select value={theme} onChange={(e) => pick(e.currentTarget.value)}>
            <option value="system">Igual que el sistema</option>
            <option value="light">Claro</option>
            <option value="dark">Oscuro</option>
          </select>
        </label>
        <label class="setting">
          <span>
            Transición entre canciones
            <span class="s">
              {pl.canSetVolume
                ? 'Mezcla el final de una con el inicio de la siguiente'
                : 'No disponible en iPhone y iPad: Safari no deja cambiar el volumen desde una web'}
            </span>
          </span>
          {pl.canSetVolume && (
            <select value={String(pl.crossfade.value)} onChange={(e) => pl.setCrossfade(+e.currentTarget.value)}>
              {[0, 2, 3, 5, 8, 12].map((n) => (
                <option key={n} value={String(n)}>
                  {n ? `${n} segundos` : 'Desactivada'}
                </option>
              ))}
            </select>
          )}
        </label>
        <label class="setting">
          <span>
            Buscar letras en internet
            <span class="s">Envía título, artista, álbum y duración a LRCLIB</span>
          </span>
          <input type="checkbox" role="switch" class="switch" checked={ly.online.value} onChange={(e) => ly.setOnline(e.currentTarget.checked)} />
        </label>
        <div class="setting">
          <span>
            Completar información
            <span class="s">
              {missing
                ? `Busca en Deezer lo que les falta a ${lib.count(missing, 'canción', 'canciones')}. Solo llena datos vacíos y envía título y artista`
                : 'Tus canciones ya tienen portada, álbum y año, o no aparecieron en Deezer'}
            </span>
          </span>
          {missing > 0 && (
            <button class="btn" disabled={!!fix.completing.value} onClick={() => attempt(fix.completeAll())}>
              Completar
            </button>
          )}
        </div>
        <div class="setting">
          <span>
            Música guardada en la app
            <span class="s">
              {size(used)} en uso{free != null ? `, ${size(free)} disponibles` : ''}
            </span>
          </span>
          {cloudIds.length > 0 && (
            <button
              class="btn"
              onClick={() =>
                confirmSheet('¿Borrar las descargas de la nube?', 'Podrás escucharlas de nuevo con conexión.', 'Borrar descargas', () =>
                  lib.dropOffline(cloudIds),
                )
              }
            >
              Borrar descargas
            </button>
          )}
        </div>
      </div>
    </>
  );
}
