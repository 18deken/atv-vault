// Comparación de títulos y artistas entre la biblioteca y catálogos externos.
export const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

// Quita añadidos que suelen impedir la coincidencia: versión, remasterización o colaboraciones.
export const cleanTitle = (s) =>
  s
    .replace(
      /\s*[([](?:[^)\]]*\b(?:remaster(?:ed|izad[oa])?|feat|ft|featuring|con|with|explicit|official|oficial|audio|video|lyrics?|letra|mono|stereo|bonus)\b[^)\]]*)[)\]]/gi,
      '',
    )
    .replace(/\s+-\s+.*\b(?:remaster(?:ed|izad[oa])?|mono|stereo|bonus track)\b.*$/i, '')
    .trim() || s;
export const mainArtist = (s) => s.split(/\s*(?:;|,|\/|\s&\s|\s(?:feat|ft|featuring)\.?\s)\s*/i)[0].trim() || s;

const key = (s) =>
  fold(cleanTitle(String(s || '')))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export const sameTitle = (a, b) => !!key(a) && key(a) === key(b);
export const sameArtist = (a, b) => !!key(a) && (key(mainArtist(a)) === key(mainArtist(b)) || key(a) === key(b));
const near = (a, b, s) => !a || !b || Math.abs(a - b) <= s;

// Empareja las canciones de un álbum con las del catálogo. Cada una se usa una sola vez.
export function pairAlbum(mine, theirs) {
  const left = new Set(theirs);
  const out = new Map();
  const take = (test) => {
    for (const t of mine) {
      if (out.has(t.id)) continue;
      const hit = [...left].find((x) => test(t, x));
      if (!hit) continue;
      left.delete(hit);
      out.set(t.id, hit);
    }
  };
  take((t, x) => sameTitle(t.title, x.title) && near(t.duration, x.duration, 6));
  take((t, x) => t.trackNo && t.trackNo === x.trackNo && t.disc === x.disc && t.duration && near(t.duration, x.duration, 3));
  return out;
}

// Coincidencia segura para completar sin preguntar: mismo título, mismo artista y casi la misma duración.
export function sure(t, hits) {
  const ok = hits.filter((h) => sameTitle(t.title, h.title) && sameArtist(t.artist, h.artist) && t.duration > 0 && near(t.duration, h.duration, 4));
  return t.album ? ok.find((h) => sameTitle(t.album, h.album)) : ok[0];
}
