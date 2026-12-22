export type TicketmakerCollectDiscardCounts = {
  /** Detalhe OK mas local não bate Salvador/Feira. */
  filteredCity: number;
  /** Local do detalhe inválido; usamos o da listagem (já filtrada por cidade). */
  locationFallbackFromListing: number;
  /** Link privado: evento montado só com dados da listagem. */
  restrictedFromListing: number;
  /** Data fora do horizonte (hoje → +45d em America/Bahia). */
  outOfCollectWindow: number;
  /** Descarte no map (cidade, externalId, etc.). */
  mapSkipped: number;
};

export function ticketmakerCollectFilteredOutTotal(
  discard: TicketmakerCollectDiscardCounts
): number {
  return (
    discard.filteredCity +
    discard.outOfCollectWindow +
    discard.mapSkipped
  );
}

export function emptyTicketmakerDiscardCounts(): TicketmakerCollectDiscardCounts {
  return {
    filteredCity: 0,
    locationFallbackFromListing: 0,
    restrictedFromListing: 0,
    outOfCollectWindow: 0,
    mapSkipped: 0,
  };
}