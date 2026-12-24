import {
  ROLE_BADGE_BATERIA_SOCIAL_5_ID,
  ROLE_BADGE_CACADOR_0800_ID,
  ROLE_BADGE_PERTO_DE_CASA_ID,
  ROLE_BADGE_SEM_VIDA_SOCIAL_ID,
  ROLE_BADGE_SO_PELO_OPEN_BAR_ID,
  ROLE_BADGE_TO_DURO_NA_RUA_ID,
} from './roleBadgeCatalog';
import type { RoleBadgeEvaluationContext } from './roleBadgeEvaluationContext';
import {
  isEarlyMorningEventStart,
  isEventFreeForRoleBadge,
  normalizeNeighborhoodLabel,
  textMentionsOpenBar,
} from './roleBadgeTextRules';

const ROLE_BADGE_MIN_INTERESTED_SEM_VIDA_SOCIAL = 5;
const ROLE_BADGE_MIN_GOING_BATERIA_SOCIAL = 5;
const ROLE_BADGE_MIN_FREE_GOING_TO_DURO = 3;

/** Avalia selos com base no histórico atual de going / interested. Função pura. */
export function evaluateUserBadges(context: RoleBadgeEvaluationContext): string[] {
  const unlocked = new Set<string>();

  const goingCount = context.goingEvents.length;
  const interestedCount = context.interestedEvents.length;

  if (interestedCount >= ROLE_BADGE_MIN_INTERESTED_SEM_VIDA_SOCIAL && goingCount === 0) {
    unlocked.add(ROLE_BADGE_SEM_VIDA_SOCIAL_ID);
  }

  if (goingCount >= ROLE_BADGE_MIN_GOING_BATERIA_SOCIAL) {
    unlocked.add(ROLE_BADGE_BATERIA_SOCIAL_5_ID);
  }

  if (context.goingEvents.some((event) => isEarlyMorningEventStart(event.startTime))) {
    unlocked.add(ROLE_BADGE_CACADOR_0800_ID);
  }

  const freeGoingCount = context.goingEvents.filter((event) =>
    isEventFreeForRoleBadge(event.price)
  ).length;
  if (freeGoingCount >= ROLE_BADGE_MIN_FREE_GOING_TO_DURO) {
    unlocked.add(ROLE_BADGE_TO_DURO_NA_RUA_ID);
  }

  const openBarCandidateEvents = [...context.goingEvents, ...context.interestedEvents];
  if (
    openBarCandidateEvents.some((event) =>
      textMentionsOpenBar(event.title, event.description, event.price)
    )
  ) {
    unlocked.add(ROLE_BADGE_SO_PELO_OPEN_BAR_ID);
  }

  if (context.userNeighborhoodNormalized) {
    const hasNeighborhoodMatch = context.goingEvents.some((event) => {
      const eventNeighborhood = normalizeNeighborhoodLabel(event.neighborhood);
      return (
        eventNeighborhood.length > 0 &&
        eventNeighborhood === context.userNeighborhoodNormalized
      );
    });
    if (hasNeighborhoodMatch) {
      unlocked.add(ROLE_BADGE_PERTO_DE_CASA_ID);
    }
  }

  return [...unlocked];
}