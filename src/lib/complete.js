// Completa los datos vacíos de la biblioteca con Deezer. Nunca cambia un dato que ya existe.
import { signal } from '@preact/signals';
import * as db from './db.js';
import * as lib from './library.js';
import { searchSongs, songDetails } from './deezer.js';
import { cleanTitle, mainArtist, sure } from './match.js';

export const completing = signal(null); // { done, total }
const tried = signal(new Set());
db.getKV('dzTried', []).then((l) => (tried.value = new Set(l)));

const lacks = (t) => !t.album || !t.year || !lib.hasCover(t);
export const incomplete = () => [...lib.tracks.value.values()].filter((t) => t.artist && t.title && lacks(t) && !tried.value.has(t.id));

let stop = false;
export const cancel = () => (stop = true);
export async function completeAll() {
  if (completing.value) return;
  const list = incomplete();
  const seen = new Set(tried.value);
  stop = false;
  let done = 0;
  let fixed = 0;
  let batch = [];
  const flush = async () => {
    const b = batch;
    batch = [];
    if (b.length) await lib.editTracks(b);
    await db.setKV('dzTried', [...seen]);
  };
  completing.value = { done, total: list.length };
  try {
    for (const { id } of list) {
      if (stop) break;
      const t = lib.tracks.value.get(id);
      // Sin duración conocida no hay forma segura de confirmar que es la misma grabación.
      if (t?.duration > 0) {
        const hit = sure(t, await searchSongs(cleanTitle(t.title), mainArtist(t.artist), true));
        if (hit) {
          const d = await songDetails(hit);
          const changes = {};
          for (const f of ['album', 'albumArtist', 'year', 'genre', 'trackNo']) if (!t[f] && d[f]) changes[f] = d[f];
          // El artista del álbum solo se añade junto con el álbum, para no separar canciones ya agrupadas.
          if (t.album) delete changes.albumArtist;
          if (changes.album) changes.disc = d.disc;
          if (!lib.hasCover(t) && d.cover) changes.cover = d.cover;
          if (Object.keys(changes).length) {
            batch.push({ t, changes });
            fixed++;
          }
        }
        seen.add(id);
      }
      completing.value = { done: ++done, total: list.length };
      if (batch.length >= 10) await flush();
    }
  } finally {
    await flush();
    tried.value = seen;
    completing.value = null;
  }
  lib.say(fixed ? `Se completaron ${lib.count(fixed, 'canción', 'canciones')}.` : 'No hubo coincidencias seguras. Puedes buscarlas una por una.');
}
