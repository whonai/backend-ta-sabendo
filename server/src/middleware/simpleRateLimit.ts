import type { Request, Response, NextFunction } from 'express';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export type SimpleRateLimitOptions = {
  windowMs: number;
  max: number;
  keyPrefix?: string;
  message?: string;
};

function clientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const ipRaw =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '') ||
    req.socket.remoteAddress ||
    'unknown';
  return ipRaw;
}

/** Rate limit em memória — suficiente para MVP anti-spam em instância única. */
export function simpleRateLimit(options: SimpleRateLimitOptions) {
  const {
    windowMs,
    max,
    keyPrefix = '',
    message = 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
  } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${keyPrefix}${clientKey(req)}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({ message });
      return;
    }
    next();
  };
}