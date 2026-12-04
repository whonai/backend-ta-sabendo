import { geminiGenerateContent, extractGeminiResponseText } from '../vision/geminiGenerateContent';

const CLASSIFY_PROMPT = `Você classifica texto OCR de flyer do Instagram.

Responda APENAS JSON: {"mode":"single"} ou {"mode":"agenda"}

- "single": UM evento (um show, uma festa, um bar) — mesmo que cite abertura + show, ou preço + horário.
- "agenda": VÁRIOS eventos distintos no mesmo dia/programação (lista com vários horários e locais/atividades diferentes).

Não explique.`;

export async function classifyFlyerModeWithGemini(
  ocrText: string
): Promise<'single' | 'agenda'> {
  const payload = await geminiGenerateContent([
    { text: CLASSIFY_PROMPT },
    { text: ocrText.slice(0, 6000) },
  ]);

  const raw = extractGeminiResponseText(payload);
  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const data = JSON.parse(jsonText) as { mode?: string };
  return data.mode === 'agenda' ? 'agenda' : 'single';
}