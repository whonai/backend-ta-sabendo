import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractSymplaEventsFromApiJson,
  isSymplaApiEventDetailComplete,
} from './symplaApiEventParser.js';

test('extractSymplaEventsFromApiJson monta evento da discovery API', () => {
  const events = extractSymplaEventsFromApiJson(
    {
      data: [
        {
          id: 99,
          slug: 'festa-centro',
          title: 'Festa Centro',
          start_date: '2025-12-31T22:00:00-03:00',
          category: { name: 'Festas e Shows' },
          address: 'Praça da Bandeira 1, Centro',
          venue_name: 'Praça',
        },
      ],
    },
    'feira-de-santana-ba',
    '2025-12-05T00:00:00.000Z'
  );
  assert.equal(events.length, 1);
  assert.equal(events[0]?.sympla_category, 'Festas e Shows');
  assert.equal(isSymplaApiEventDetailComplete(events[0]!, 'feira-de-santana-ba'), false);
});

test('listagem completa com cidade/UF confirmada dispensa página individual', () => {
  const events = extractSymplaEventsFromApiJson(
    {
      data: [
        {
          id: 100,
          slug: 'festa-centro',
          title: 'Festa Centro',
          start_date: '2025-12-31T22:00:00-03:00',
          category: { name: 'Festas e Shows' },
          location: {
            name: 'Praça',
            address: 'Praça da Bandeira 1',
            city: 'Feira de Santana',
            state: 'BA',
          },
        },
      ],
    },
    'feira-de-santana-ba',
    '2025-12-05T00:00:00.000Z'
  );
  assert.equal(events.length, 1);
  assert.equal(isSymplaApiEventDetailComplete(events[0]!, 'feira-de-santana-ba'), true);
});

test('evento Bileto discovery-bff com lat/lon direto e url bileto', () => {
  const events = extractSymplaEventsFromApiJson(
    {
      data: [
        {
          id: 50_126_867,
          name: 'MARIA RITA: REDESCOBRIR VOL.2',
          start_date: '2026-12-11T22:00:00+00:00',
          url: 'https://bileto.sympla.com.br/event/126867',
          location: {
            name: 'Concha Acústica',
            address: 'Largo do Campo Grande',
            city: 'Salvador',
            state: 'BA',
            lat: -12.9897142,
            lon: -38.5215791,
          },
          type: 'NORMAL',
        },
      ],
    },
    'salvador-ba',
    '2026-12-08T00:00:00.000Z'
  );
  assert.equal(events.length, 1);
  const ev = events[0]!;
  assert.equal(ev.external_id, 'bileto-126867');
  assert.equal(ev.ticket_url, 'https://bileto.sympla.com.br/event/126867');
  assert.equal(ev.latitude, -12.9897142);
  assert.equal(isSymplaApiEventDetailComplete(ev, 'salvador-ba'), true);
});