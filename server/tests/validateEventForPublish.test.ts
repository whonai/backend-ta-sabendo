import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listMissingEventPublishFields,
  formatMissingEventPublishMessage,
} from '../src/services/events/validateEventForPublish';

test('listMissingEventPublishFields vazio para evento completo', () => {
  const missing = listMissingEventPublishFields({
    title: 'Show no bar',
    date: '2026-12-10',
    startTime: '21:00',
    category: 'shows',
    venueName: 'Bar da Praça',
    address: 'Rua A, 10, Centro, Feira de Santana, BA',
    municipalityIbgeId: '2910800',
    municipalityName: 'Feira de Santana',
    municipalityUf: 'BA',
    imageUrl: 'https://cdn.example.com/flyer.jpg',
  });
  assert.deepEqual(missing, []);
});

test('listMissingEventPublishFields acusa campos em branco', () => {
  const missing = listMissingEventPublishFields({
    title: 'X',
    date: '',
    startTime: '',
    category: '',
    venueName: '',
    address: '',
    imageUrl: '',
  });
  assert.ok(missing.includes('date'));
  assert.ok(missing.includes('title'));
  assert.ok(missing.includes('imageUrl'));
  assert.ok(formatMissingEventPublishMessage(missing).includes('obrigat'));
});