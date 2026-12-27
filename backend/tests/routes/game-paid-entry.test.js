/** Une session payante ne s'ouvre qu'avec une place payée, utilisable une seule fois. */
const express = require('express');
const request = require('supertest');

const mockDb = {};
jest.mock('../../config/supabase', () => ({
  supabase: {
    from: (name) => {
      const filters = []; let op = 'select'; let payload;
      const run = () => {
        const rows = (mockDb[name] = mockDb[name] || []);
        if (op === 'insert') { rows.push({ id: 'new', ...payload }); return [rows[rows.length - 1]]; }
        const hits = rows.filter((r) => filters.every(([k, v]) => r[k] === v));
        if (op === 'update') hits.forEach((r) => Object.assign(r, payload));
        return hits;
      };
      const b = {
        select: () => b,
        eq: (k, v) => { filters.push([k, v]); return b; },
        insert: (v) => { op = 'insert'; payload = v; return b; },
        update: (v) => { op = 'update'; payload = v; return b; },
        single: async () => ({ data: run()[0] || null, error: null }),
        maybeSingle: async () => ({ data: run()[0] || null, error: null }),
        then: (ok, ko) => Promise.resolve({ data: run(), error: null }).then(ok, ko),
      };
      return b;
    },
  },
}));
jest.mock('../../services/game-question-generator', () => ({}));
jest.mock('../../services/gemini-service', () => ({}));
jest.mock('../../middleware/auth', () => ({ requireAuth: (req, res, next) => { req.user = { id: 'moi' }; next(); } }));

const app = express();
app.use(express.json());
app.use('/api/game', require('../../routes/game'));
const join = (phone) => request(app).post('/api/game/sessions/s1/register').send({ player_name: 'Awa', whatsapp_number: phone, payment_status: 'paid' });

beforeEach(() => {
  mockDb.game_sessions = [{ id: 's1', entry_fee: 500, prize_pool: 0, current_players: 0, max_players: 10, session_type: 'midi-express' }];
  mockDb.game_registrations = [];
  mockDb.quiz_participants = [];
});

it('refuse sans paiement, même si le navigateur se déclare payé', async () => {
  expect((await join('077')).status).toBe(402);
  expect(mockDb.game_registrations).toHaveLength(0);
});

it('accepte une place payée, une seule fois', async () => {
  mockDb.quiz_participants = [{ id: 'p1', quiz_id: 's1', user_id: 'moi', status: 'registered' }];
  expect((await join('077')).status).toBe(200);
  expect((await join('066')).status).toBe(402);
  expect(mockDb.game_registrations).toHaveLength(1);
});

it('laisse les sessions gratuites ouvertes', async () => {
  mockDb.game_sessions[0].entry_fee = 0;
  expect((await join('077')).status).toBe(200);
});
