/** Page de redirection vers E-Billing : ouverte sans jeton, elle ne doit rien laisser injecter. */
jest.mock('../../config/supabase', () => ({ supabase: {} }));
jest.mock('../../services/whapiService', () => ({ sendWhatsAppMessage: jest.fn() }));
jest.mock('../../middleware/auth', () => ({ requireAuth: (req, res, next) => next() }));

const express = require('express');
const helmet = require('helmet');
const request = require('supertest');
const service = require('../../services/ebilling-payment.service');

const app = express();
app.use(helmet());
app.use('/api/payments', require('../../routes/payments'));

afterEach(() => jest.restoreAllMocks());

describe('GET /api/payments/portail/:reference', () => {
  it('poste la facture vers E-Billing', async () => {
    jest.spyOn(service, 'getPayableInvoice').mockResolvedValue({
      billId: '"><script>x', postUrl: 'https://staging.billing-easy.net', returnUrl: 'https://gaboninsight.com/paiement/attente?ref=R',
    });
    const res = await request(app).get('/api/payments/portail/R');
    expect(res.status).toBe(200);
    expect(res.text).toContain('action="https://staging.billing-easy.net"');
    expect(res.text).toContain('name="eb_callbackurl" value="https://gaboninsight.com/paiement/attente?ref=R"');
    expect(res.text).not.toContain('"><script>x');
    const nonce = res.headers['content-security-policy'].match(/nonce-([^']+)/)[1];
    expect(res.text).toContain(`<script nonce="${nonce}">`);
  });

  it('renvoie vers la page d\'attente s\'il n\'y a plus rien à payer', async () => {
    jest.spyOn(service, 'getPayableInvoice').mockResolvedValue(null);
    const res = await request(app).get('/api/payments/portail/R');
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/\/paiement\/attente\?ref=R$/);
  });
});
