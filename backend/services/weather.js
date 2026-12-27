/**
 * Météo des villes du Gabon, lue chez MET Norway (api.met.no).
 *
 * Gratuit, sans clé, usage commercial compris (CC BY 4.0) : la source doit être
 * citée à l'écran. Règles du service : s'identifier dans User-Agent, quatre
 * décimales au plus, respecter `Expires` et `If-Modified-Since`.
 *
 * WHY: une panne renvoie la dernière météo connue (12 h au plus), sinon une
 * erreur. Jamais de valeurs inventées.
 */
const axios = require('axios');

const URL_FORECAST = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const HOUR = 60 * 60 * 1000;
const MIN_TTL_MS = HOUR / 2;
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;
const STALE_MAX_MS = 12 * HOUR;
const GABON_OFFSET_MS = HOUR; // UTC+1 toute l'année

const CITIES = {
  Libreville: { lat: 0.4162, lon: 9.4673 },
  'Port-Gentil': { lat: -0.7193, lon: 8.7815 },
  Oyem: { lat: 1.6171, lon: 11.5704 },
  Franceville: { lat: -1.6333, lon: 13.5836 },
};

// Codes d'icônes attendus par le module du site (préfixe ; suffixe jour ou nuit).
function describe(symbol = '') {
  const night = symbol.endsWith('_night');
  const name = symbol.replace(/_(day|night|polartwilight)$/, '');
  const icon = (code) => `${code}${night ? 'n' : 'd'}`;
  if (name.includes('thunder')) return { icon: icon('11'), description: name.startsWith('light') ? 'Averses orageuses' : 'Orages' };
  if (name.includes('showers')) {
    return { icon: icon('09'), description: name.startsWith('heavy') ? 'Fortes averses' : name.startsWith('light') ? 'Averses légères' : 'Averses' };
  }
  if (name.includes('rain')) {
    return { icon: icon('10'), description: name.startsWith('heavy') ? 'Forte pluie' : name.startsWith('light') ? 'Pluie faible' : 'Pluie' };
  }
  const known = {
    clearsky: ['01', night ? 'Ciel dégagé' : 'Ensoleillé'],
    fair: ['02', 'Peu nuageux'],
    partlycloudy: ['03', 'Partiellement nuageux'],
    cloudy: ['04', 'Nuageux'],
    fog: ['04', 'Brouillard'],
  }[name] || ['04', 'Temps variable'];
  return { icon: icon(known[0]), description: known[1] };
}

// Température ressentie à l'ombre (formule de Steadman) : °C, %, m/s.
function feelsLike(temperature, humidity, wind) {
  const vapour = (humidity / 100) * 6.105 * Math.exp((17.27 * temperature) / (237.7 + temperature));
  return temperature + 0.33 * vapour - 0.7 * wind - 4;
}

const symbolOf = (data) => ['next_1_hours', 'next_6_hours', 'next_12_hours']
  .map((key) => data[key]?.summary?.symbol_code).find(Boolean);

/** Transforme la réponse de MET Norway en données du module : maintenant et cinq jours. */
function normalizeForecast(city, body, now = Date.now()) {
  const series = body?.properties?.timeseries;
  if (!Array.isArray(series) || series.length === 0) throw new Error('réponse météo inattendue');
  // Dernière échéance commencée (la première de la liste peut avoir plusieurs heures).
  const current = [...series].reverse().find((step) => Date.parse(step.time) <= now) || series[0];
  const { air_temperature: temperature, relative_humidity: humidity, wind_speed: wind, air_pressure_at_sea_level: pressure } = current.data.instant.details;
  if (typeof temperature !== 'number') throw new Error('réponse météo sans température');
  const sky = describe(symbolOf(current.data));

  const localDay = (time) => new Date(time + GABON_OFFSET_MS).toISOString().slice(0, 10);
  const days = new Map();
  for (const step of series) {
    const time = Date.parse(step.time);
    const day = localDay(time);
    if (day < localDay(now)) continue;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ time, hour: new Date(time + GABON_OFFSET_MS).getUTCHours(), step });
  }
  const forecast = [...days.values()].slice(0, 5).map((steps) => {
    const temperatures = steps.map(({ step }) => step.data.instant.details.air_temperature);
    const midday = steps.filter(({ step }) => symbolOf(step.data))
      .sort((a, b) => Math.abs(a.hour - 12) - Math.abs(b.hour - 12))[0] || steps[0];
    const { icon, description } = describe(symbolOf(midday.step.data));
    return {
      dt: Math.floor(midday.time / 1000),
      temp: Math.round(Math.max(...temperatures)),
      temp_max: Math.round(Math.max(...temperatures)),
      temp_min: Math.round(Math.min(...temperatures)),
      description,
      icon: icon.replace('n', 'd'),
    };
  });

  return {
    city,
    temperature: Math.round(temperature),
    feels_like: Math.round(feelsLike(temperature, humidity ?? 80, wind ?? 0)),
    weather_description: sky.description,
    weather_icon: sky.icon,
    humidity: Math.round(humidity ?? 0),
    wind_speed: Math.round((wind ?? 0) * 3.6), // km/h
    pressure: Math.round(pressure ?? 0),
    forecast,
  };
}

function createWeather({ get = axios.get, now = () => Date.now() } = {}) {
  const cache = new Map(); // ville → { body, at, expires, lastModified }
  const inFlight = new Map();

  async function read(city) {
    const cached = cache.get(city);
    try {
      const response = await get(URL_FORECAST, {
        params: CITIES[city],
        timeout: 10000,
        headers: {
          'User-Agent': process.env.MET_USER_AGENT || 'GabonInsight/1.0 https://gaboninsight.com',
          ...(cached?.lastModified ? { 'If-Modified-Since': cached.lastModified } : {}),
        },
        validateStatus: (status) => (status >= 200 && status < 300) || status === 304,
      });
      const body = response.status === 304 && cached ? cached.body : response.data;
      const data = normalizeForecast(city, body, now());
      const announced = Date.parse(response.headers?.expires || '');
      cache.set(city, {
        body,
        at: now(),
        expires: Math.max(now() + MIN_TTL_MS, Number.isNaN(announced) ? 0 : announced),
        lastModified: response.headers?.['last-modified'] || cached?.lastModified,
      });
      return { ...data, updated_at: new Date(now()).toISOString(), stale: false };
    } catch (error) {
      console.warn(`⚠️ Météo ${city} :`, error.message);
      if (!cached || now() - cached.at > STALE_MAX_MS) throw error;
      cached.expires = now() + RETRY_AFTER_FAILURE_MS;
      return { ...normalizeForecast(city, cached.body, now()), updated_at: new Date(cached.at).toISOString(), stale: true };
    }
  }

  /** @returns {Promise<object|null>} null si la ville n'est pas suivie */
  async function getWeather(city) {
    if (!Object.hasOwn(CITIES, city)) return null;
    const cached = cache.get(city);
    if (cached && now() < cached.expires) {
      return { ...normalizeForecast(city, cached.body, now()), updated_at: new Date(cached.at).toISOString(), stale: false };
    }
    if (!inFlight.has(city)) inFlight.set(city, read(city).finally(() => inFlight.delete(city)));
    return inFlight.get(city);
  }
  return { getWeather };
}

module.exports = { ...createWeather(), createWeather, normalizeForecast, describe, CITIES };
