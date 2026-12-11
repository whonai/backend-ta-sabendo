import {
  flyerImageBufferToDataUrl,
  mimeTypeFromImagePath,
} from '../src/services/events/flyerImageDataUrl';

describe('flyerImageDataUrl', () => {
  it('converte buffer em data URL persistente', () => {
    const buf = Buffer.alloc(128, 0xff);
    const url = flyerImageBufferToDataUrl(buf, 'image/jpeg');
    expect(url).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('infere mime a partir da extensão', () => {
    expect(mimeTypeFromImagePath('/tmp/x.PNG')).toBe('image/png');
    expect(mimeTypeFromImagePath('/tmp/x.jpg')).toBe('image/jpeg');
  });
});