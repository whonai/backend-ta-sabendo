import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseSymplaEventArtists,
  symplaEventLikelyWithoutArtisticLineup,
} from './symplaEventArtistsExtraction.js';

test('parseSymplaEventArtists descarta endereço e URL', () => {
  const out = parseSymplaEventArtists({
    title: 'Festival',
    description: 'Line-up: DJ X, Rua das Flores 123 Salvador',
  });
  assert.deepEqual(out, ['DJ X']);
});

test('parseSymplaEventArtists retorna vazio em evento infantil sem line-up', () => {
  const out = parseSymplaEventArtists({
    title: 'Dia das Crianças no Parque',
    description: 'Brincadeiras e pintura de rosto das 14h às 18h.',
    appCategory: 'infantil',
  });
  assert.deepEqual(out, []);
});

test('parseSymplaEventArtists mantém line-up rotulado em feira', () => {
  const out = parseSymplaEventArtists({
    title: 'Feira Gastronômica',
    description: 'Atrações: Banda Forró da Bahia e DJ Roots',
    appCategory: 'gastronomia',
  });
  assert.deepEqual(out, ['Banda Forró da Bahia', 'DJ Roots']);
});

test('symplaEventLikelyWithoutArtisticLineup ignora título com palco quando há bloco atrações', () => {
  assert.equal(
    symplaEventLikelyWithoutArtisticLineup('Palestra motivacional', 'Line-up: MC Edu'),
    false
  );
});