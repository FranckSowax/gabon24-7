/** Météo MET Norway : conversion, cache, panne. */
const { createWeather, describe: sky } = require('../../services/weather');

const START = Date.parse('2026-12-27T10:00:00Z');
const body = { properties: { timeseries: Array.from({ length: 130 }, (_, h) => ({
  time: new Date(START + h * 3600000).toISOString(),
  data: {
    instant: { details: { air_temperature: 25 + (h % 24) / 4, relative_humidity: 80, wind_speed: 5, air_pressure_at_sea_level: 1011.6 } },
    ...(h < 129 ? { next_1_hours: { summary: { symbol_code: 'lightrainshowers_day' } } } : {}),
  },
})) } };
const reply = (over = {}) => ({ status: 200, data: body, headers: { expires: new Date(START + 3600000).toUTCString(), 'last-modified': 'hier' }, ...over });

it('traduit les codes du ciel', () => {
  expect(sky('clearsky_night')).toEqual({ icon: '01n', description: 'Ciel dégagé' });
  expect(sky('heavyrainandthunder')).toEqual({ icon: '11d', description: 'Orages' });
});
it('donne la météo du moment et cinq jours, en km/h', async () => {
  const get = jest.fn(async () => reply());
  const { getWeather } = createWeather({ get, now: () => START + 60000 });
  const data = await getWeather('Libreville');
  expect(data).toMatchObject({ temperature: 25, wind_speed: 18, pressure: 1012, weather_icon: '09d', weather_description: 'Averses légères', stale: false });
  expect(data.feels_like).toBeGreaterThan(25);
  expect(data.forecast).toHaveLength(5);
  expect(get.mock.calls[0][1].headers['User-Agent']).toContain('gaboninsight.com');
});
it('ne rappelle le service qu’après expiration, avec If-Modified-Since', async () => {
  let time = START;
  const get = jest.fn(async () => reply());
  const { getWeather } = createWeather({ get, now: () => time });
  await Promise.all([getWeather('Oyem'), getWeather('Oyem')]);
  expect(get).toHaveBeenCalledTimes(1);
  time += 2 * 3600000;
  get.mockResolvedValueOnce(reply({ status: 304, data: '' }));
  expect((await getWeather('Oyem')).temperature).toBeGreaterThan(24);
  expect(get.mock.calls[1][1].headers['If-Modified-Since']).toBe('hier');
});
it('en panne : dernière météo connue, puis erreur, jamais de valeurs inventées', async () => {
  let time = START;
  const get = jest.fn(async () => reply());
  const { getWeather } = createWeather({ get, now: () => time });
  await getWeather('Oyem');
  get.mockRejectedValue(new Error('panne'));
  time += 2 * 3600000;
  expect(await getWeather('Oyem')).toMatchObject({ stale: true });
  time += 24 * 3600000;
  await expect(getWeather('Oyem')).rejects.toThrow('panne');
  expect(await getWeather('Paris')).toBeNull();
});
