import { extractAttractionNamesFromEventTitle } from '../src/utils/extractAttractionFromEventTitle';

describe('extractAttractionNamesFromEventTitle', () => {
  it('extrai grupo em roda de samba', () => {
    expect(extractAttractionNamesFromEventTitle('Roda de Samba do Grupo Botequim')).toEqual([
      'Grupo Botequim',
    ]);
  });

  it('extrai grupo no sufixo sem conector', () => {
    expect(extractAttractionNamesFromEventTitle('Samba de Roda Grupo Menos é Mais')).toEqual([
      'Grupo Menos é Mais',
    ]);
  });
});