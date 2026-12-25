/** État de santé : seules les vraies pannes doivent alerter. */
const v8 = require('v8');
const monitor = require('../../utils/performance-monitor');

const record = (statusCode, times) => {
  for (let i = 0; i < times; i++) monitor.recordRequest({ method: 'GET', url: '/x', statusCode, duration: 5 });
};
const messages = () => monitor.getHealthStatus().issues.map((i) => i.message).join('|');

beforeEach(() => {
  Object.assign(monitor.metrics.requests, { total: 0, success: 0, errors: 0 });
  monitor.metrics.requests.byStatusCode.clear();
});
afterEach(() => jest.restoreAllMocks());

it('aucune requête : sain, taux lisible', () => {
  const health = monitor.getHealthStatus();
  expect(health.status).toBe('healthy');
  expect(health.metrics.errorRate).toBe('0.00%');
});

it('les refus d\'accès ne comptent pas comme des pannes', () => {
  record(200, 30); record(401, 15); record(404, 15);
  expect(messages()).toBe('');
});

it('les erreurs 5xx alertent', () => {
  record(200, 30); record(500, 5);
  expect(messages()).toMatch(/Taux d'erreur/);
});

it('la mémoire est rapportée à la limite réelle de Node', () => {
  const limit = v8.getHeapStatistics().heap_size_limit;
  const usage = jest.spyOn(process, 'memoryUsage');
  usage.mockReturnValue({ heapUsed: limit * 0.1, heapTotal: limit * 0.102, rss: 1, external: 1 });
  expect(messages()).toBe('');
  usage.mockReturnValue({ heapUsed: limit * 0.95, heapTotal: limit * 0.96, rss: 1, external: 1 });
  expect(messages()).toMatch(/critique/);
});
