import { extractApifyVenueDraftFromRows } from '../src/instagram/apifyProfileVenueExtract';

describe('apifyProfileVenueExtract', () => {
  const owner = {
    username: 'bar_exemplo',
    fullName: 'Bar Exemplo',
    biography: 'Música ao vivo',
    externalUrl: 'https://linktr.ee/bar',
  };

  it('pista 1: locationName + lat/lng no post', () => {
    const draft = extractApifyVenueDraftFromRows(
      [
        {
          ownerUsername: 'bar_exemplo',
          owner,
          locationName: 'Varandinha Music Bar, Feira de Santana',
          lat: -12.24,
          lng: -38.95,
        },
      ],
      'bar_exemplo'
    );
    expect(draft?.locationTrack).toBe('post_location');
    expect(draft?.coordinates?.lat).toBe(-12.24);
  });

  it('pula pista 1 se post sem lat/lng e usa pista 2 (bio)', () => {
    const draft = extractApifyVenueDraftFromRows(
      [
        {
          ownerUsername: 'bar_exemplo',
          owner: {
            ...owner,
            biography: 'Show hoje!\nRua das Flores, 123 — Feira de Santana',
          },
          locationName: 'Só nome sem coords',
        },
      ],
      'bar_exemplo'
    );
    expect(draft?.locationTrack).toBe('bio_address');
    expect(draft?.address).toContain('Rua das Flores');
  });

  it('pista 3: link da bio com coords no Google Maps', () => {
    const draft = extractApifyVenueDraftFromRows(
      [
        {
          ownerUsername: 'bar_exemplo',
          owner: {
            ...owner,
            biography: 'Agende pelo link',
            externalUrl: 'https://maps.google.com/?q=-12.24,-38.95',
          },
        },
      ],
      'bar_exemplo'
    );
    expect(draft?.locationTrack).toBe('bio_link');
    expect(draft?.coordinates?.lat).toBe(-12.24);
  });
});