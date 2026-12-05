import { classifyEventCategory } from '@ta-rolando/motor-sympla';

/** Gemini → categoria canônica do app. */
export function normalizeFlyerIaGeminiCategory(
  raw: string | undefined,
  context?: { title?: string }
): string {
  return classifyEventCategory({
    title: context?.title,
    rawCategory: raw,
  });
}