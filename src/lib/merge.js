// Combina dos copias de la información del usuario. Gana el cambio más reciente de cada elemento.
const newer = (a, b) => (!a ? b : !b ? a : (b.at || 0) > (a.at || 0) ? b : a);
function byKey(a = {}, b = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = newer(a[k], b[k]);
  return out;
}
export const EMPTY = { v: 1, playlists: {}, favs: {}, sources: {}, history: {}, edits: {} };

export function merge(a, b) {
  const history = byKey(a?.history, b?.history);
  const recent = Object.entries(history)
    .sort((x, y) => y[1].at - x[1].at)
    .slice(0, 200);
  return {
    v: 1,
    playlists: byKey(a?.playlists, b?.playlists),
    favs: byKey(a?.favs, b?.favs),
    sources: byKey(a?.sources, b?.sources),
    history: Object.fromEntries(recent),
    edits: byKey(a?.edits, b?.edits),
  };
}
// Texto igual para contenido igual, sin importar el orden de las claves.
export const stable = (v) =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .filter((k) => v[k] !== undefined)
          .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
          .join(',')}}`
      : JSON.stringify(v ?? null);
