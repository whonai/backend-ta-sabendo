import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseFlyerLocationCandidatesFromGemini } from '../src/services/eventExtractor/flyerLocationCandidates';

describe('parseFlyerLocationCandidatesFromGemini', () => {
  it('ordena por confiança e normaliza consulta', () => {
    const rows = parseFlyerLocationCandidatesFromGemini({
      candidatos_local: [
        { consulta_normalizada: 'baixa', confianca_geo: 'BAIXA' },
        { consulta_normalizada: 'alta query', confianca_geo: 'ALTA' },
      ],
    });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].queryNormalizada, 'alta query');
    assert.equal(rows[0].geoConfidence, 'high');
  });
});