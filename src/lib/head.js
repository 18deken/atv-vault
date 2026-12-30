// Lector de archivos remotos por partes. El analizador de etiquetas pide solo los bytes que necesita, estén al
// principio o al final, y las zonas ya leídas no se vuelven a descargar.
import { AbstractRandomAccessTokenizer, EndOfStreamError } from 'strtok3/core';

const BLOCK = 64 * 1024;

// range(inicio, fin) devuelve los bytes [inicio, fin).
export function remoteFile(range, size) {
  const blocks = new Map();
  const file = {
    size,
    failure: null, // fallo de red: no significa que el archivo no tenga etiquetas
    async read(from, to) {
      const first = Math.floor(from / BLOCK);
      const last = Math.floor((to - 1) / BLOCK);
      for (let i = first; i <= last; i++) {
        if (blocks.has(i)) continue;
        let j = i;
        while (j < last && !blocks.has(j + 1)) j++;
        let part;
        try {
          part = await range(i * BLOCK, Math.min((j + 1) * BLOCK, size));
        } catch (e) {
          file.failure = e;
          throw e;
        }
        for (let k = i; k <= j; k++) blocks.set(k, part.subarray((k - i) * BLOCK, (k - i + 1) * BLOCK));
        i = j;
      }
      const out = new Uint8Array(to - from);
      for (let i = first; i <= last; i++) {
        const start = i * BLOCK;
        const b = blocks.get(i).subarray(Math.max(0, from - start), Math.max(0, to - start));
        out.set(b, Math.max(0, start - from));
      }
      return out;
    },
  };
  return file;
}
export const blobFile = (blob) => ({
  size: blob.size,
  failure: null,
  read: async (from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer()),
});

// Vista de un archivo para music-metadata. base permite saltar basura delante de las etiquetas.
export class FileTokenizer extends AbstractRandomAccessTokenizer {
  constructor(file, info, base = 0) {
    super();
    this.file = file;
    this.base = base;
    this.fileInfo = { ...info, size: file.size - base };
  }
  async readAt(target, options) {
    const n = Math.max(0, Math.min(this.fileInfo.size - options.position, options.length));
    if (n < options.length && !options.mayBeLess) throw new EndOfStreamError();
    if (n) target.set(await this.file.read(this.base + options.position, this.base + options.position + n));
    return n;
  }
}

// Posición de un bloque ID3 que no está al principio del archivo.
export async function findId3(file) {
  const b = await file.read(0, Math.min(file.size, BLOCK));
  for (let i = 1; i + 10 < b.length; i++) {
    if (
      b[i] === 73 &&
      b[i + 1] === 68 &&
      b[i + 2] === 51 &&
      b[i + 3] >= 2 &&
      b[i + 3] <= 4 &&
      b[i + 4] < 16 &&
      !((b[i + 6] | b[i + 7] | b[i + 8] | b[i + 9]) & 128)
    )
      return i;
  }
  return 0;
}
