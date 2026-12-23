import { mapTicketmakerEventToEventDraft } from '../src/services/motor-ticketmaker/mapTicketmakerEventToEventDoc';
import { TICKETMAKER_ARTISTS_REVIEW_REASON } from '../src/services/motor-ticketmaker/ticketmakerResolveEventArtists';

jest.mock('../src/services/motor-ticketmaker/ticketmakerResolveEventArtists', () => ({
  TICKETMAKER_ARTISTS_REVIEW_REASON:
    'Line-up não identificado automaticamente (TicketMaker — revisar descrição ou flyer).',
  resolveTicketmakerEventArtists: jest.fn(),
}));

const resolveArtists = jest.requireMock(
  '../src/services/motor-ticketmaker/ticketmakerResolveEventArtists'
).resolveTicketmakerEventArtists as jest.Mock;

describe('mapTicketmakerEventToEventDraft artists', () => {
  const baseEvent = {
    externalId: '29812-441',
    title: 'Depois da Fé - Edição Bonfim 2027',
    description: 'Atrações: DJ Malu',
    date: new Date('2027-02-14T11:00:00.000Z'),
    timeTbd: false,
    imageUrl: 'https://organizador.ticketmaker.com.br/banner.jpeg',
    sourceUrl: 'https://vendas.ticketmaker.com.br/evento/depois-da-fe-edicao-bonfim-2027/29812-441',
    locationText: 'Campo Grande - Bonfim - Salvador/BA',
    citySlug: 'salvador-ba' as const,
    venueName: 'Campo Grande - Bonfim',
    address: 'Campo Grande - Bonfim - Salvador/BA',
    lat: -12.923456,
    lng: -38.508912,
    isFree: false,
    priceText: 'Ingressos',
    contentHash: 'fixture-hash',
  };

  beforeEach(() => {
    process.env.TICKETMAKER_DRY_RUN = '1';
    resolveArtists.mockReset();
  });

  it('publica com artists do Gemini', async () => {
    resolveArtists.mockResolvedValue({
      artists: ['DJ Malu Salvador', 'Banda Raízes do Pelô'],
      needsArtistReview: false,
      geminiUsed: true,
    });

    const mapped = await mapTicketmakerEventToEventDraft(baseEvent, new Date().toISOString());
    expect(mapped.outcome).toBe('published');
    expect(mapped.draft.status).toBe('published');
    expect(mapped.draft.artists).toEqual(['DJ Malu Salvador', 'Banda Raízes do Pelô']);
    expect(mapped.draft.reviewReason).toBeUndefined();
  });

  it('pendencia revisão quando artists vazio', async () => {
    resolveArtists.mockResolvedValue({
      artists: [],
      needsArtistReview: true,
      geminiUsed: true,
    });

    const mapped = await mapTicketmakerEventToEventDraft(baseEvent, new Date().toISOString());
    expect(mapped.draft.status).toBe('pending');
    expect(mapped.draft.artists).toEqual([]);
    expect(mapped.draft.reviewReason).toBe(TICKETMAKER_ARTISTS_REVIEW_REASON);
    expect(mapped.draft.incompleteFields).toEqual(['artists']);
  });
});