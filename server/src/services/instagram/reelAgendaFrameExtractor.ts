import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { downloadToFile, ensureDir } from '../../utils/mediaDownload';
import { buildReelFrameTimestamps } from './reelFrameSampling';

const DEFAULT_REEL_FRAME_SAMPLE_COUNT = 12;
const DEFAULT_REEL_MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const DEFAULT_REEL_FRAME_EDGE_PX = 720;

function envInt(name: string, fallback: number, min: number, max: number): number {
  const n = Number(process.env[name]);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function reelFrameSampleCount(): number {
  return envInt('REEL_FRAME_SAMPLE_COUNT', DEFAULT_REEL_FRAME_SAMPLE_COUNT, 4, 24);
}

export function reelMaxVideoBytes(): number {
  return envInt('REEL_MAX_VIDEO_BYTES', DEFAULT_REEL_MAX_VIDEO_BYTES, 5 * 1024 * 1024, 200 * 1024 * 1024);
}

function ffmpegBinary(): string {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  return configured || 'ffmpeg';
}

function ffprobeBinary(): string {
  const configured = String(process.env.FFPROBE_PATH || '').trim();
  if (configured) return configured;
  const ffmpeg = ffmpegBinary();
  if (ffmpeg.endsWith('ffmpeg')) {
    return `${ffmpeg.slice(0, -6)}ffprobe`;
  }
  return 'ffprobe';
}

function runProcess(binary: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${binary} exit ${code}: ${stderr.slice(0, 400)}`));
    });
  });
}

export async function probeVideoDurationSec(videoPath: string): Promise<number> {
  const { stdout } = await runProcess(ffprobeBinary(), [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    videoPath,
  ]);
  const n = Number(stdout.trim());
  if (!Number.isFinite(n) || n <= 0) return 30;
  return Math.min(180, n);
}

export async function scoreAgendaFrameCandidate(imagePath: string): Promise<number> {
  const edge = envInt('REEL_FRAME_EDGE_PX', DEFAULT_REEL_FRAME_EDGE_PX, 480, 1280);
  const { data, info } = await sharp(imagePath)
    .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = info.width * info.height;
  if (pixels === 0) return 0;

  let sum = 0;
  for (let i = 0; i < data.length; i += 1) sum += data[i];
  const mean = sum / data.length;

  let variance = 0;
  for (let i = 0; i < data.length; i += 1) {
    const d = data[i] - mean;
    variance += d * d;
  }
  const stdev = Math.sqrt(variance / data.length);

  let edgeEnergy = 0;
  const w = info.width;
  for (let y = 1; y < info.height - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const gx = Math.abs(data[idx + 1] - data[idx - 1]);
      const gy = Math.abs(data[idx + w] - data[idx - w]);
      edgeEnergy += gx + gy;
    }
  }
  const edgeNorm = edgeEnergy / (pixels * 255 * 2);

  return stdev * 1.4 + edgeNorm * 40;
}

export async function pickBestAgendaFramePath(framePaths: string[]): Promise<string | undefined> {
  const existing = (
    await Promise.all(
      framePaths.map(async (p) => {
        try {
          await fs.access(p);
          return p;
        } catch {
          return null;
        }
      })
    )
  ).filter((p): p is string => p != null);

  if (existing.length === 0) return undefined;

  let bestPath = existing[0];
  let bestScore = -1;
  for (const candidate of existing) {
    const score = await scoreAgendaFrameCandidate(candidate);
    if (score > bestScore) {
      bestScore = score;
      bestPath = candidate;
    }
  }
  return bestPath;
}

async function extractFrameAtTimestamp(
  videoPath: string,
  timestampSec: number,
  outputPath: string
): Promise<void> {
  await ensureDir(path.dirname(outputPath));
  await runProcess(ffmpegBinary(), [
    '-hide_banner',
    '-loglevel',
    'error',
    '-ss',
    String(timestampSec),
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-q:v',
    '2',
    '-y',
    outputPath,
  ]);
}

export type ReelAgendaFrameResult = {
  framePath: string;
  sampledFrameCount: number;
  pickedTimestampSec?: number;
};

/**
 * Baixa o vídeo do reel, amostra frames e escolhe o que mais parece flyer/agenda (texto denso).
 */
export async function extractAgendaFrameFromReelVideo(
  videoUrl: string,
  workDir: string,
  options?: { sampleCount?: number }
): Promise<ReelAgendaFrameResult> {
  await ensureDir(workDir);
  const videoPath = path.join(workDir, 'source.mp4');
  await downloadToFile(videoUrl, videoPath);

  const stat = await fs.stat(videoPath);
  if (stat.size > reelMaxVideoBytes()) {
    throw new Error(
      `Vídeo do reel excede REEL_MAX_VIDEO_BYTES (${stat.size} bytes). Ajuste o limite ou reduza maxReels.`
    );
  }

  const durationSec = await probeVideoDurationSec(videoPath);
  const sampleCount = options?.sampleCount ?? reelFrameSampleCount();
  const timestamps = buildReelFrameTimestamps(durationSec, sampleCount);

  const framePaths: string[] = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const framePath = path.join(workDir, `frame_${String(i).padStart(2, '0')}.jpg`);
    await extractFrameAtTimestamp(videoPath, timestamps[i], framePath);
    framePaths.push(framePath);
  }

  const best = await pickBestAgendaFramePath(framePaths);
  if (!best) {
    throw new Error('Não foi possível extrair frames do vídeo do reel (ffmpeg).');
  }

  const pickedIndex = framePaths.indexOf(best);
  return {
    framePath: best,
    sampledFrameCount: framePaths.length,
    pickedTimestampSec: pickedIndex >= 0 ? timestamps[pickedIndex] : undefined,
  };
}