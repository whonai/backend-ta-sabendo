export type MeuBilheteTicketSectorPayload = {
  tickets?: Array<{
    type?: string;
    canSell?: boolean;
    lot?: { price?: number; name?: string };
  }>;
};

export function minTicketPriceFromMeuBilheteSectors(
  sectors: MeuBilheteTicketSectorPayload[] | null | undefined
): { priceMin?: number; isFree: boolean } {
  if (!Array.isArray(sectors) || sectors.length === 0) {
    return { isFree: false };
  }

  let min: number | undefined;
  for (const sector of sectors) {
    for (const ticket of sector.tickets ?? []) {
      if (ticket.canSell === false) continue;
      const type = String(ticket.type || '').toLowerCase();
      if (type === 'courtesy') {
        return { priceMin: 0, isFree: true };
      }
      const price = ticket.lot?.price;
      if (typeof price === 'number' && price >= 0) {
        min = min == null ? price : Math.min(min, price);
      }
    }
  }

  if (min === 0) return { priceMin: 0, isFree: true };
  return { priceMin: min, isFree: false };
}

export function formatMeuBilhetePriceLabel(parts: {
  isFree: boolean;
  priceMin?: number;
}): string {
  if (parts.isFree || parts.priceMin === 0) return 'Gratuito';
  if (parts.priceMin != null && parts.priceMin > 0) {
    const value = parts.priceMin.toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
    return `A partir de R$ ${value}`;
  }
  return 'Ingressos';
}