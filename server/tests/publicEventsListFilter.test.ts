import {
  buildCitySlugScopeFilter,
  buildPublicEventsListMongoFilter,
  buildPublicEventsMotorByCityMatch,
  canonicalMotorCityGroupKey,
} from '../src/services/events/publicEventsListFilter';
import { PUBLIC_EVENT_STATUS_FILTER } from '../src/utils/publicEvents';

describe('publicEventsListFilter', () => {
  it('buildCitySlugScopeFilter inclui documentos só com municipalityIbgeId', () => {
    const clause = buildCitySlugScopeFilter('feira-de-santana-ba');
    expect(clause.$or).toBeDefined();
    const or = clause.$or as Record<string, unknown>[];
    expect(or[0]).toEqual({ citySlug: 'feira-de-santana-ba' });
    expect(or[1]).toMatchObject({
      municipalityIbgeId: expect.any(String),
    });
  });

  it('GET /events e motor by-city compartilham status público + horizonte de datas', () => {
    const listFilter = buildPublicEventsListMongoFilter({ citySlug: 'feira-de-santana-ba' });
    const motorMatch = buildPublicEventsMotorByCityMatch();

    expect(listFilter.filter.status).toEqual(PUBLIC_EVENT_STATUS_FILTER.status);
    expect(motorMatch.status).toEqual(PUBLIC_EVENT_STATUS_FILTER.status);
    const horizonClause = (filter: Record<string, unknown>) => {
      const and = filter.$and as Record<string, unknown>[] | undefined;
      return and?.find((c) => '$or' in c && JSON.stringify(c).includes('startDate'));
    };
    expect(horizonClause(listFilter.filter)).toEqual(horizonClause(motorMatch));
  });

  it('citySlug na listagem enriquece scope com IBGE do catálogo', () => {
    const { scope } = buildPublicEventsListMongoFilter({ citySlug: 'feira-de-santana-ba' });
    expect(scope?.mode).toBe('citySlug');
    expect(scope?.municipalityIbgeId).toMatch(/^\d+$/);
    expect(scope?.municipalityName).toBeTruthy();
  });

  it('canonicalMotorCityGroupKey unifica IBGE e slug da mesma cidade', () => {
    const fromSlug = canonicalMotorCityGroupKey('feira-de-santana-ba');
    const fromIbge = canonicalMotorCityGroupKey('2910800', 'Feira de Santana', 'BA');
    expect(fromSlug).toBe(fromIbge);
  });
});