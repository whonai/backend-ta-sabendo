import {
  eventStartAfterListingWeekWindow,
  type SymplaCollectDateWindow,
} from './symplaCollectFilter.js';

/** Destaques futuros no topo da listagem — exige mais eventos seguidos fora da janela. */
export const SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE = 12;

/**
 * Listagem cronológica: N eventos seguidos após hoje+14d → parar scroll.
 * Contagem só após `enableAfterFirstListingPass` (equiv. “página 2”).
 */
export class SymplaListingEarlyStop {
  private consecutiveBeyondWindow = 0;
  tripped = false;
  private countingEnabled = false;

  /** Ative após o primeiro scroll/pass da vitrine (evita abortar nos destaques do topo). */
  enableAfterFirstListingPass(): void {
    this.countingEnabled = true;
  }

  observeStartDate(startIso: string | null | undefined, window: SymplaCollectDateWindow): void {
    if (this.tripped || !this.countingEnabled) return;
    if (!startIso?.trim()) {
      this.consecutiveBeyondWindow = 0;
      return;
    }
    if (eventStartAfterListingWeekWindow(startIso, window)) {
      this.consecutiveBeyondWindow += 1;
      if (this.consecutiveBeyondWindow >= SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE) {
        this.tripped = true;
      }
      return;
    }
    this.consecutiveBeyondWindow = 0;
  }
}