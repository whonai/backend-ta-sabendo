import path from 'path';

/** Catálogo IBGE enxuto (mesmo formato do PWA) — `server/data/` na raiz do processo. */
export const MUNICIPALITIES_DATA_FILE = path.join(
  process.cwd(),
  'data',
  'municipios-br.min.json'
);