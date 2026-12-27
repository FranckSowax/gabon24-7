/**
 * Tests du service de paiement : rien n'est livré sans confirmation du fournisseur
 * au bon montant, et un achat payé finit toujours par être livré.
 */

jest.mock('../../config/supabase', () => ({ supabase: {} }));
jest.mock('../../services/whapiService', () => ({ sendWhatsAppMessage: jest.fn() }));
jest.mock('axios', () => ({ request: jest.fn(), post: jest.fn() }));

const REF = 'GABINSIGHT_1764410000000_A1B2C3D4E5F6';
const PENDING_PAYMENT = {
  id: 'pay-1',
  user_id: 'user-1',
  reference: REF,
  bill_id: '5550012345',
  amount: '5000.00',
  status: 'pending',
  payment_type: 'credits',
  credits_granted: false,
  metadata: { provider: 'ebilling' },
  created_at: new Date().toISOString(),
};

/** Faux client Supabase : réponses par table, écritures enregistrées pour les assertions. */
function createFakeSupabase(results = {}) {
  const writes = [];
  const from = jest.fn((table) => {
    const answer = () => Promise.resolve(results[table] || { data: null, error: null });
    const builder = { single: jest.fn(answer), then: (resolve, reject) => answer().then(resolve, reject) };
    for (const m of ['select', 'eq', 'in', 'gte', 'gt', 'order', 'limit']) builder[m] = jest.fn(() => builder);
    for (const op of ['insert', 'update']) {
      builder[op] = jest.fn((row) => { writes.push({ table, op, row }); return builder; });
    }
    return builder;
  });
  const rpc = jest.fn().mockResolvedValue({ data: { success: true, already: true }, error: null });
  return { from, rpc, writes };
}

/** Charge le service avec les variables d'environnement voulues. */
function createService(results, env = {}) {
  jest.resetModules();
  for (const key of ['PAYMENT_PROVIDER', 'EBILLING_CLIENT_ID', 'EBILLING_CLIENT_SECRET', 'EBILLING_USERNAME',
    'EBILLING_API_KEY', 'EBILLING_API_URL', 'EBILLING_PORTAL_URL', 'EBILLING_TOKEN_URL']) delete process.env[key];
  Object.assign(process.env, { EBILLING_CLIENT_ID: 'id', EBILLING_CLIENT_SECRET: 'secret' }, env);
  const axios = require('axios');
  axios.request.mockReset();
  axios.post.mockReset().mockResolvedValue({ data: { access_token: 'jeton', expires_in: 3600 } });
  const { EBillingPaymentService } = require('../../services/ebilling-payment.service');
  const service = new EBillingPaymentService();
  const fake = createFakeSupabase(results);
  service.supabase = fake;
  return { service, fake, axios };
}

const withPayment = (override = {}, env) =>
  createService({ ebilling_payments: { data: { ...PENDING_PAYMENT, ...override }, error: null } }, env);
