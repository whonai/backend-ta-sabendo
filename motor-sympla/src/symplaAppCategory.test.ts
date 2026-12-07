import assert from 'node:assert/strict';
import test from 'node:test';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';

test('mapSymplaCategoryToApp festas e shows', () => {
  assert.equal(mapSymplaCategoryToApp('Festas e Shows'), 'shows');
});

test('mapSymplaCategoryToApp teatro e stand up', () => {
  assert.equal(mapSymplaCategoryToApp('Teatros e Espetáculos'), 'cultura');
  assert.equal(mapSymplaCategoryToApp('Stand Up Comedy'), 'cultura');
});

test('mapSymplaCategoryToApp religiao e workshops', () => {
  assert.equal(mapSymplaCategoryToApp('Cursos e Workshops'), 'palestras');
  assert.equal(mapSymplaCategoryToApp('Religião e Espiritualidade'), 'espiritualidade');
  assert.equal(mapSymplaCategoryToApp('Congressos e Palestras'), 'palestras');
});