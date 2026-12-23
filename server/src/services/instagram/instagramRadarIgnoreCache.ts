import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';

/** Reprocessa mídia já conhecida / eventos publicados no Radar IG (re-upsert, sem apagar engajamento). */
export function instagramRadarIgnoreCache(env: NodeJS.ProcessEnv = process.env): boolean {
  return collectIgnoreCacheFromEnv(env, ['INSTAGRAM_RADAR_IGNORE_CACHE']);
}