import {
  parseTextPublishJsonItems,
  stripMarkdownJsonFence,
  TextPublishParseError,
} from '../src/services/events/adminTextEventPublishParse';

describe('adminTextEventPublish parse', () => {
  it('remove cercas markdown', () => {
    expect(stripMarkdownJsonFence('```json\n[]\n```')).toBe('[]');
  });

  it('aceita objeto único', () => {
    const items = parseTextPublishJsonItems('{"title":"Show","date":"2026-01-01"}');
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Show');
  });

  it('aceita array na raiz', () => {
    const items = parseTextPublishJsonItems('[{"title":"A"},{"title":"B"}]');
    expect(items).toHaveLength(2);
  });

  it('aceita wrapper events', () => {
    const items = parseTextPublishJsonItems('{"events":[{"title":"X"}]}');
    expect(items).toHaveLength(1);
  });

  it('falha em JSON inválido', () => {
    expect(() => parseTextPublishJsonItems('not json')).toThrow(TextPublishParseError);
  });
});