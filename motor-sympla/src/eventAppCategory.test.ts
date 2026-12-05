import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { classifyEventCategory, normalizeAppEventCategory } from './eventAppCategory.js';

test('normalizeAppEventCategory mapeia legados', () => {
  assert.equal(normalizeAppEventCategory('festas_shows'), 'shows');
  assert.equal(normalizeAppEventCategory('gastronomia'), 'barzinho');
  assert.equal(normalizeAppEventCategory('teatro_standup'), 'teatro_arte');
});

test('classifyEventCategory detecta mostra de cinema', () => {
  const cat = classifyEventCategory({
    title: '4ª Mostra CinePCD',
    rawCategory: 'shows',
  });
  assert.equal(cat, 'teatro_arte');
});

test('classifyEventCategory detecta infantil', () => {
  assert.equal(
    classifyEventCategory({ title: 'Contação de histórias para crianças' }),
    'infantil'
  );
});

test('classifyEventCategory detecta barzinho', () => {
  assert.equal(
    classifyEventCategory({ title: 'Voz e violão no boteco', symplaCategory: 'Gastronomia' }),
    'barzinho'
  );
});