import { CircleUserRound, Download, KeyRound, LoaderCircle, LogOut, RefreshCw, Trash2, Upload } from 'lucide-preact';
import * as lib from '../lib/library.js';
import * as acc from '../lib/account.js';
import { clientId, startLogin } from '../sources/oauth.js';
import { attempt } from './parts.jsx';
import { confirmSheet } from './menus.jsx';

const when = (at) =>
  at
    ? `Respaldado ${new Date(at).toLocaleString('es', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}`
    : 'Todavía sin respaldar';
const TEXT = {
  working: 'Respaldando…',
  expired: 'Vuelve a entrar para respaldar los últimos cambios',
  error: 'No se pudo respaldar. Revisa tu conexión',
};
const enter = (email) => attempt(startLogin('account', email));

function save() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(acc.exportFile());
  a.download = `atv-vault-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
function open() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = () => attempt(acc.importFile(input.files[0]).then(() => lib.say('Respaldo restaurado.')));
  input.click();
}

export function Account() {
  const a = acc.account.value;
  const st = acc.status.value;
  return (
    <section class="account">
      <h2>Cuenta y respaldo</h2>
      {a ? (
        <div class="source">
          <CircleUserRound size={24} strokeWidth={1.8} />
          <div class="names">
            <strong>{a.name || a.email}</strong>
            <span class="s">{a.email}</span>
            <span class="s" role="status">
              {TEXT[st] || when(a.syncedAt)}
            </span>
          </div>
          <div class="source-actions">
            {st === 'expired' ? (
              <button class="btn primary" onClick={() => enter(a.email)}>
                <KeyRound size={16} /> Volver a entrar
              </button>
            ) : (
              <button class="btn" disabled={st === 'working'} onClick={() => attempt(acc.sync())}>
                {st === 'working' ? <LoaderCircle class="spin" size={18} /> : <RefreshCw size={18} />} Respaldar ahora
              </button>
            )}
            <button
              class="btn round"
              aria-label="Salir de la cuenta"
              title="Salir"
              onClick={() =>
                confirmSheet(
                  '¿Salir de la cuenta?',
                  'La música y las playlists se quedan en este dispositivo. El respaldo se queda en tu Google Drive.',
                  'Salir',
                  acc.signOut,
                )
              }
            >
              <LogOut size={18} />
            </button>
            {st !== 'expired' && (
              <button
                class="btn round"
                aria-label="Borrar el respaldo"
                title="Borrar el respaldo"
                onClick={() =>
                  confirmSheet(
                    '¿Borrar el respaldo?',
                    'Se elimina de tu Google Drive y saldrás de la cuenta. No se puede deshacer. Lo que hay en este dispositivo no cambia.',
                    'Borrar respaldo',
                    acc.deleteBackup,
                  )
                }
              >
                <Trash2 size={18} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <p class="note">
            Entra con Google para respaldar tus playlists, favoritas, historial, fuentes y la información de tus canciones, y tenerlas en todos tus
            dispositivos. Se guarda en un espacio oculto de tu propio Google Drive. No incluye el audio ni tus contraseñas.
          </p>
          <button class="btn primary" disabled={!clientId('account')} onClick={() => enter()}>
            <CircleUserRound size={18} /> Entrar con Google
          </button>
        </>
      )}
      {acc.others.value.length > 0 && (
        <div class="setting">
          <span>
            En tus otros dispositivos
            {acc.others.value.map((s) => (
              <span class="s" key={s.device + s.name}>
                {s.name}, {lib.count(s.count, 'canción', 'canciones')} en {s.deviceName}
              </span>
            ))}
          </span>
        </div>
      )}
      <div class="setting">
        <span>
          Respaldo en archivo<span class="s">Para guardarlo tú o pasarlo a otro dispositivo sin cuenta</span>
        </span>
        <div class="source-actions">
          <button class="btn round" aria-label="Guardar respaldo en un archivo" title="Guardar en un archivo" onClick={save}>
            <Download size={18} />
          </button>
          <button class="btn round" aria-label="Restaurar desde un archivo" title="Restaurar desde un archivo" onClick={open}>
            <Upload size={18} />
          </button>
        </div>
      </div>
    </section>
  );
}
