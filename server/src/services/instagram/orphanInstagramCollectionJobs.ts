import InstagramCollectionJobModel from '../../models/instagramCollectionJob';

const ORPHAN_JOB_MESSAGE =
  'Coleta interrompida: o servidor reiniciou (deploy no Render). Clique em Coletar posts de novo.';

/** Jobs em memória não sobrevivem a deploy — marca queued/running como failed no boot. */
export async function failOrphanedInstagramCollectionJobs(): Promise<number> {
  const now = new Date().toISOString();
  const res = await InstagramCollectionJobModel.updateMany(
    { status: { $in: ['queued', 'running'] } },
    {
      $set: {
        status: 'failed',
        error: ORPHAN_JOB_MESSAGE,
        completedAt: now,
        updatedAt: now,
      },
    }
  );
  const n = res.modifiedCount ?? 0;
  if (n > 0) {
    // eslint-disable-next-line no-console
    console.log(`[Instagram] ${n} job(s) de coleta órfão(s) marcado(s) como failed (restart/deploy).`);
  }
  return n;
}

export { ORPHAN_JOB_MESSAGE };