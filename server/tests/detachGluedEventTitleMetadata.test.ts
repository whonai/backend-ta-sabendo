import { detachGluedMetadataFromRawTitle } from '../src/utils/detachGluedEventTitleMetadata';
import { sanitizeEventTitle } from '../src/utils/sanitizePublicEventText';

describe('detachGluedMetadataFromRawTitle', () => {
  it('separa título Shotgun com pipes', () => {
    const raw =
      'SOBRADO 512 | sexta 13 dez | House | Gratuito | Sobrado 512';
    const detached = detachGluedMetadataFromRawTitle(raw);
    expect(detached.headline).toBe('SOBRADO 512');
    expect(detached.priceLabel).toBe('Gratuito');
    expect(detached.genreTags).toEqual(['House']);
    expect(detached.venueHint).toBeUndefined();
    expect(sanitizeEventTitle(raw)).toBe('Sobrado 512');
  });

  it('ignora título sem pipe', () => {
    const detached = detachGluedMetadataFromRawTitle('Samba no Pelourinho');
    expect(detached.headline).toBe('Samba no Pelourinho');
    expect(detached.priceLabel).toBeUndefined();
  });
});