/** Scores via API-Football : mise en forme, respect du quota gratuit, pannes et secours. */
const { createApiFootball, normalizeFixture } = require('../../services/live-scores-api-football');
const { createWithFallback, sortMatches, COMPETITIONS } = require('../../services/live-scores');

const HOUR = 3600e3;
const NOON = Date.parse('2026-12-27T12:00:00Z');
const context = { competitions: COMPETITIONS, countryFr: (name) => ({ Morocco: 'Maroc' }[name] || null) };

function fixture({ id = 1, league = 61, country = 'France', short = '2H', elapsed = 67, extra = null, date = '2026-12-27T11:00:00+00:00', home = 'Paris', goals = { home: 2, away: 1 }, penalty = { home: null, away: null } } = {}) {
  return {
    fixture: { id, date, status: { short, elapsed, extra } },
    league: { id: league, country },
    teams: { home: { name: home, logo: 'https://media.api-sports.io/football/teams/85.png' }, away: { name: 'Lyon', logo: 'https://exemple.com/x.png' } },
    goals,
    score: { penalty },
  };
}

function setup({ fixtures = [fixture()], remaining, start = NOON } = {}) {
  const state = { time: start, calls: [], fixtures, fail: null, remaining };
  const api = createApiFootball({
    key: 'k', ...context, sortMatches, now: () => state.time,
    get: async (url) => {
      state.calls.push(url.split('date=')[1]);
      if (state.fail) return { data: state.fail, headers: {} };
      const day = url.split('date=')[1];
      if (state.remaining !== undefined) state.remaining -= 1;
      return {
        data: { errors: [], response: state.fixtures.filter((item) => item.fixture.date.startsWith(day)) },
        headers: state.remaining === undefined ? {} : { 'x-ratelimit-requests-remaining': String(state.remaining) },
      };
    },
  });
  return { state, api };
}

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('mise en forme', () => {
  it('reprend score, minute et logo de la source', () => {
    const match = normalizeFixture(fixture({ extra: 2, elapsed: 90 }), context);
    expect(match).toMatchObject({ status: 'live', label: "90+2'", homeScore: 2, awayScore: 1, competition: { key: 'fra.1' } });
    expect(match.home.logo).toContain('api-sports.io');
    expect(match.away.logo).toBeNull();
  });
  it('gère mi-temps, tirs au but, match à venir et match reporté', () => {
    expect(normalizeFixture(fixture({ short: 'HT' }), context).label).toBe('Mi-temps');
    expect(normalizeFixture(fixture({ short: 'PEN', penalty: { home: 4, away: 3 } }), context)).toMatchObject({ status: 'finished', homePenalties: 4 });
    expect(normalizeFixture(fixture({ short: 'NS', goals: { home: null, away: null } }), context)).toMatchObject({ status: 'upcoming', homeScore: null });
    expect(normalizeFixture(fixture({ short: 'PST' }), context)).toBeNull();
  });
  it('écarte une compétition non suivie ou dont le pays ne correspond pas', () => {
    expect(normalizeFixture(fixture({ league: 999 }), context)).toBeNull();
    expect(normalizeFixture(fixture({ league: 61, country: 'Brazil' }), context)).toBeNull();
  });
  it('traduit les sélections nationales', () => {
    expect(normalizeFixture(fixture({ league: 6, country: 'World', home: 'Morocco' }), context).home.name).toBe('Maroc');
  });
});

describe('quota', () => {
  it('lit trois dates, puis sert la mémoire', async () => {
    const { state, api } = setup();
    expect((await api.getLiveScores()).liveCount).toBe(1);
    await api.getLiveScores();
    expect(state.calls).toEqual(['2026-12-27', '2026-12-28', '2026-12-26']);
  });
  it('ne relit que le jour où un match est en cours', async () => {
    const { state, api } = setup();
    await api.getLiveScores();
    state.time += 13 * 60e3;
    await api.getLiveScores();
    expect(state.calls.slice(3)).toEqual(['2026-12-27']);
  });
  it('ne relit rien tant qu\'aucun match n\'a commencé', async () => {
    const { state, api } = setup({ fixtures: [fixture({ short: 'NS', date: '2026-12-27T20:00:00+00:00' })] });
    await api.getLiveScores();
    state.time += 5 * HOUR;
    await api.getLiveScores();
    expect(state.calls).toHaveLength(3);
  });
  it('reste sous 100 appels avec un match en cours et une visite par minute toute la journée', async () => {
    const start = Date.parse('2026-12-27T00:00:00Z');
    const { state, api } = setup({ start, remaining: 100, fixtures: [] });
    state.fixtures = Array.from({ length: 12 }, (_, i) => fixture({ id: i, short: '1H', date: new Date(start + i * 2 * HOUR).toISOString() }));
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      state.time = start + minute * 60e3;
      await api.getLiveScores();
    }
    expect(state.calls.length).toBeLessThanOrEqual(100);
    expect(state.calls.length).toBeGreaterThan(60);
  });
});

describe('pannes', () => {
  it('signale une clé refusée et attend avant de réessayer', async () => {
    const { state, api } = setup();
    state.fail = { errors: { token: 'Missing application key' }, response: [] };
    await expect(api.getLiveScores()).rejects.toThrow('Missing application key');
    await expect(api.getLiveScores()).rejects.toThrow('pause');
    expect(state.calls).toHaveLength(1);
  });
  it('garde les derniers scores, marqués en retard, puis les retire après six heures', async () => {
    const { state, api } = setup();
    await api.getLiveScores();
    state.fail = { errors: { requests: 'limit' }, response: [] };
    state.time += 20 * 60e3;
    expect(await api.getLiveScores()).toMatchObject({ stale: true, liveCount: 1 });
    state.time += 6 * HOUR;
    await expect(api.getLiveScores()).rejects.toThrow('limit');
  });
  it('passe à la source de secours, puis fait une pause si tout échoue', async () => {
    let time = 0;
    const down = { getLiveScores: jest.fn().mockRejectedValue(new Error('panne')) };
    expect(await createWithFallback([down, { getLiveScores: async () => 'secours' }])()).toBe('secours');
    const get = createWithFallback([down], { now: () => time });
    down.getLiveScores.mockClear();
    await expect(get()).rejects.toThrow('panne');
    await expect(get()).rejects.toThrow('panne');
    expect(down.getLiveScores).toHaveBeenCalledTimes(1);
    time = 6 * 60e3;
    await expect(get()).rejects.toThrow('panne');
    expect(down.getLiveScores).toHaveBeenCalledTimes(2);
  });
});
