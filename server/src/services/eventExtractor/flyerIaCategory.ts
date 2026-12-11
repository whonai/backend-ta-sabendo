import { classifyEventCategory } from '@ta-rolando/motor-sympla';

export type FlyerIaCategoryContext = {
  title?: string;
  description?: string;
  venueName?: string;
};

/** Gemini → categoria canônica do app. */
export function normalizeFlyerIaGeminiCategory(
  raw: string | undefined,
  context?: FlyerIaCategoryContext
): string {
  return classifyEventCategory({
    title: context?.title,
    description: context?.description,
    venueName: context?.venueName,
    rawCategory: raw,
  });
}