/** Visuels coupés par un redémarrage : remboursés une fois, jamais s'ils ont été livrés. */
const mockDb = {};
const mockRead = (row, key) => (key.includes('->>') ? row[key.split('->>')[0]]?.[key.split('->>')[1]] ?? null : row[key]);
jest.mock('../../supabase-config', () => ({ supabase: { from: (table) => {
  const tests = []; let patch;
  const run = () => {
    const rows = mockDb[table].filter((r) => tests.every((t) => t(r)));
    if (patch) rows.forEach((r) => Object.assign(r, patch));
    return JSON.parse(JSON.stringify(rows));
  };
  const b = {
    select: () => b, limit: () => b, update: (p) => { patch = p; return b; },
    eq: (k, v) => { tests.push((r) => r[k] === v); return b; },
    is: (k) => { tests.push((r) => mockRead(r, k) === null); return b; },
    like: (k, v) => { tests.push((r) => r[k].startsWith(v.replace('%', ''))); return b; },
    gte: (k, v) => { tests.push((r) => r[k] >= v); return b; },
    lt: (k, v) => { tests.push((r) => r[k] < v); return b; },
    single: async () => ({ data: run()[0], error: null }),
    then: (ok, ko) => Promise.resolve({ data: run(), error: null }).then(ok, ko),
  };
  return b;
} } }));
const mockRefund = jest.fn();
jest.mock('../../services/credit-manager-premium', () => ({ refundCredits: (...a) => mockRefund(...a) }));
const { refundInterrupted, markDelivered } = require('../../services/interrupted-visuals');

const at = '2027-01-01T10:00:00.000Z';
const now = Date.parse('2027-01-01T10:11:00Z');
beforeEach(() => {
  mockRefund.mockReset().mockResolvedValue({ success: true });
  mockDb.credit_transactions = [{ id: 'tx', user_id: 'u', type: 'consume', service_name: 'illustration_infographic', amount: -40, reference_id: 'p', metadata: { service: 'x' }, created_at: at }];
  mockDb.project_documents = [{ id: 'd', user_id: 'u', project_id: 'p', metadata: { kind: 'infographic', status: 'generating' }, created_at: '2027-01-01T10:00:00.100Z' }];
});

it('rembourse une seule fois et signale l’interruption', async () => {
  expect(await refundInterrupted(now)).toBe(1);
  expect(await refundInterrupted(now)).toBe(0);
  expect(mockRefund).toHaveBeenCalledTimes(1);
  expect(mockRefund.mock.calls[0]).toEqual(['u', 40, expect.any(String), 'tx', { fromBonus: 0, fromBalance: 40 }]);
  expect(mockDb.project_documents[0].metadata).toMatchObject({ kind: 'infographic', status: 'error', error: expect.stringContaining('40 crédits') });
});

it('laisse le temps à une génération récente', async () => {
  expect(await refundInterrupted(Date.parse(at) + 5 * 60 * 1000)).toBe(0);
  expect(mockRefund).not.toHaveBeenCalled();
});

it('ne rembourse pas un visuel livré, même si le client modifie ou supprime son document', async () => {
  await markDelivered('tx');
  mockDb.project_documents = [];
  expect(await refundInterrupted(now)).toBe(0);
  expect(mockRefund).not.toHaveBeenCalled();
});

it('réessaie après un remboursement en échec, et clôt un débit déjà remboursé', async () => {
  mockRefund.mockResolvedValueOnce({ success: false, error: 'panne' }).mockResolvedValueOnce({ success: false, error: 'Déjà remboursé' });
  for (let i = 0; i < 3; i++) expect(await refundInterrupted(now)).toBe(0);
  expect(mockRefund).toHaveBeenCalledTimes(2);
  expect(mockDb.credit_transactions[0].metadata.visual).toBe('refunded');
});
