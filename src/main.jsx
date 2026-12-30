import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Disc3, FolderOpen, Heart, House, ListMusic, Mic2, Music, Plus, Search as SearchIcon, SquareLibrary } from 'lucide-preact';
import '@fontsource-variable/outfit';
import '@fontsource-variable/figtree';
import './style.css';
import * as lib from './lib/library.js';
import * as pl from './lib/player.js';
import * as fix from './lib/complete.js';
import * as acc from './lib/account.js';
import { finishLogin } from './sources/oauth.js';
import { BackBar, Logo, attempt, href, route } from './ui/parts.jsx';
import * as V from './ui/views.jsx';
import { Sources, chooseFolders } from './ui/sources.jsx';
import { SheetHost, sheet } from './ui/menus.jsx';
import { Bar, NowPlaying } from './ui/now.jsx';

const VIEWS = {
  inicio: V.Home,
  buscar: V.Search,
  biblioteca: V.Library,
  canciones: V.Songs,
  albumes: V.Albums,
  album: V.Album,
  artistas: V.Artists,
  artista: V.Artist,
  playlists: V.Playlists,
  playlist: V.Playlist,
  favoritas: V.Favorites,
  fuentes: Sources,
};
const PARENT = { album: 'albumes', artista: 'artistas', playlist: 'playlists' };
const inLibrary = (n) => !['inicio', 'buscar', 'fuentes'].includes(n);

const Tab = ({ to, icon: I, active, children }) => (
  <a href={href(to)} class={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
    <I size={20} /> <span>{children}</span>
  </a>
);

function Side() {
  const { name, id } = route.value;
  const on = (n) => name === n || PARENT[name] === n;
  return (
    <aside class="side">
      <a href={href('inicio')} aria-label="ATV Vault, inicio">
        <Logo class="side-logo" />
      </a>
      <nav aria-label="Principal">
        <Tab to="buscar" icon={SearchIcon} active={on('buscar')}>
          Buscar
        </Tab>
        <Tab to="inicio" icon={House} active={on('inicio')}>
          Inicio
        </Tab>
        <Tab to="fuentes" icon={FolderOpen} active={on('fuentes')}>
          Fuentes
        </Tab>
        <h2>Biblioteca</h2>
        <Tab to="artistas" icon={Mic2} active={on('artistas')}>
          Artistas
        </Tab>
        <Tab to="albumes" icon={Disc3} active={on('albumes')}>
          Álbumes
        </Tab>
        <Tab to="canciones" icon={Music} active={on('canciones')}>
          Canciones
        </Tab>
        <Tab to="favoritas" icon={Heart} active={on('favoritas')}>
          Favoritas
        </Tab>
        <h2>
          <a href={href('playlists')}>Playlists</a>
          <button class="icon" aria-label="Nueva playlist" onClick={V.newPlaylist}>
            <Plus size={18} />
          </button>
        </h2>
        {lib.playlists.value.map((p) => (
          <a key={p.id} href={href('playlist', p.id)} class={id === p.id ? 'active' : ''}>
            <ListMusic size={20} /> <span>{p.name}</span>
          </a>
        ))}
      </nav>
    </aside>
  );
}

function Tabs() {
  const n = route.value.name;
  return (
    <nav class="tabs" aria-label="Principal">
      <Tab to="inicio" icon={House} active={n === 'inicio'}>
        Inicio
      </Tab>
      <Tab to="biblioteca" icon={SquareLibrary} active={inLibrary(n)}>
        Biblioteca
      </Tab>
      <Tab to="fuentes" icon={FolderOpen} active={n === 'fuentes'}>
        Fuentes
      </Tab>
      <Tab to="buscar" icon={SearchIcon} active={n === 'buscar'}>
        Buscar
      </Tab>
    </nav>
  );
}

function Status() {
  const s = lib.scan.value;
  const d = lib.saving.value;
  const c = fix.completing.value;
  if (!s && !d && !c) return null;
  const pct = (x) => (x.total ? (x.done / x.total) * 100 : 0);
  return (
    <div class="status" role="status">
      {s && (
        <div>
          <span>{s.total ? `Leyendo ${s.name}: ${s.done} de ${s.total}` : `Buscando música en ${s.name}${s.found ? `: ${s.found}` : ''}`}</span>
          <progress value={s.total ? pct(s) : undefined} max="100" />
        </div>
      )}
      {c && (
        <div>
          <span>
            Completando información: {c.done} de {c.total}
          </span>
          <button onClick={fix.cancel}>Detener</button>
          <progress value={pct(c)} max="100" />
        </div>
      )}
      {d && (
        <div>
          <span>
            Guardando {d.done} de {d.total}
          </span>
          <button onClick={lib.cancelSaving}>Detener</button>
          <progress value={pct(d)} max="100" />
        </div>
      )}
    </div>
  );
}

const positions = new Map();
function App() {
  const main = useRef();
  const r = route.value;
  const key = `${r.name}/${r.id}`;
  useEffect(() => {
    main.current.scrollTop = positions.get(key) || 0;
    const save = () => positions.set(key, main.current?.scrollTop || 0);
    main.current.addEventListener('scroll', save, { passive: true });
    const el = main.current;
    return () => el.removeEventListener('scroll', save);
  }, [key]);
  const View = VIEWS[r.name] || V.Home;
  return (
    <div class={`app ${pl.current.value ? 'has-player' : ''}`}>
      <Side />
      <main id="main" ref={main}>
        <BackBar />
        <div class="page" key={key}>
          {lib.ready.value && <View />}
        </div>
      </main>
      <div class="dock">
        <Status />
        <Bar />
        <Tabs />
      </div>
      <NowPlaying />
      <SheetHost />
      <Toast />
    </div>
  );
}
// Un popover queda por encima de los diálogos abiertos.
function Toast() {
  const ref = useRef();
  const text = lib.toast.value;
  useEffect(() => {
    const el = ref.current;
    if (!el.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (text) el.showPopover();
  }, [text]);
  return (
    <div class="toast" popover="manual" ref={ref} role="status">
      {text}
    </div>
  );
}

addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,select,textarea,button,a') || e.metaKey || e.ctrlKey || e.altKey || sheet.value) return;
  if (e.key === ' ') pl.toggle();
  else if (e.key === 'ArrowRight') pl.seek(pl.time.value + 10);
  else if (e.key === 'ArrowLeft') pl.seek(Math.max(0, pl.time.value - 10));
  else return;
  e.preventDefault();
});

