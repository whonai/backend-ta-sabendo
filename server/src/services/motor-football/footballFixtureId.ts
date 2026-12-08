import { createHash } from 'node:crypto';

/** ID numérico estável para `externalId` / `fixture.id` a partir de chaves string do provedor. */
export function stableNumericFixtureId(seed: string): number {
  const digest = createHash('sha256').update(seed).digest();
  const n = digest.readUInt32BE(0);
  return n === 0 ? 1 : n;
}