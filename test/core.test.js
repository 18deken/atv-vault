import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseLrc } from '../src/lib/lrc.js';
import { readHead } from '../src/lib/head.js';
import { guess, isAudio } from '../src/lib/names.js';
import { md5 } from '../src/sources/subsonic.js';

test('md5 coincide con la referencia', () => {
  for (const s of ['', 'abc', 'sesamec19b2d', 'ñandú 🎵', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(200)])
    assert.equal(md5(s), createHash('md5').update(s).digest('hex'));
});
test('LRC con marcas repetidas y desfase', () => {
  const r = parseLrc('[ti:x]\n[offset:500]\n[00:10.50][00:20.50]hola\n[00:05]antes');
  assert.deepEqual(r, {
    synced: true,
    lines: [
      { t: 4.5, text: 'antes' },
      { t: 10, text: 'hola' },
      { t: 20, text: 'hola' },
    ],
  });
  assert.equal(parseLrc('solo\ntexto').synced, false);
  assert.equal(parseLrc('  '), null);
});
test('deduce nombres desde la ruta', () => {
  assert.deepEqual(guess('Música/Café/Luz/03 - Amanecer.mp3'), { title: 'Amanecer', artist: 'Café', album: 'Luz', trackNo: 3 });
  assert.deepEqual(guess('Música/Ana - Mar.flac'), { title: 'Mar', artist: 'Ana', album: '', trackNo: 0 });
  assert.equal(guess('Música/1979.mp3').title, '1979');
  assert.equal(guess('Música/99 Luces.mp3').title, 'Luces');
  assert.equal(isAudio('._x.mp3'), false);
});
test('lee solo el inicio y el índice final de un m4a', async () => {
  const box = (t, n) => {
    const b = new Uint8Array(n);
    new DataView(b.buffer).setUint32(0, n);
    b.set(
      [...t].map((c) => c.charCodeAt(0)),
      4,
    );
    return b;
  };
  const file = Buffer.concat([box('ftyp', 32), box('mdat', 900_000), box('moov', 5000)]);
  let read = 0;
  const out = await readHead(
    async (a, b) => {
      read += b - a;
      return new Uint8Array(file.subarray(a, b));
    },
    file.length,
    'm4a',
  );
  assert.equal(out.length, 5032);
  assert.ok(read < 75_000);
});
test('amplía la lectura cuando las etiquetas ID3 son grandes', async () => {
  const file = new Uint8Array(500_000);
  file.set([73, 68, 51, 3, 0, 0, 0, 12, 0, 0]); // 196 608 bytes de etiquetas
  const out = await readHead(async (a, b) => file.slice(a, b), file.length, 'mp3');
  assert.equal(out.length, 196_608 + 10 + 16_384);
});
