/** Archives : réservées aux abonnés Professionnel en cours et aux admins. */
const mockGetUser = jest.fn();
const mockRows = {};

jest.mock('../../supabase-config', () => {
  const from = (table) => {
    const filters = {};
    const result = () => {
      const value = mockRows[table];
      if (value instanceof Error) return { data: null, error: { message: value.message } };
      const rows = (value || []).filter((row) => Object.entries(filters).every(([key, test]) => test(row[key])));
      return { data: rows, error: null };
    };
    const one = async () => { const { data, error } = result(); return { data: data?.[0] || null, error }; };
    const builder = {
      select: () => builder,
      eq: (key, expected) => { filters[key] = (value) => value === expected; return builder; },
      gt: (key, min) => { filters[key] = (value) => value > min; return builder; },
      single: one,
      maybeSingle: one,
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    };
    return builder;
  };
  return { supabase: { from, auth: { getUser: (...args) => mockGetUser(...args) } } };
});

const { requireProfessional } = require('../../middleware/professional');

const day = 24 * 60 * 60 * 1000;
const sub = (plan_id, offset, status = 'active') => ({
  user_id: 'u1', plan_id, status, current_period_end: new Date(Date.now() + offset * day).toISOString(),
});

// requireAuth n'attend pas la suite de la chaîne : on attend la réponse ou next().
const call = ({ token = 'jeton' } = {}) => new Promise((resolve) => {
  const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const res = { status: (code) => { resolve(code); return res; }, json: () => res };
  requireProfessional(req, res, () => resolve('ouvert'));
});

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  Object.keys(mockRows).forEach((key) => delete mockRows[key]);
  mockRows.subscription_plans = [{ id: 'p-pro', slug: 'pro' }, { id: 'p-premium', slug: 'discovery' }];
  mockRows.users = [{ id: 'u1', is_admin: false }];
  mockGetUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@example.com' } }, error: null });
});

it('refuse un visiteur sans compte', async () => {
  expect(await call({ token: null })).toBe(401);
});

it('refuse un compte gratuit', async () => {
  expect(await call()).toBe(403);
});

it('refuse un abonné Premium', async () => {
  mockRows.subscriptions = [sub('p-premium', 10)];
  expect(await call()).toBe(403);
});

it.each([['échu', sub('p-pro', -1)], ['annulé', sub('p-pro', 10, 'cancelled')]])('refuse un abonnement Professionnel %s', async (_, row) => {
  mockRows.subscriptions = [row];
  expect(await call()).toBe(403);
});

it.each(['subscriptions', 'user_subscriptions'])('ouvre à un abonné Professionnel (%s)', async (table) => {
  mockRows[table] = [sub('p-pro', 10)];
  expect(await call()).toBe('ouvert');
});

it('ouvre à un admin', async () => {
  mockRows.users = [{ id: 'u1', is_admin: true }];
  expect(await call()).toBe('ouvert');
});

it('n\'ouvre pas quand la base ne répond pas', async () => {
  mockRows.subscriptions = new Error('panne');
  expect(await call()).toBe(503);
});
