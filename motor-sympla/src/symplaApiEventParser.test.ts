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
  assert.equal(isSymplaApiEventDetailComplete(events[0]!), true);
});