/**
 * Lecture des scores chez API-Football (https://www.api-football.com).
 *
 * WHY: l'offre gratuite accorde 100 appels par jour. Un appel renvoie tous les
 * matchs d'une date : on lit donc par date, seulement quand un visiteur regarde
 * et qu'un match suivi a pu bouger, en répartissant les appels restants sur la
 * journée (le compteur repart à 0 h UTC).
 */

const axios = require('axios');

const BASE_URL = 'https://v3.football.api-sports.io';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const DEFAULT_ACTIVE_TTL_MS = 12 * MINUTE; // tant que le quota restant est inconnu
const MIN_ACTIVE_TTL_MS = 2 * MINUTE;
const IDLE_TTL_MS = 6 * HOUR;
const MATCH_WINDOW_MS = 4 * HOUR;          // au-delà, un match non terminé n'est plus suivi
const RETRY_AFTER_FAILURE_MS = 5 * MINUTE;
const QUOTA_RESERVE = 8;
const STALE_MAX_MS = 6 * HOUR;

// Compétitions suivies. Le pays est vérifié en plus de l'identifiant : un
// identifiant erroné masque une compétition au lieu d'en afficher une autre.
const LEAGUES = {
  1: { key: 'fifa.world', country: 'World' },
  6: { key: 'caf.nations', country: 'World' },
  36: { key: 'caf.nations_qual', country: 'World' },
  29: { key: 'fifa.worldq.caf', country: 'World' },
  32: { key: 'fifa.worldq.uefa', country: 'World' },
  5: { key: 'uefa.nations', country: 'World' },
  4: { key: 'uefa.euro', country: 'World' },
  10: { key: 'fifa.friendly', country: 'World' },
  39: { key: 'eng.1', country: 'England' },
  61: { key: 'fra.1', country: 'France' },
  140: { key: 'esp.1', country: 'Spain' },
  135: { key: 'ita.1', country: 'Italy' },
  253: { key: 'usa.1', country: 'USA' },
  307: { key: 'ksa.1', country: 'Saudi-Arabia' },
};

const FINISHED = { FT: 'Terminé', AET: 'Après prol.', PEN: 'Tirs au but' };
const LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE']);
const UPCOMING = new Set(['NS', 'TBD']);

function _text(value, max = 80) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function _score(value) {
  return Number.isInteger(value) && value >= 0 && value < 100 ? value : null;
}

