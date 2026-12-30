// Inicio de sesión de las nubes, sin servidor propio: los tokens solo se guardan en este navegador.
import { CLIENT_IDS } from '../config.js';

export class AuthError extends Error {}

const PROVIDERS = {
  drive: {
    // Google no permite PKCE sin secreto en clientes web, por eso se usa el flujo de token (dura 1 hora).
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    params: { response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.readonly', include_granted_scopes: 'true' },
  },
  // La cuenta de respaldo solo pide la carpeta oculta de esta app en Drive, no tus archivos.
  account: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    params: { response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.appdata', include_granted_scopes: 'true' },
  },
  dropbox: {
    authorize: 'https://www.dropbox.com/oauth2/authorize',
    token: 'https://api.dropboxapi.com/oauth2/token',
    params: { response_type: 'code', token_access_type: 'offline', scope: 'account_info.read files.metadata.read files.content.read' },
  },
  onedrive: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    params: { response_type: 'code', response_mode: 'query', scope: 'Files.Read offline_access' },
  },
};

export const redirectUri = () => location.origin + location.pathname;
const idName = (type) => (type === 'account' ? 'drive' : type);
export const clientId = (type) => CLIENT_IDS[idName(type)] || localStorage.getItem(`vault-client-${idName(type)}`) || '';
export const setClientId = (type, id) => localStorage.setItem(`vault-client-${idName(type)}`, id.trim());

const b64 = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export async function startLogin(type, hint, extraScope = '') {
  const p = PROVIDERS[type];
  const state = random();
  const verifier = random();
  const q = new URLSearchParams({ client_id: clientId(type), redirect_uri: redirectUri(), state, ...p.params });
  if (extraScope) q.set('scope', `${p.params.scope} ${extraScope}`);
  if (p.token) {
    q.set('code_challenge', b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))));
    q.set('code_challenge_method', 'S256');
  }
  if (hint && type !== 'dropbox') q.set('login_hint', hint);
  localStorage.setItem('vault-login', JSON.stringify({ type, state, verifier }));
  location.assign(`${p.authorize}?${q}`);
}

const toAuth = (t, old = {}) => ({
  access: t.access_token,
  refresh: t.refresh_token || old.refresh || '',
  expires: Date.now() + (Number(t.expires_in) || 3600) * 1000,
});

async function tokenCall(type, body) {
  const r = await fetch(PROVIDERS[type].token, { method: 'POST', body: new URLSearchParams({ client_id: clientId(type), ...body }) });
  if (r.status >= 500) throw new Error('El servicio no responde. Intenta más tarde.');
  if (!r.ok) throw new AuthError('La sesión caducó');
  return r.json();
}

// Devuelve { type, auth } si la página se abrió como regreso de un inicio de sesión.
export async function finishLogin() {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const got = query.has('state') ? query : hash.has('state') ? hash : null;
  if (!got) return null;
  history.replaceState(null, '', redirectUri());
  const saved = JSON.parse(localStorage.getItem('vault-login') || 'null');
  localStorage.removeItem('vault-login');
  if (!saved || saved.state !== got.get('state')) throw new Error('El inicio de sesión no coincide con el que abrió esta app. Vuelve a conectar.');
  if (got.has('error'))
    throw new Error(
      got.get('error') === 'access_denied' ? 'No diste permiso, así que la nube no se conectó.' : `La nube respondió: ${got.get('error')}`,
    );
  const { type, verifier } = saved;
  if (got.has('access_token')) return { type, auth: toAuth(Object.fromEntries(got)), scope: got.get('scope') || '' };
  const t = await tokenCall(type, { grant_type: 'authorization_code', code: got.get('code'), redirect_uri: redirectUri(), code_verifier: verifier });
  return { type, auth: toAuth(t), scope: t.scope || '' };
}

const refreshing = new Map();

export async function accessToken(source, save) {
  if (source.auth?.expires > Date.now() + 60_000) return source.auth.access;
  if (!source.auth?.refresh) throw new AuthError('La sesión caducó');
  if (!refreshing.has(source.id)) {
    refreshing.set(
      source.id,
      tokenCall(source.type, { grant_type: 'refresh_token', refresh_token: source.auth.refresh })
        .then(async (t) => {
          source.auth = toAuth(t, source.auth);
          await save(source);
        })
        .finally(() => refreshing.delete(source.id)),
    );
  }
  await refreshing.get(source.id);
  return source.auth.access;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// fetch con token, reintentos y errores entendibles.
export async function api(source, save, url, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(source, save);
    let r;
    try {
      r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
    } catch (e) {
      if (attempt < 2 && navigator.onLine) {
        await wait(800 * (attempt + 1));
        continue;
      }
      throw new Error('No hay conexión con la nube.');
    }
    if (r.ok) return r;
    // Google frena las ráfagas con un 403, no con un 429.
    const slow = r.status === 403 && /rateLimitExceeded/i.test(await r.clone().text());
    if (r.status === 401) {
      if (attempt === 0 && source.auth.refresh) {
        source.auth.expires = 0;
        continue;
      }
      throw new AuthError('La sesión caducó');
    }
    if ((slow || r.status === 429 || r.status >= 500) && attempt < 5) {
      await wait((Number(r.headers.get('Retry-After')) || 2 ** attempt * (1 + Math.random() / 2)) * 1000);
      continue;
    }
    if (r.status === 404 || r.status === 409) throw new Error('El archivo o la carpeta ya no está en la nube.');
    throw new Error(`La nube respondió con un error (${r.status}).`);
  }
}
