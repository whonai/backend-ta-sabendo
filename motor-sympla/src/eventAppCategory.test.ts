import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { classifyEventCategory, normalizeAppEventCategory } from './eventAppCategory.js';

test('normalizeAppEventCategory mapeia legados', () => {
  assert.equal(normalizeAppEventCategory('festas_shows'), 'shows');
  assert.equal(normalizeAppEventCategory('gastronomia'), 'gastronomia');
  assert.equal(normalizeAppEventCategory('Kids'), 'infantil');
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

test('classifyEventCategory stand-up cai em cultura', () => {
  assert.equal(classifyEventCategory({ title: 'Stand-up comedy com João' }), 'cultura');
});

test('classifyEventCategory congresso religioso antes de palestras', () => {
  assert.equal(
    classifyEventCategory({ title: 'Congresso de jovens cristãos' }),
    'espiritualidade'
  );
});

test('classifyEventCategory usa sympla_category sem keyword', () => {
  assert.equal(
    classifyEventCategory({
      title: 'Encontro especial',
      symplaCategory: 'Arte, Cultura e Lazer',
    }),
    'cultura'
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

test('classifyEventCategory prioriza samba/barzinho sobre igreja no local', () => {
  assert.equal(
    classifyEventCategory({
      title: 'Roda de Samba do Grupo Botequim - Última do ano!',
      venueName: 'Pátio da Igreja do Santo Antônio Além do Carmo',
      rawCategory: 'espiritualidade',
    }),
    'barzinho'
  );
  assert.equal(
    classifyEventCategory({
      title: 'Missa dominical',
      venueName: 'Igreja do Carmo',
    }),
    'espiritualidade'
  );
});