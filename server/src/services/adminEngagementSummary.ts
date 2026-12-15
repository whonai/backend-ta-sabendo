import EventModel from '../models/event';
import EventParticipationModel from '../models/eventParticipation';

export type AdminEngagementSummaryResult = {
  totalGoing: number;
  totalInterested: number;
  /** null quando não há pares (usuário, evento) com salvos no filtro. */
  conversionRatePercent: number | null;
};

async function sumDenormalizedCountsForFilter(
  eventFilter: Record<string, unknown>
): Promise<{ totalGoing: number; totalInterested: number }> {
  const [agg] = await EventModel.aggregate<{
    totalGoing: number;
    totalInterested: number;
  }>([
    { $match: eventFilter },
    {
      $group: {
        _id: null,
        totalGoing: { $sum: { $ifNull: ['$goingCount', 0] } },
        totalInterested: { $sum: { $ifNull: ['$interestedCount', 0] } },
      },
    },
  ]);

  return {
    totalGoing: Number(agg?.totalGoing ?? 0),
    totalInterested: Number(agg?.totalInterested ?? 0),
  };
}

const PARTICIPATION_COLLECTION = EventParticipationModel.collection.name;

/**
 * Conversão salvos → confirmados (Tô dentro).
 *
 * Denominador: pares distintos (usuário, evento) com participação `interested`
 * em eventos que passam no filtro.
 * Numerador: desses pares, quantos também têm participação `going` no mesmo evento.
 *
 * Quem marca “Tô dentro” sem ter salvo antes não entra no denominador; a taxa não passa de 100%.
 */
export async function conversionRatePercentForEventFilter(
  eventFilter: Record<string, unknown>
): Promise<number | null> {
  const [agg] = await EventModel.aggregate<{
    interestedPairs: number;
    convertedPairs: number;
  }>([
    { $match: eventFilter },
    { $project: { id: 1 } },
    {
      $lookup: {
        from: PARTICIPATION_COLLECTION,
        localField: 'id',
        foreignField: 'eventId',
        as: 'parts',
      },
    },
    { $unwind: '$parts' },
    {
      $group: {
        _id: { eventId: '$id', userId: '$parts.userId' },
        kinds: { $addToSet: '$parts.kind' },
      },
    },
    {
      $group: {
        _id: null,
        interestedPairs: {
          $sum: {
            $cond: [{ $in: ['interested', '$kinds'] }, 1, 0],
          },
        },
        convertedPairs: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ['interested', '$kinds'] },
                  { $in: ['going', '$kinds'] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  const interestedPairs = Number(agg?.interestedPairs ?? 0);
  const convertedPairs = Number(agg?.convertedPairs ?? 0);
  if (interestedPairs === 0) return null;

  const rawPercent = (convertedPairs / interestedPairs) * 100;
  return Math.min(100, Math.round(rawPercent * 10) / 10);
}

/** KPIs da listagem — mesmos critérios de `buildEngagementListFilter` (período + busca). */
export async function summarizeEngagementForFilter(
  eventFilter: Record<string, unknown>
): Promise<AdminEngagementSummaryResult> {
  const [counts, conversionRatePercent] = await Promise.all([
    sumDenormalizedCountsForFilter(eventFilter),
    conversionRatePercentForEventFilter(eventFilter),
  ]);

  return {
    ...counts,
    conversionRatePercent,
  };
}