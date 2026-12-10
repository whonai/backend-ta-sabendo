import {
  listMissingEventPublishFields,
  formatMissingEventPublishMessage,
} from '../src/services/events/validateEventForPublish';
import { isAcceptableEventImageUrl } from '../src/utils/eventImageUrl';

describe('validateEventForPublish', () => {
  it('listMissingEventPublishFields vazio para evento completo', () => {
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
    expect(missing).toEqual([]);
  });

  it('aceita capa data URL (print/organizador)', () => {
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
      imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg',
      source: 'organizer',
    });
    expect(missing).toEqual([]);
  });

  it('acusa campos em branco', () => {
    const missing = listMissingEventPublishFields({
      title: 'X',
      date: '',
      startTime: '',
      category: '',
      venueName: '',
      address: '',
      imageUrl: '',
    });
    expect(missing).toContain('date');
    expect(missing).toContain('title');
    expect(missing).toContain('imageUrl');
    expect(formatMissingEventPublishMessage(missing)).toMatch(/obrigat/i);
  });
});

describe('isAcceptableEventImageUrl', () => {
  it('aceita https e data URL', () => {
    expect(isAcceptableEventImageUrl('https://cdn.example.com/flyer.jpg')).toBe(true);
    expect(isAcceptableEventImageUrl('data:image/jpeg;base64,abcd1234567890')).toBe(true);
    expect(isAcceptableEventImageUrl('ftp://x')).toBe(false);
  });
});