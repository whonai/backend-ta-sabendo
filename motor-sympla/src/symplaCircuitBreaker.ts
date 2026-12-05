const RATE_LIMIT_STATUSES = new Set([403, 429]);

export const SYMPLA_CIRCUIT_BREAKER_THRESHOLD = 2;

export class SymplaCircuitBreaker {
  private consecutiveRateLimitSignals = 0;
  tripped = false;

  recordHttpStatus(status: number | undefined): void {
    if (this.tripped) return;
    if (status != null && RATE_LIMIT_STATUSES.has(status)) {
      this.consecutiveRateLimitSignals += 1;
      if (this.consecutiveRateLimitSignals >= SYMPLA_CIRCUIT_BREAKER_THRESHOLD) {
        this.tripped = true;
      }
      return;
    }
    if (status != null && status >= 200 && status < 300) {
      this.consecutiveRateLimitSignals = 0;
    }
  }

  recordWafSignal(): void {
    if (this.tripped) return;
    this.consecutiveRateLimitSignals += 1;
    if (this.consecutiveRateLimitSignals >= SYMPLA_CIRCUIT_BREAKER_THRESHOLD) {
      this.tripped = true;
    }
  }

  resetOnSuccess(): void {
    this.consecutiveRateLimitSignals = 0;
  }
}