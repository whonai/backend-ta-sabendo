import assert from 'node:assert/strict';
import test from 'node:test';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';

test('mapSymplaCategoryToApp festas e shows', () => {
  assert.equal(mapSymplaCategoryToApp('Festas e Shows'), 'festas_shows');
});

test('mapSymplaCategoryToApp teatro e stand up', () => {
  assert.equal(mapSymplaCategoryToApp('Teatros e Espetáculos'), 'teatro_standup');
  assert.equal(mapSymplaCategoryToApp('Stand Up Comedy'), 'teatro_standup');
});

test('mapSymplaCategoryToApp bloqueadas não mapeiam', () => {
  assert.equal(mapSymplaCategoryToApp('Cursos e Workshops'), null);
  assert.equal(mapSymplaCategoryToApp('Religião e Espiritualidade'), null);
});