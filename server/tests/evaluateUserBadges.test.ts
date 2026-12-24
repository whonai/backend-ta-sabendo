import { evaluateUserBadges } from '../src/services/roleBadges/evaluateUserBadges';
import {
  ROLE_BADGE_BATERIA_SOCIAL_5_ID,
  ROLE_BADGE_CACADOR_0800_ID,
  ROLE_BADGE_SEM_VIDA_SOCIAL_ID,
  ROLE_BADGE_TO_DURO_NA_RUA_ID,
} from '../src/services/roleBadges/roleBadgeCatalog';
import type { RoleBadgeEvaluationContext } from '../src/services/roleBadges/roleBadgeEvaluationContext';

function baseContext(
  partial: Partial<RoleBadgeEvaluationContext> = {}
): RoleBadgeEvaluationContext {
  return {
    userId: 'usr_test',
    userNeighborhoodNormalized: '',
    goingEvents: [],
    interestedEvents: [],
    ...partial,
  };
}

describe('evaluateUserBadges', () => {
  it('desbloqueia bateria-social-5 com cinco confirmados', () => {
    const goingEvents = Array.from({ length: 5 }, (_, index) => ({
      eventId: `evt-${index}`,
      neighborhood: 'Centro',
      startTime: '20:00',
      price: 'R$ 20',
      title: 'Show',
      description: '',
    }));
    const ids = evaluateUserBadges(baseContext({ goingEvents }));
    expect(ids).toContain(ROLE_BADGE_BATERIA_SOCIAL_5_ID);
  });

  it('desbloqueia sem-vida-social sem going e cinco interested', () => {
    const interestedEvents = Array.from({ length: 5 }, (_, index) => ({
      eventId: `int-${index}`,
      neighborhood: '',
      startTime: '',
      price: '',
      title: 'Festival',
      description: '',
    }));
    const ids = evaluateUserBadges(baseContext({ interestedEvents }));
    expect(ids).toContain(ROLE_BADGE_SEM_VIDA_SOCIAL_ID);
  });

  it('desbloqueia cacador-0800 para início até 08h59', () => {
    const ids = evaluateUserBadges(
      baseContext({
        goingEvents: [
          {
            eventId: 'early',
            neighborhood: '',
            startTime: '08:30',
            price: 'Grátis',
            title: 'Café',
            description: '',
          },
        ],
      })
    );
    expect(ids).toContain(ROLE_BADGE_CACADOR_0800_ID);
  });

  it('desbloqueia to-duro-na-rua com três gratuitos confirmados', () => {
    const goingEvents = Array.from({ length: 3 }, (_, index) => ({
      eventId: `free-${index}`,
      neighborhood: '',
      startTime: '19:00',
      price: 'Grátis',
      title: 'Rolê',
      description: '',
    }));
    const ids = evaluateUserBadges(baseContext({ goingEvents }));
    expect(ids).toContain(ROLE_BADGE_TO_DURO_NA_RUA_ID);
  });
});