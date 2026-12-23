import { sanitizeArtistsList } from '../src/utils/sanitizeArtistsList';

describe('sanitizeArtistsList', () => {
  it('separa múltiplos artistas e remove observações', () => {
    expect(
      sanitizeArtistsList([
        'Liniker & Maria Bethânia',
        'Abertura dos portões às 19h — ingressos sujeito a alteração',
      ])
    ).toEqual(['Liniker', 'Maria Bethânia']);
  });

  it('divide feat, vírgulas e line-up', () => {
    expect(
      sanitizeArtistsList('Line-up: DJ Killa, Banda Teste feat. MC Flow + DJ Z')
    ).toEqual(expect.arrayContaining(['DJ Killa', 'Banda Teste', 'MC Flow', 'DJ Z']));
  });

  it('descarta frases longas de aviso', () => {
    expect(
      sanitizeArtistsList([
        'Proibido entrar com bebidas — classificação indicativa 18 anos',
      ])
    ).toEqual([]);
  });

  it('descarta URL, local e metadados de ingresso', () => {
    expect(
      sanitizeArtistsList([
        'www.sympla.com.br/evento',
        'Avenida Caminho das Árvores',
        'Ingressos: gratuito',
        'Orquestra ABC',
      ])
    ).toEqual(['Orquestra ABC']);
  });
});