import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeArtistsList } from './sanitizeArtistsList.js';

test('sanitizeArtistsList separa artistas e descarta observação', () => {
  const out = sanitizeArtistsList([
    'Banda A e Banda B',
    'Atenção: lote promocional encerra amanhã',
  ]);
  assert.deepEqual(out, ['Banda A', 'Banda B']);
});

test('sanitizeArtistsList aceita part e &', () => {
  const out = sanitizeArtistsList('DJ X part. DJ Y & Live Act');
  assert.deepEqual(out, ['DJ X', 'DJ Y', 'Live Act']);
});