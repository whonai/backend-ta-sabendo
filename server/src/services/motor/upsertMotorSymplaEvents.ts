import MotorSymplaEventModel from '../../models/motorSymplaEvent';

export type MotorSymplaEventInput = {
  external_id: string;
  source: 'sympla';
  city_slug: string;
  title: string;
  start_date: string;
  end_date: string | null;
  venue_name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  image_url: string | null;
  is_free: boolean;
  ticket_url: string;
  scraped_at: string;
};

export type UpsertMotorSymplaResult = {
  upserted: number;
  matched: number;
};

export async function upsertMotorSymplaEvents(
  events: MotorSymplaEventInput[]
): Promise<UpsertMotorSymplaResult> {
  if (!events.length) return { upserted: 0, matched: 0 };

  const ops = events.map((ev) => ({
    updateOne: {
      filter: { source: 'sympla', external_id: ev.external_id },
      update: { $set: ev },
      upsert: true,
    },
  }));

  const bulk = await MotorSymplaEventModel.bulkWrite(
    ops as Parameters<typeof MotorSymplaEventModel.bulkWrite>[0],
    { ordered: false }
  );
  return {
    upserted: bulk.upsertedCount ?? 0,
    matched: bulk.matchedCount ?? 0,
  };
}