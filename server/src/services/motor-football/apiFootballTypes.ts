export type ApiFootballFixtureTeam = {
  id: number;
  name: string;
  winner?: boolean | null;
};

export type ApiFootballFixtureResponseItem = {
  /** Definido na ingestão API Ninjas quando a CBF ainda não confirmou o horário. */
  timeTbd?: boolean;
  fixture: {
    id: number;
    date: string;
    timestamp: number;
    timezone?: string;
    status?: {
      short?: string | null;
      long?: string | null;
    };
    venue?: {
      id?: number | null;
      name?: string | null;
      city?: string | null;
    };
  };
  league: {
    id: number;
    name: string;
    season: number;
    round?: string | null;
  };
  teams: {
    home: ApiFootballFixtureTeam;
    away: ApiFootballFixtureTeam;
  };
};

export type ApiFootballFixturesApiResponse = {
  errors?: unknown;
  results: number;
  paging?: { current: number; total: number };
  response: ApiFootballFixtureResponseItem[];
};