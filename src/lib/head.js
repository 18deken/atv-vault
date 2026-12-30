// Lee solo la parte de un archivo remoto que contiene las etiquetas, sin descargar la canción completa.
// range(inicio, fin) devuelve los bytes [inicio, fin).
const MAX = 6 * 1024 * 1024;
const FIRST = 64 * 1024;
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

export function id3Size(b) {
  if (b.length < 10 || ascii(b, 0, 3) !== 'ID3') return 0;
  return 10 + ((b[6] & 127) << 21) + ((b[7] & 127) << 14) + ((b[8] & 127) << 7) + (b[9] & 127) + (b[5] & 16 ? 10 : 0);
}

export async function readHead(range, size, ext) {
  let buf = await range(0, Math.min(FIRST, size || FIRST));
  const total = size || Infinity;
  const grow = async (end) => {
    end = Math.min(end, total);
    if (end <= buf.length) return;
    if (end > MAX) throw new Error('Etiquetas demasiado grandes');
    const more = await range(buf.length, end);
    const joined = new Uint8Array(buf.length + more.length);
    joined.set(buf);
    joined.set(more, buf.length);
    buf = joined;
  };

  if (ext === 'm4a' || ext === 'mp4' || ext === 'm4b') {
    // El índice (moov) puede estar al final del archivo, después del audio.
    const parts = [];
    let pos = 0;
    for (let i = 0; i < 16 && pos + 8 <= total; i++) {
      const h = pos + 16 <= buf.length ? buf.subarray(pos, pos + 16) : await range(pos, Math.min(pos + 16, total));
      if (h.length < 8) break;
      let len = be32(h, 0);
      const type = ascii(h, 4, 4);
      if (len === 1) len = be32(h, 8) * 2 ** 32 + be32(h, 12);
      if (len === 0) len = total - pos;
      if (len < 8) break;
      if (type === 'ftyp' || type === 'moov') {
        if (len > MAX) throw new Error('Etiquetas demasiado grandes');
        parts.push(pos + len <= buf.length ? buf.slice(pos, pos + len) : await range(pos, pos + len));
        if (type === 'moov') break;
      }
      pos += len;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }

  const start = id3Size(buf);
  if (start) await grow(start + 16 * 1024);
  if (ascii(buf, start, 4) === 'fLaC') {
    let pos = start + 4;
    for (let last = false; !last;) {
      await grow(pos + 4);
      if (pos + 4 > buf.length) break;
      last = (buf[pos] & 128) !== 0;
      pos += 4 + ((buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]);
      await grow(pos);
    }
  } else if (ext === 'ogg' || ext === 'opus' || ext === 'oga') await grow(512 * 1024);
  return buf;
}
