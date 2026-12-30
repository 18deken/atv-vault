// Convierte texto LRC en líneas con tiempo. Sin marcas de tiempo devuelve texto plano.
// Cada línea: { t, text, words? } y cada palabra: { t, text }, con los tiempos en segundos.
const STAMP = String.raw`(\d+):(\d{1,2}(?:[.:]\d{1,3})?)`;
const seconds = (m, s) => +m * 60 + parseFloat(s.replace(':', '.'));

export function parseLrc(text) {
  const lines = [];
  let offset = 0;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    if (/^\[(ti|ar|al|by|re|ve|length|au):/i.test(raw)) continue;
    const stamps = [...raw.matchAll(new RegExp(String.raw`\[${STAMP}\]`, 'g'))];
    if (!stamps.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, '');
    const at = (m, s) => Math.max(0, seconds(m, s) - offset);
    // LRC ampliado: <mm:ss.xx> delante de cada palabra.
    const words = [...body.matchAll(new RegExp(String.raw`<${STAMP}>([^<]*)`, 'g'))]
      .map((w) => ({ t: at(w[1], w[2]), text: w[3] }))
      .filter((w) => w.text.trim());
    const plain = body.replace(/<\d+:[\d.:]+>/g, '').trim();
    for (const s of stamps) lines.push({ t: at(s[1], s[2]), text: plain, ...(words.length > 1 && stamps.length === 1 ? { words } : {}) });
  }
  if (lines.length) return { synced: true, lines: lines.sort((a, b) => a.t - b.t) };
  const plain = text.trim();
  return plain ? { synced: false, lines: plain.split(/\r?\n/).map((t) => ({ text: t.trim() })) } : null;
}

// Documento Lyricsfile de LRCLIB ya leído como objeto. Solo interesa si trae tiempos por palabra.
export function fromLyricsfile(doc) {
  if (!doc?.lines?.some?.((l) => l.words?.length)) return null;
  const s = (ms) => (Number(ms) || 0) / 1000;
  const lines = doc.lines.map((l) => {
    const words = (l.words || []).map((w) => ({ t: s(w.start_ms), text: String(w.text ?? '') }));
    return {
      t: s(l.start_ms ?? l.words?.[0]?.start_ms),
      text: String(l.text ?? words.map((w) => w.text).join('')).trim(),
      ...(words.length > 1 ? { words } : {}),
    };
  });
  return { synced: true, lines: lines.sort((a, b) => a.t - b.t) };
}

// Añade una pausa al principio cuando la letra tarda en empezar.
export const withIntro = (lines) => (lines[0]?.t > 4 && lines[0].text ? [{ t: 0, text: '' }, ...lines] : lines);
