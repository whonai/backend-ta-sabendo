const FREE_MARKERS = [
  'gratuito',
  'gratuita',
  'entrada franca',
  'entrada gratuita',
  'ingresso gratuito',
  'sem custo',
  'r$ 0',
  'r$0',
  'rs 0',
];

export function detectSescIsFree(priceText: string, extraText = ''): boolean {
  const folded = `${priceText} ${extraText}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (FREE_MARKERS.some((marker) => folded.includes(marker))) return true;

  const moneyMatch = folded.match(/r\$\s*([\d.,]+)/);
  if (moneyMatch) {
    const value = Number.parseFloat(moneyMatch[1]!.replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(value) && value === 0) return true;
  }

  return false;
}