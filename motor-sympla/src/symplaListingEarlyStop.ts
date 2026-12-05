import {
  eventStartAfterListingWeekWindow,
  type SymplaCollectDateWindow,
} from './symplaCollectFilter.js';

export const SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE = 3;

/** Listagem cronológica: 3 eventos seguidos após hoje+N → parar paginação/scroll. */
export class SymplaListingEarlyStop {
  private consecutiveBeyondWindow = 0;
  tripped = false;

  observeStartDate(startIso: string | null | undefined, window: SymplaCollectDateWindow): void {
    if (this.tripped) return;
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