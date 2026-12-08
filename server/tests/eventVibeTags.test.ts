import { classifyEventVibeTags, eventIsFree } from '../src/utils/eventVibeTags';

describe('eventIsFree', () => {
  it('detecta isFree e preços gratuitos', () => {
    expect(eventIsFree({ isFree: true, price: 'R$ 20' })).toBe(true);
    expect(eventIsFree({ price: 'Gratuito' })).toBe(true);
    expect(eventIsFree({ price: 'Entrada franca' })).toBe(true);
    expect(eventIsFree({ price: 'R$ 25' })).toBe(false);
  });
});

describe('classifyEventVibeTags', () => {
  it('marca 0800 em eventos gratuitos', () => {
    const tags = classifyEventVibeTags({
      isFree: true,
      date: '2026-12-08',
      startTime: '20:00',
      category: 'shows',
      price: 'Grátis',
    });
    expect(tags).toContain('0800');
  });

  it('Pós-trampo em dia útil no horário de bar', () => {
    const tags = classifyEventVibeTags({
      date: '2026-12-08',
      startTime: '18:30',
      category: 'barzinho',
      price: 'Couvert R$ 10',
    });
    expect(tags).toContain('Pós-trampo');
    expect(tags).toContain('Pós-aula');
  });

  it('Esquenta na sexta à noite', () => {
    const tags = classifyEventVibeTags({
      date: '2026-12-11',
      startTime: '20:00',
      category: 'shows',
      price: 'R$ 40',
    });
    expect(tags).toContain('Esquenta');
  });

  it('Domingueira no domingo à tarde', () => {
    const tags = classifyEventVibeTags({
      date: '2026-12-13',
      startTime: '15:00',
      category: 'cultura',
      price: 'R$ 10',
    });
    expect(tags).toContain('Domingueira');
    expect(tags).toContain('De boa');
  });
});