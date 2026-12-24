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

test('sanitizeArtistsList descarta URL, endereço e horário', () => {
  const out = sanitizeArtistsList([
    'https://instagram.com/banda',
    'Shopping Salvador',
    'Abertura às 19h',
    'Banda Real',
  ]);
  assert.deepEqual(out, ['Banda Real']);
});

test('sanitizeArtistsList descarta frase com mais de 4 palavras', () => {
  const out = sanitizeArtistsList([
    'Show especial com convidados locais',
    'DJ Roots',
  ]);
  assert.deepEqual(out, ['DJ Roots']);
});

test('sanitizeArtistsList descarta sinopse Sympla sem nomes (Jam no Mam)', () => {
  const out = sanitizeArtistsList([
    'banda residente do projeto',
    'interpretará um repertório vibrante',
    'suingado',
  ]);
  assert.deepEqual(out, []);
});