import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('npm run verify (package.json da raiz)', () => {
  const { scripts } = JSON.parse(
    readFileSync(path.join(__dirname, '../../package.json'), 'utf8')
  ) as { scripts: Record<string, string> };

  it('roda a suíte inteira do server, sem filtro de arquivos ou de nomes', () => {
    expect(scripts.verify).toMatch(/cd \.\.\/server && npm ci && npm test$/);
  });
});