const bill = (fields) => ({ status: 200, data: { e_bill: { external_reference: REF, amount: 5000, ...fields } } });
const paymentUpdates = (fake) => fake.writes.filter((w) => w.table === 'ebilling_payments' && w.op === 'update');

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('Paiement — vérification auprès d\'E-Billing', () => {
  const settle = async (response, override) => {
    const ctx = withPayment(override);
    if (response instanceof Error) ctx.axios.request.mockRejectedValue(response);
    else ctx.axios.request.mockResolvedValue(response);
    const outcome = await ctx.service.settlePayment({ ...PENDING_PAYMENT, ...override });
    return { ...ctx, outcome };
  };

  it.each(['paid', 'processed'])('livre une facture « %s » au bon montant', async (state) => {
    const { outcome, fake } = await settle(bill({ state }));
    expect(outcome).toEqual({ status: 'completed', delivered: true });
    expect(fake.rpc).toHaveBeenCalledWith('deliver_ebilling_payment', { p_payment_id: 'pay-1' });
    expect(paymentUpdates(fake)[0].row.status).toBe('completed');
  });

  it.each(['created', 'ready', 'unpaid', 'partially_paid', 'etat_inconnu'])('« %s » reste en attente', async (state) => {
    const { outcome, fake } = await settle(bill({ state }));
    expect(outcome).toEqual({ status: 'pending', delivered: false });
    expect(paymentUpdates(fake)).toHaveLength(0);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each(['failed', 'cancelled', 'expired'])('« %s » clôt sans livrer', async (state) => {
    const { outcome, fake } = await settle(bill({ state }));
    expect(outcome).toEqual({ status: state, delivered: false });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([100, undefined, 'abc'])('montant payé insuffisant ou illisible (%s) : à vérifier, rien de livré', async (amount) => {
    const { outcome, fake } = await settle(bill({ state: 'paid', amount }));
    expect(outcome).toEqual({ status: 'review', delivered: false });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it('prévient les admins quand le montant est insuffisant', async () => {
    const { service, fake, axios } = createService({
      ebilling_payments: { data: [{ id: 'pay-1' }], error: null },
      users: { data: [{ id: 'admin-1' }], error: null },
    });
    axios.request.mockResolvedValue(bill({ state: 'paid', amount: 100 }));
    await service.settlePayment(PENDING_PAYMENT);
    const alert = fake.writes.find((w) => w.table === 'notifications');
    expect(alert.row).toEqual([expect.objectContaining({ user_id: 'admin-1', type: 'payment' })]);
  });

  it('refuse la facture d\'un autre paiement', async () => {
    const { outcome, fake } = await settle(bill({ state: 'paid', external_reference: 'AUTRE' }));
    expect(outcome.status).toBe('pending');
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it('ne conclut jamais à un échec quand E-Billing ne répond pas, même après 90 minutes', async () => {
    const { outcome } = await settle(new Error('timeout'), { created_at: new Date(Date.now() - 5 * 3600e3).toISOString() });
    expect(outcome).toEqual({ status: 'pending', delivered: false });
  });

  it('expire après 90 minutes, puis livre quand même si la confirmation arrive en retard', async () => {
    const old = { created_at: new Date(Date.now() - 91 * 60e3).toISOString() };
    expect((await settle(bill({ state: 'ready' }), old)).outcome.status).toBe('expired');
    expect((await settle(bill({ state: 'paid' }), { ...old, status: 'expired' })).outcome)
      .toEqual({ status: 'completed', delivered: true });
  });

  it('un échec de livraison n\'est pas annoncé comme livré, et est retenté sans rappeler E-Billing', async () => {
    const { service, fake, axios } = withPayment();
    fake.rpc.mockResolvedValue({ data: { success: false, error: 'panne' }, error: null });
    const paid = { ...PENDING_PAYMENT, status: 'completed' };
    expect(await service.settlePayment(paid)).toEqual({ status: 'completed', delivered: false });
    fake.rpc.mockResolvedValue({ data: { success: true, already: true }, error: null });
    expect(await service.settlePayment(paid)).toEqual({ status: 'completed', delivered: true });
    expect(axios.request).not.toHaveBeenCalled();
  });
});

describe('Paiement — identifiants E-Billing', () => {
  it('réutilise le même jeton OAuth2 d\'un appel à l\'autre', async () => {
    const { service, axios } = withPayment();
    axios.request.mockResolvedValue(bill({ state: 'ready' }));
    await Promise.all([service.checkRemoteStatus(PENDING_PAYMENT), service.checkRemoteStatus(PENDING_PAYMENT)]);
    await service.checkRemoteStatus(PENDING_PAYMENT);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.request.mock.calls[0][0].headers.Authorization).toBe('Bearer jeton');
  });

  it('renouvelle une fois un jeton refusé', async () => {
    const { service, axios } = withPayment();
    axios.request
      .mockRejectedValueOnce(Object.assign(new Error('401'), { response: { status: 401 } }))
      .mockResolvedValue(bill({ state: 'paid' }));
    expect((await service.checkRemoteStatus(PENDING_PAYMENT)).status).toBe('completed');
    expect(axios.post).toHaveBeenCalledTimes(2);
  });

  it('utilise les anciens identifiants à défaut, sans boucler s\'ils sont refusés', async () => {
    const { service, axios } = withPayment({}, {
      EBILLING_CLIENT_ID: '', EBILLING_CLIENT_SECRET: '', EBILLING_USERNAME: 'u', EBILLING_API_KEY: 'k',
    });
    axios.request.mockRejectedValue(Object.assign(new Error('401'), { response: { status: 401 } }));
    expect(await service.checkRemoteStatus(PENDING_PAYMENT)).toEqual({ success: false });
    expect(axios.request).toHaveBeenCalledTimes(1);
    expect(axios.request.mock.calls[0][0].headers.Authorization).toMatch(/^Basic /);
  });
});

describe('Paiement — portail futursowax', () => {
  const FUTURSOWAX = { ...PENDING_PAYMENT, metadata: { provider: 'futursowax' } };
  const portal = (data) => ({ status: 200, data: { success: true, data: { external_reference: REF, amount: 5000, ...data } } });

  it.each([
    ['payé', portal({ is_completed: true, status: 'completed' }), 'completed'],
    ['payé trop peu', portal({ is_completed: true, status: 'completed', amount: 100 }), 'review'],
    ['échoué', portal({ is_failed: true, status: 'failed' }), 'failed'],
    ['inconnu du portail', portal({ status: 'not_found' }), 'pending'],
    ['page anti-robot', { status: 200, data: '<html>captcha</html>' }, 'pending'],
  ])('%s', async (label, response, expected) => {
    const { service, axios } = withPayment();
    axios.request.mockResolvedValue(response);
    expect((await service.settlePayment(FUTURSOWAX)).status).toBe(expected);
    expect(axios.request.mock.calls[0][0].url).toContain('/check_status.php?external_reference=');
    expect(axios.post).not.toHaveBeenCalled();
  });
});

describe('Paiement — création de facture', () => {
  const ORDER = { userId: 'user-1', amount: 5000, reference: REF, type: 'credits', packageId: 'pkg', credits: 300 };

  it.each([
    ['ebilling', [{ status: 201, data: { e_bill: { bill_id: 42 } } }]],
    ['futursowax', [
      { status: 200, data: { success: true } },
      { status: 200, data: { success: true, data: { bill_id: 42, post_url: 'https://staging.billing-easy.net' } } },
    ]],
  ])('%s : enregistre avant de facturer et note le fournisseur', async (provider, responses) => {
    const { service, fake, axios } = createService({}, { PAYMENT_PROVIDER: provider });
    service.findRecentPending = jest.fn().mockResolvedValue(null);
    fake.from.mockImplementationOnce(() => {
      const b = { select: () => b, single: () => Promise.resolve({ data: { id: 'pay-1', reference: REF, amount: 5000 } }) };
      return { insert: (row) => { expect(axios.request).not.toHaveBeenCalled(); fake.writes.push({ op: 'insert', row }); return b; } };
    });
    responses.forEach((r) => axios.request.mockResolvedValueOnce(r));

    const result = await service.initiatePayment(ORDER);

    expect(result).toEqual(expect.objectContaining({ success: true, reference: REF, bill_id: '42' }));
    expect(result.payment_url).toMatch(new RegExp(`/api/payments/portail/${REF}$`));
    expect(fake.writes[0].row.metadata.provider).toBe(provider);
    expect(axios.request).toHaveBeenCalledTimes(responses.length);
  });

  it('refuse une adresse de paiement hors E-Billing', async () => {
    const { service, axios } = createService({}, { PAYMENT_PROVIDER: 'futursowax' });
    axios.request.mockResolvedValue({ status: 200, data: { success: true, data: { bill_id: 1, post_url: 'https://billing-easy.net.pirate.com' } } });
    expect((await service.createInvoice({ amount: 5000, reference: REF })).success).toBe(false);
  });

  it.each([50, 500001, 100.5])('refuse le montant %s', async (amount) => {
    const { service, fake } = createService({});
    expect((await service.initiatePayment({ ...ORDER, amount })).success).toBe(false);
    expect(fake.writes).toHaveLength(0);
  });

  it('double clic : rouvre la même facture, mais pas celle d\'un autre achat', async () => {
    const purchase = { package_id: 'pkg', plan_slug: null };
    const open = { ...PENDING_PAYMENT, package_id: 'pkg', ebilling_response: { post_url: 'https://staging.billing-easy.net' } };
    const { service } = createService({ ebilling_payments: { data: [open], error: null } });
    const query = { userId: 'user-1', type: 'credits', amount: 5000 };
    expect((await service.findRecentPending({ ...query, purchase })).reference).toBe(REF);
    expect(await service.findRecentPending({ ...query, purchase: { ...purchase, package_id: 'autre' } })).toBeNull();
  });
});

describe('Paiement — accès au statut', () => {
  it('refuse la consultation du paiement d\'un autre utilisateur', async () => {
    const { service, axios } = withPayment();
    expect(await service.checkPaymentStatus(REF, 'autre-user')).toEqual({ success: false, error: 'Paiement non trouvé' });
    expect(axios.request).not.toHaveBeenCalled();
  });

  it('n\'interroge pas E-Billing deux fois en moins de 3 secondes', async () => {
    const { service, axios } = withPayment();
    axios.request.mockResolvedValue(bill({ state: 'ready' }));
    await service.checkPaymentStatus(REF, 'user-1');
    expect((await service.checkPaymentStatus(REF, 'user-1')).payment.status).toBe('pending');
    expect(axios.request).toHaveBeenCalledTimes(1);
  });
});

describe('E-Billing — paiement de campagnes', () => {
  // Campagne "avec type" : son prix est celui de la grille serveur (150 000 FCFA
  // pour une bannière d'accueil d'une semaine), quel que soit le budget enregistré.
  const CAMPAIGN_A = {
    id: 'c-a', user_id: 'user-1', campaign_type: 'banner-home', duration_days: 7, budget: 150000, payment_status: 'pending',
  };
  // Campagne par forfait : prix fixé par le serveur dans total_amount.
  const CAMPAIGN_B = { id: 'c-b', user_id: null, total_amount: 90000, payment_status: 'pending' };

  function createCampaignService(campaigns) {
    const { service } = createService({ campaigns: { data: campaigns, error: null } });
    service.initiatePayment = jest.fn().mockResolvedValue({ success: true });
    return service;
  }

  it('facture la somme des campagnes en base, pas le montant du client', async () => {
    const service = createCampaignService([CAMPAIGN_A, CAMPAIGN_B]);

    await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a', 'c-b'] });

    expect(service.initiatePayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 240000, type: 'campaign' }));
  });

  it('refuse un montant client inférieur au prix réel', async () => {
    const service = createCampaignService([CAMPAIGN_A]);

    const result = await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a'], expectedAmount: 100 });

    expect(result.success).toBe(false);
    expect(service.initiatePayment).not.toHaveBeenCalled();
  });

  it('refuse la campagne d\'un autre utilisateur', async () => {
    const service = createCampaignService([{ ...CAMPAIGN_A, user_id: 'user-2' }]);

    const result = await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a'] });

    expect(result.success).toBe(false);
    expect(service.initiatePayment).not.toHaveBeenCalled();
  });

  it('refuse une campagne inexistante', async () => {
    const service = createCampaignService([CAMPAIGN_A]);

    const result = await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a', 'c-inconnue'] });

    expect(result.success).toBe(false);
    expect(service.initiatePayment).not.toHaveBeenCalled();
  });

  it('ignore un budget falsifié : le prix vient de la grille serveur', async () => {
    const service = createCampaignService([
      { ...CAMPAIGN_A, campaign_type: 'video-home', duration_days: 14, design_request: true, budget: 1 },
    ]);

    await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a'] });

    // 800 000 (vidéo, 2 semaines) + 300 000 (création de la vidéo)
    expect(service.initiatePayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 1100000 }));
  });

  it('ne croit pas le budget d\'une campagne par forfait', async () => {
    const service = createCampaignService([{ ...CAMPAIGN_B, user_id: 'user-1', budget: 1 }]);

    await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-b'] });

    expect(service.initiatePayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 90000 }));
  });

  it.each([
    ['une durée hors grille', { duration_days: 3 }],
    ['un type inconnu', { campaign_type: 'gratuit' }],
  ])('refuse une campagne avec %s', async (label, override) => {
    const service = createCampaignService([{ ...CAMPAIGN_A, ...override }]);

    const result = await service.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a'] });

    expect(result.success).toBe(false);
    expect(service.initiatePayment).not.toHaveBeenCalled();
  });

  it('refuse une campagne déjà payée ou sans prix', async () => {
    const paid = createCampaignService([{ ...CAMPAIGN_A, payment_status: 'completed' }]);
    const free = createCampaignService([{ ...CAMPAIGN_B, user_id: 'user-1', total_amount: 0 }]);

    expect((await paid.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a'] })).success).toBe(false);
    expect((await free.initiateCampaignPayment({ userId: 'user-1', campaignIds: ['c-a'] })).success).toBe(false);
    expect(paid.initiatePayment).not.toHaveBeenCalled();
    expect(free.initiatePayment).not.toHaveBeenCalled();
  });
});

describe('Paiement — portail par défaut', () => {
  it('passe par futursowax sans aucun identifiant', async () => {
    const { service, axios } = createService({}, { EBILLING_CLIENT_ID: '', EBILLING_CLIENT_SECRET: '' });
    axios.request
      .mockResolvedValueOnce({ status: 200, data: { success: true } })
      .mockResolvedValueOnce({ status: 200, data: { success: true, data: { bill_id: 42, post_url: 'https://staging.billing-easy.net' } } });
    expect((await service.createInvoice({ amount: 1000, reference: REF })).success).toBe(true);
    const [init, portal] = axios.request.mock.calls.map(([c]) => ({ url: c.url, form: Object.fromEntries(new URLSearchParams(c.data)) }));
    expect(init.url).toMatch(/\/init\.php$/);
    expect(init.form).toMatchObject({ external_reference: REF, amount: '1000' });
    expect(portal.form).toMatchObject({ reference: REF, amount: '1000', callback_url: `https://gaboninsight.com/paiement/attente?ref=${REF}` });
  });

  it('n\'envoie pas payer le client si l\'inscription échoue', async () => {
    const { service, axios } = createService({});
    axios.request.mockResolvedValue({ status: 200, data: { success: false, error: 'refus' } });
    expect(await service.createInvoice({ amount: 1000, reference: REF })).toMatchObject({ success: false, http_code: 503 });
    expect(axios.request).toHaveBeenCalledTimes(1);
  });

  it('signale un serveur bloqué par l\'anti-robot', async () => {
    const { service, axios } = createService({});
    axios.request.mockResolvedValue({ status: 200, data: '<html>captcha</html>' });
    expect(await service.checkHealth()).toEqual({ provider: 'futursowax', portal: 'indisponible' });
    await service.checkHealth();
    expect(axios.request).toHaveBeenCalledTimes(1);
  });

  it('refuse un second paiement pour une place de quiz déjà payée', async () => {
    const { service, fake } = createService({
      game_sessions: { data: { id: 's1', name: 'Midi', entry_fee: 500 }, error: null },
      quiz_participants: { data: [{ id: 'p1' }], error: null },
    });
    expect((await service.initiateQuizPayment({ userId: 'user-1', quizId: 'midi' })).error).toMatch(/déjà payé/);
    expect(fake.writes).toHaveLength(0);
  });
});