function _logo(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && /(^|\.)api-sports\.io$/.test(parsed.hostname) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Transforme un match d'API-Football en match du module ; null s'il n'est pas suivi ou inexploitable. */
function normalizeFixture(item, { competitions, countryFr = () => null }) {
  const { fixture, league, teams, goals, score } = item || {};
  const known = league && LEAGUES[league.id];
  if (!known || league.country !== known.country) return null;
  const competition = competitions.find(({ key }) => key === known.key);
  const kickoff = new Date(fixture && fixture.date);
  if (!competition || !fixture.id || Number.isNaN(kickoff.getTime()) || !teams || !teams.home || !teams.away) return null;

  const { short, elapsed, extra } = fixture.status || {};
  let status;
  let label = '';
  if (LIVE.has(short)) {
    status = 'live';
    if (short === 'HT') label = 'Mi-temps';
    else if (short === 'P') label = 'Tirs au but';
    else label = Number.isInteger(elapsed) ? `${elapsed}${extra ? `+${extra}` : ''}'` : 'En direct';
  } else if (FINISHED[short]) {
    status = 'finished';
    label = FINISHED[short];
  } else if (UPCOMING.has(short)) {
    status = 'upcoming';
  } else {
    return null; // reporté, annulé, interrompu
  }

  const team = ({ name: raw, logo }) => {
    const name = _text(raw) || 'Équipe';
    return {
      name: competition.international ? (countryFr(name) || name) : name,
      code: name.slice(0, 3).toUpperCase(),
      logo: _logo(logo),
    };
  };
  const played = status !== 'upcoming';
  const penalties = (score && score.penalty) || {};
  return {
    id: `af-${fixture.id}`,
    competition: { key: competition.key, name: competition.name, international: Boolean(competition.international) },
    kickoff: kickoff.toISOString(),
    status,
    label,
    home: team(teams.home),
    away: team(teams.away),
    homeScore: played ? _score(goals && goals.home) : null,
    awayScore: played ? _score(goals && goals.away) : null,
    homePenalties: played ? _score(penalties.home) : null,
    awayPenalties: played ? _score(penalties.away) : null,
    homeScorers: [],
    awayScorers: [],
  };
}

async function _defaultGet(url, key) {
  const response = await axios.get(url, { timeout: 10000, headers: { 'x-apisports-key': key } });
  return { data: response.data, headers: response.headers };
}

function createApiFootball({ key, competitions, countryFr, sortMatches, get = _defaultGet, now = () => Date.now() }) {
  const days = new Map(); // "AAAA-MM-JJ" → { at, matches }
  let quota = null;       // { day, remaining }
  let blockedUntil = 0;
  let inFlight = null;

  const dayKey = (time) => new Date(time).toISOString().slice(0, 10);
  const remaining = () => (quota && quota.day === dayKey(now()) ? quota.remaining : null);

  function activeTtl() {
    const left = remaining();
    if (left === null) return DEFAULT_ACTIVE_TTL_MS;
    const untilReset = DAY - (now() % DAY);
    return Math.max(MIN_ACTIVE_TTL_MS, untilReset / Math.max(1, left - QUOTA_RESERVE));
  }

  function isDue({ at, matches }) {
    const age = now() - at;
    if (age >= IDLE_TTL_MS) return true;
    const moving = matches.some(({ status, kickoff }) => {
      const since = now() - Date.parse(kickoff);
      return status !== 'finished' && since >= 0 && since < MATCH_WINDOW_MS;
    });
    return moving && age >= activeTtl();
  }

  async function readDay(day) {
    const { data, headers } = await get(`${BASE_URL}/fixtures?date=${day}`, key);
    const left = Number.parseInt(headers && headers['x-ratelimit-requests-remaining'], 10);
    if (Number.isInteger(left)) quota = { day: dayKey(now()), remaining: left };
    // Clé refusée ou quota dépassé : réponse 200 avec un objet `errors` rempli.
    const errors = data && data.errors;
    if (errors && Object.keys(errors).length > 0) throw new Error(`API-Football : ${_text(Object.values(errors).join(' ; '), 200)}`);
    if (!data || !Array.isArray(data.response)) throw new Error('API-Football : réponse inattendue');
    days.set(day, {
      at: now(),
      matches: data.response.map((item) => normalizeFixture(item, { competitions, countryFr })).filter(Boolean),
    });
  }

  async function refresh() {
    const wanted = [0, 1, -1].map((offset) => dayKey(now() + offset * DAY));
    for (const day of days.keys()) if (!wanted.includes(day)) days.delete(day);

    let failure = null;
    if (now() < blockedUntil) failure = new Error('API-Football : en pause après un échec');
    for (const day of wanted) {
      const cached = days.get(day);
      if (failure || (cached && !isDue(cached))) continue;
      const left = remaining();
      if (left !== null && left <= 0) {
        failure = new Error('API-Football : quota du jour atteint');
        break;
      }
      try {
        await readDay(day);
      } catch (error) {
        failure = error;
        blockedUntil = now() + RETRY_AFTER_FAILURE_MS;
        console.warn('⚠️ live-scores :', error.message);
      }
    }

    // Le jour même est indispensable ; hier et demain peuvent manquer.
    const today = days.get(wanted[0]);
    const late = Boolean(failure && today && isDue(today));
    if (!today || (late && now() - today.at > STALE_MAX_MS)) throw failure || new Error('API-Football : aucune donnée');

    const matches = sortMatches(wanted.flatMap((day) => (days.get(day) || { matches: [] }).matches));
    return {
      matches,
      liveCount: matches.filter((match) => match.status === 'live').length,
      updatedAt: new Date(today.at).toISOString(),
      partial: wanted.some((day) => !days.has(day)),
      stale: late,
    };
  }

  function getLiveScores() {
    if (!inFlight) inFlight = refresh().finally(() => { inFlight = null; });
    return inFlight;
  }

  return { getLiveScores };
}

module.exports = { createApiFootball, normalizeFixture, LEAGUES };
