import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fromLyricsfile, parseLrc, withIntro } from '../src/lib/lrc.js';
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

test('LRC ampliado con tiempos por palabra', () => {
  const r = parseLrc('[00:10.00]<00:10.00>uno <00:10.50>dos');
  assert.deepEqual(r.lines, [
    {
      t: 10,
      text: 'uno dos',
      words: [
        { t: 10, text: 'uno ' },
        { t: 10.5, text: 'dos' },
      ],
    },
  ]);
  assert.deepEqual(withIntro(r.lines)[0], { t: 0, text: '' });
});
test('Lyricsfile con tiempos por palabra', () => {
  const doc = {
    lines: [
      {
        text: 'uno dos',
        start_ms: 1000,
        words: [
          { text: 'uno ', start_ms: 1000 },
          { text: 'dos', start_ms: 1500 },
        ],
      },
      { text: 'tres', start_ms: 3000 },
    ],
  };
  const r = fromLyricsfile(doc);
  assert.equal(r.lines[0].words[1].t, 1.5);
  assert.deepEqual(r.lines[1], { t: 3, text: 'tres' });
  assert.equal(fromLyricsfile({ lines: [{ text: 'x', start_ms: 0 }] }), null);
});

import { merge, stable } from '../src/lib/merge.js';
test('combinar respaldos: gana lo más reciente y no resucita lo borrado', () => {
  const a = {
    playlists: { x: { name: 'vieja', at: 1 }, y: { name: 'solo a', at: 5 }, z: { deleted: true, at: 9 } },
    favs: { k: { on: true, at: 1 } },
    history: { h: { at: 3 } },
  };
  const b = { playlists: { x: { name: 'nueva', at: 2 }, z: { name: 'z', at: 4 } }, favs: { k: { on: false, at: 2 } }, history: { h: { at: 7 } } };
  const m = merge(a, b);
  assert.equal(m.playlists.x.name, 'nueva');
  assert.equal(m.playlists.y.name, 'solo a');
  assert.equal(m.playlists.z.deleted, true);
  assert.equal(m.favs.k.on, false);
  assert.equal(m.history.h.at, 7);
  assert.equal(stable(m), stable(merge(b, a)));
  assert.equal(stable(m), stable(merge(m, a)));
});

import { pairAlbum, sameArtist, sameTitle, sure } from '../src/lib/match.js';
test('compara títulos y artistas sin acentos ni añadidos', () => {
  assert.ok(sameTitle('Canción (Remastered 2011)', 'cancion'));
  assert.ok(sameTitle("Don't stop", 'Don’t Stop'));
  assert.ok(!sameTitle('Tema (En vivo)', 'Tema'));
  assert.ok(sameArtist('Ana feat. Luis', 'ana'));
});
test('completar exige título, artista, duración y álbum', () => {
  const h = { title: 'Mar', artist: 'Ana', album: 'Uno', duration: 200 };
  const t = { title: 'mar', artist: 'Ana', album: '', duration: 202 };
  assert.equal(sure(t, [h]), h);
  assert.equal(sure({ ...t, duration: 230 }, [h]), undefined);
  assert.equal(sure({ ...t, duration: 0 }, [h]), undefined);
  assert.equal(sure({ ...t, album: 'Otro' }, [h]), undefined);
});
test('empareja un álbum por título y luego por pista', () => {
  const mine = [
    { id: 'a', title: 'Uno', duration: 100, trackNo: 1, disc: 1 },
    { id: 'b', title: 'pista 2', duration: 150, trackNo: 2, disc: 1 },
    { id: 'c', title: 'extra', duration: 90, trackNo: 9, disc: 1 },
  ];
  const theirs = [
    { title: 'Dos', duration: 151, trackNo: 2, disc: 1 },
    { title: 'Uno', duration: 101, trackNo: 1, disc: 1 },
  ];
  const r = pairAlbum(mine, theirs);
  assert.deepEqual([r.get('a')?.title, r.get('b')?.title, r.get('c')], ['Uno', 'Dos', undefined]);
});