async function boot() {
  let login = null;
  try {
    login = await finishLogin();
  } catch (e) {
    lib.say(e.message);
  }
  await lib.load();
  await pl.restore();
  await acc.start();
  if (login) await afterLogin(login);
  await lib.rereadSuspicious().catch(() => {});
}

async function afterLogin({ type, auth, scope }) {
  location.hash = '#/fuentes';
  const has = (x) => !scope || scope.split(' ').includes(x);
  if (type === 'account') {
    if (!has(acc.APPDATA)) return lib.say('Faltó el permiso para guardar el respaldo. Entra de nuevo y márcalo.');
    const a = await attempt(acc.signIn(auth).then((x) => (lib.say('Tu respaldo está al día.'), x)));
    // Si la misma sesión también sirve para la música de Drive, se reconecta de una vez.
    const s = acc.account.value && has(acc.DRIVE_READ) && lib.sources.value.find((x) => x.type === 'drive' && x.accountId === acc.account.value.id);
    if (s) await reconnected(await attempt(lib.connectCloud('drive', auth)));
    return a;
  }
  if (type === 'drive' && !has(acc.DRIVE_READ)) return lib.say('Faltó el permiso para ver tus archivos. Conecta de nuevo y márcalo.');
  const s = await attempt(lib.connectCloud(type, auth));
  if (s) await reconnected(s);
  if (s && type === 'drive' && has(acc.APPDATA) && acc.account.value?.id === s.accountId) await acc.signIn(auth).catch(() => {});
}
async function reconnected(s) {
  if (!s) return;
  if (!s.folders.length) return chooseFolders(s);
  if (s.restored) await attempt(lib.rescan(s));
  else lib.say(`${s.name} está conectado.`);
}

render(<App />, document.getElementById('app'));
boot().catch((e) => lib.say(`No se pudo abrir la biblioteca: ${e.message}`));
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js');
