/**
 * Bannière d'accueil : affichage (GET /active) et comptage (POST /:id/track).
 * La bannière envoyait `action` alors que la route attend `event` : aucune vue
 * ni aucun clic n'était compté. Supabase est simulé, aucun appel réseau.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');

const CAMPAIGN_ID = '33333333-3333-4333-8333-333333333333';
const mockState = {};

jest.mock('../../supabase-config', () => ({
  supabase: {
    from: jest.fn((table) => {
      const query = { table, filters: [] };
      const builder = {};
      for (const name of ['select', 'eq', 'order', 'limit', 'lte', 'gte']) {
        builder[name] = (...args) => {
          query.filters.push([name, ...args]);
          return builder;
        };
      }
      builder.single = () => Promise.resolve({ data: { views: 4, clicks: 1, impressions: 0 }, error: null });
      builder.update = (values) => {
        mockState.updates.push(values);
        return builder;
      };
      builder.insert = (rows) => {
        mockState.events.push(...rows);
        return Promise.resolve({ error: null });
      };
      builder.then = (resolve) => {
        mockState.queries.push(query);
        return Promise.resolve({ data: mockState.active, error: null }).then(resolve);
      };
      return builder;
    }),
    auth: { getUser: jest.fn() },
  },
}));

const app = express();
app.use(express.json());
app.use('/api/campaigns', require('../../routes/campaigns'));

beforeEach(() => {
  Object.assign(mockState, { updates: [], events: [], queries: [], active: [] });
});

describe('Bannière d\'accueil', () => {
  it.each([
    ['view', { views: 5 }],
    ['click', { clicks: 2 }],
  ])('compte un événement « %s »', async (event, update) => {
    const res = await request(app).post(`/api/campaigns/${CAMPAIGN_ID}/track`).send({ event });

    expect(res.status).toBe(200);
    expect(mockState.updates).toEqual([update]);
    expect(mockState.events[0]).toMatchObject({ campaign_id: CAMPAIGN_ID, event_type: event });
  });

  it('refuse un événement inconnu sans rien compter', async () => {
    const res = await request(app).post(`/api/campaigns/${CAMPAIGN_ID}/track`).send({ action: 'view' });

    expect(res.status).toBe(400);
    expect(mockState.updates).toEqual([]);
  });

  it('ne propose que les campagnes commencées et non terminées', async () => {
    mockState.active = [{ id: CAMPAIGN_ID }];
    const res = await request(app).get('/api/campaigns/active?campaign_type=banner-home');

    expect(res.body.campaign).toEqual({ id: CAMPAIGN_ID });
    expect(mockState.queries[0].filters).toEqual(expect.arrayContaining([
      ['eq', 'status', 'active'],
      ['lte', 'start_date', expect.any(String)],
      ['gte', 'end_date', expect.any(String)],
    ]));
  });

  it('la bannière envoie le champ attendu par la route', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '../../../frontend/src/components/campaigns/CampaignBanner.tsx'), 'utf8');

    expect(source).toContain("event: 'view'");
    expect(source).toContain("event: 'click'");
    expect(source).not.toMatch(/action: '(view|click)'/);
  });
});
