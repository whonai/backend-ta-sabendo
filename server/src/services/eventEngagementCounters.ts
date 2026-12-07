import type { ParticipationKind } from '../models/eventParticipation';
import type { EngagementCounts } from './eventEngagement';

export const PARTICIPATION_KIND_COUNT_FIELD: Record<
  ParticipationKind,
  keyof EngagementCounts | null
> = {
  confirm: 'confirmationsCount',
  going: 'goingCount',
  interested: 'interestedCount',
  check_in: 'currentAttendees',
  dispute: 'disputesCount',
};

export function engagementCountsFromDoc(
  raw: Record<string, unknown> | null | undefined
): EngagementCounts {
  return {
    confirmationsCount: Number(raw?.confirmationsCount ?? 0),
    goingCount: Number(raw?.goingCount ?? 0),
    interestedCount: Number(raw?.interestedCount ?? 0),
    currentAttendees: Number(raw?.currentAttendees ?? 0),
    disputesCount: Number(raw?.disputesCount ?? 0),
  };
}

export function countFieldForParticipationKind(
  kind: ParticipationKind
): keyof EngagementCounts {
  const field = PARTICIPATION_KIND_COUNT_FIELD[kind];
  if (!field) {
    throw new Error(`Tipo de participação sem contador: ${kind}`);
  }
  return field;
}