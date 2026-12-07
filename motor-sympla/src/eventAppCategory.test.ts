import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { classifyEventCategory, normalizeAppEventCategory } from './eventAppCategory.js';

test('normalizeAppEventCategory mapeia legados', () => {
  assert.equal(normalizeAppEventCategory('festas_shows'), 'shows');
  assert.equal(normalizeAppEventCategory('gastronomia'), 'barzinho');
  assert.equal(normalizeAppEventCategory('teatro_standup'), 'cultura');
  assert.equal(normalizeAppEventCategory('teatro_arte'), 'cultura');
  assert.equal(normalizeAppEventCategory('ar_livre'), 'esporte');
});

test('classifyEventCategory detecta mostra de cinema', () => {
  const cat = classifyEventCategory({
    title: '4ª Mostra CinePCD',
    rawCategory: 'shows',
  });
  assert.equal(cat, 'cultura');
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

test('classifyEventCategory detecta espiritualidade e palestras', () => {
  assert.equal(classifyEventCategory({ title: 'Culto de louvor e adoração' }), 'espiritualidade');
  assert.equal(classifyEventCategory({ title: 'Workshop de vendas' }), 'palestras');
  assert.equal(
    classifyEventCategory({ symplaCategory: 'Religião e Espiritualidade', title: 'Encontro' }),
    'espiritualidade'
  );
});