import { sescBahiaAdapter } from './sescBahiaAdapter';
import { sescCeAdapter } from './sescCeAdapter';
import { sescDfAdapter } from './sescDfAdapter';
import { sescGoAdapter } from './sescGoAdapter';
import { sescMgAdapter } from './sescMgAdapter';
import { sescPeAdapter } from './sescPeAdapter';
import { sescPrAdapter } from './sescPrAdapter';
import { sescRioAdapter } from './sescRioAdapter';
import { sescRsAdapter } from './sescRsAdapter';
import { sescScAdapter } from './sescScAdapter';
import { sescSpAdapter } from './sescSpAdapter';
import type { SescRegionalAdapter } from '../types';

export const SESC_REGIONAL_ADAPTERS: SescRegionalAdapter[] = [
  sescBahiaAdapter,
  sescSpAdapter,
  sescRioAdapter,
  sescMgAdapter,
  sescPeAdapter,
  sescCeAdapter,
  sescPrAdapter,
  sescRsAdapter,
  sescScAdapter,
  sescDfAdapter,
  sescGoAdapter,
];

const BY_UF = new Map(SESC_REGIONAL_ADAPTERS.map((adapter) => [adapter.uf.toUpperCase(), adapter]));

export function resolveSescAdapters(env: NodeJS.ProcessEnv = process.env): SescRegionalAdapter[] {
  const raw = env.UF?.trim().toUpperCase() || env.SESC_UF?.trim().toUpperCase() || '';
  if (!raw) return [...SESC_REGIONAL_ADAPTERS];

  const wanted = raw
    .split(/[,;\s]+/)
    .map((uf) => uf.trim())
    .filter(Boolean);

  if (wanted.length === 0) return [...SESC_REGIONAL_ADAPTERS];

  const selected: SescRegionalAdapter[] = [];
  for (const uf of wanted) {
    const adapter = BY_UF.get(uf);
    if (adapter) selected.push(adapter);
    else console.warn(`[collect:sesc] UF sem adaptador registrado: ${uf}`);
  }
  return selected;
}