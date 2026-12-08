import { connectDb } from '../../db';
import { runInstagramRadarCollectBatch } from './instagramRadarCollectRunner';

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

/** Desligado por padrão — produção usa GitHub Actions (`collect:instagram-radar`). */
export function startInstagramRadarScheduler(): void {
  const enabled = (process.env.ENABLE_INSTAGRAM_RADAR_COLLECTOR || 'false').toLowerCase() === 'true';
  if (!enabled) {
    return;
  }

  const minutes = Number(process.env.INSTAGRAM_RADAR_INTERVAL_MINUTES || '360');
  const intervalMs = Math.max(30, minutes) * 60 * 1000;

  const tick = async () => {
    if (running) {
      // eslint-disable-next-line no-console
      console.log('[Instagram][Radar] Coleta anterior ainda em andamento — pulando tick.');
      return;
    }
    running = true;
    try {
      await connectDb();
      await runInstagramRadarCollectBatch();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[Instagram][Radar] Lote falhou', err);
    } finally {
      running = false;
    }
  };

  void tick();
  timer = setInterval(() => void tick(), intervalMs);
  // eslint-disable-next-line no-console
  console.log(`[Instagram][Radar] Scheduler ativo (a cada ${minutes} min)`);
}

export function stopInstagramRadarScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}