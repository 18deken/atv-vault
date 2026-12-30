// Convierte texto LRC en líneas con tiempo. Sin marcas de tiempo devuelve texto plano.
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
    const stamps = [...raw.matchAll(/\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const words = raw
      .replace(/\[[^\]]*\]/g, '')
      .replace(/<\d+:[\d.]+>/g, '')
      .trim();
    for (const s of stamps) lines.push({ t: Math.max(0, +s[1] * 60 + parseFloat(s[2].replace(':', '.')) - offset), text: words });
  }
  if (lines.length) return { synced: true, lines: lines.sort((a, b) => a.t - b.t) };
  const plain = text.trim();
  return plain ? { synced: false, lines: plain.split(/\r?\n/).map((t) => ({ text: t.trim() })) } : null;
}
