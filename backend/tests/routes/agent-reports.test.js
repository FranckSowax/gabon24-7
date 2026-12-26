/**
 * Rapports des agents : la clé des agents permet de déposer et rien d'autre,
 * l'admin lit et suit, et un nouveau dépôt ne perd jamais le suivi de l'admin.
 */

const express = require('express');
const request = require('supertest');

const AGENT_KEY = 'k'.repeat(48);
const mockTables = { agent_reports: [], ad_prospects: [] };
const mockState = { error: null };

jest.mock('../../supabase-config', () => {
  const from = (table) => {
    if (table === 'users') {
      let id;
      const chain = {
        select: () => chain,
        eq: (_, value) => { id = value; return chain; },
        single: () => Promise.resolve({ data: { id, is_admin: id === 'admin' }, error: null }),
      };
      return chain;
    }
    const rows = mockTables[table];
    let action = 'select';
    let payload;
    let filter = () => true;
    const run = () => {
      if (mockState.error) return { data: null, error: mockState.error };
      if (action === 'insert') {
        const added = [].concat(payload).map((row, i) => ({
          id: `00000000-0000-4000-8000-${String(rows.length + i).padStart(12, '0')}`,
          note: null, historique: [], ...(table === 'agent_reports' ? { statut: 'à lire' } : {}), ...row,
        }));
        rows.push(...added);
        return { data: added, error: null };
      }
      const found = rows.filter(filter);
      if (action === 'update') found.forEach((row) => Object.assign(row, payload));
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    const one = () => { const { data, error } = run(); return Promise.resolve({ data: data?.[0] ?? null, error }); };
    const chain = {
      select: () => chain,
      order: () => chain,
      limit: () => chain,
      insert: (values) => { action = 'insert'; payload = values; return chain; },
      update: (values) => { action = 'update'; payload = values; return chain; },
      eq: (column, value) => { filter = (row) => row[column] === value; return chain; },
      single: one,
      maybeSingle: one,
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return chain;
  };
  return {
    supabase: {
      from,
      auth: {
        getUser: (token) => Promise.resolve(['admin', 'lecteur'].includes(token)
          ? { data: { user: { id: token, email: `${token}@exemple.test` } }, error: null }
          : { data: { user: null }, error: { message: 'invalide' } }),
      },
    },
  };
});

const app = express();
app.use(express.json());
app.use('/api/admin/agent-reports', require('../../routes/admin-agent-reports'));
app.use('/api/admin/prospects', require('../../routes/admin-prospects'));
app.use('/api/agents/suivi', require('../../routes/agent-suivi'));

const REPORT = {
  reference: 'rapports/2026-12-26-surveillance.md',
  agent: 'vigie',
  type: 'surveillance',
  titre: 'Surveillance du 26 décembre',
  resume: 'Aucune panne bloquante.',
  contenu: '# Surveillance\n\nTout va bien.',
  date_rapport: '2026-12-26',
};
const ID = '00000000-0000-4000-8000-000000000000';

const deposit = (path, body, key = AGENT_KEY) => {
  const req = request(app).post(`/api/agents/suivi${path}`);
  if (key) req.set('X-Agent-Key', key);
  return req.send(body);
};
const admin = (method, path = '', body, token = 'admin') => {
  const req = request(app)[method](`/api/admin/agent-reports${path}`);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
};

beforeEach(() => {
  process.env.RECAP_AGENT_KEY = AGENT_KEY;
  mockTables.agent_reports.length = 0;
  mockTables.ad_prospects.length = 0;
  mockState.error = null;
});
afterAll(() => { delete process.env.RECAP_AGENT_KEY; });

describe('accès', () => {
  it.each([['get', ''], ['get', `/${ID}`], ['put', `/${ID}`]])('%s %s est réservé aux administrateurs', async (method, path) => {
    expect((await admin(method, path, undefined, null)).status).toBe(401);
    expect((await admin(method, path, undefined, 'lecteur')).status).toBe(403);
  });

  it.each(['/rapports', '/prospects'])('%s refuse une clé absente ou fausse', async (path) => {
    expect((await deposit(path, REPORT, null)).status).toBe(401);
    expect((await deposit(path, REPORT, 'x'.repeat(48))).status).toBe(401);
    expect(mockTables.agent_reports).toHaveLength(0);
  });

  it('la clé des agents n\'ouvre ni la lecture ni le suivi', async () => {
    for (const path of ['/api/admin/agent-reports', '/api/admin/prospects']) {
      expect((await request(app).get(path).set('X-Agent-Key', AGENT_KEY)).status).toBe(401);
    }
    expect((await request(app).get('/api/agents/suivi/rapports').set('X-Agent-Key', AGENT_KEY)).status).toBe(404);
  });
});

describe('dépôt d\'un rapport', () => {
  it('ajoute, puis ne change rien si le même rapport revient', async () => {
    expect((await deposit('/rapports', REPORT)).body).toEqual({ success: true, result: 'ajouté' });
    expect((await deposit('/rapports', REPORT)).body.result).toBe('inchangé');
    expect(mockTables.agent_reports).toHaveLength(1);
  });

  it('un texte modifié repasse « à lire » et garde la note de l\'administrateur', async () => {
    await deposit('/rapports', REPORT);
    await admin('put', `/${ID}`, { statut: 'traité', note: 'Vu avec Hermes' });
    expect((await deposit('/rapports', { ...REPORT, contenu: 'Nouvelle version' })).body.result).toBe('mis à jour');
    expect(mockTables.agent_reports[0]).toMatchObject({ statut: 'à lire', note: 'Vu avec Hermes', contenu: 'Nouvelle version' });
    expect(mockTables.agent_reports[0].historique).toHaveLength(2);
  });

  it('un agent ne peut fixer ni le statut ni la note', async () => {
    await deposit('/rapports', { ...REPORT, statut: 'traité', note: 'x', id: 'y' });
    expect(mockTables.agent_reports[0]).toMatchObject({ id: ID, statut: 'à lire', note: null });
  });

  it('refuse un champ manquant, un type inconnu, une fausse date et un texte trop long', async () => {
    for (const bad of [{ contenu: '' }, { type: 'rumeur' }, { date_rapport: '2026-02-30' }, { titre: 'x'.repeat(201) }]) {
      expect((await deposit('/rapports', { ...REPORT, ...bad })).status).toBe(400);
    }
    expect(mockTables.agent_reports).toHaveLength(0);
  });
});

describe('dépôt de prospects', () => {
  it('met à jour le texte d\'un e-mail, sauf s\'il a été corrigé ou envoyé', async () => {
    await deposit('/prospects', { csv: 'entreprise;email_texte\nBanque Test;"Bonjour,\n\nv1"\n' });
    const update = (before, after) => deposit('/prospects', {
      csv: `entreprise;email_texte;email_texte_avant\nBanque Test;"Bonjour,\n\n${after}";"Bonjour,\n\n${before}"\n`,
    });

    expect((await update('v1', 'v2')).body).toMatchObject({ completed: 1, warnings: [] });
    expect(mockTables.ad_prospects[0].email_texte).toBe('Bonjour,\n\nv2');
    expect(mockTables.ad_prospects[0]).not.toHaveProperty('email_texte_avant');
    expect((await update('v1', 'v2')).body).toMatchObject({ unchanged: 1, warnings: [] });

    Object.assign(mockTables.ad_prospects[0], { email_texte: 'Corrigé à la main' });
    expect((await update('v2', 'v3')).body.warnings).toHaveLength(1);
    expect(mockTables.ad_prospects[0].email_texte).toBe('Corrigé à la main');

    Object.assign(mockTables.ad_prospects[0], { email_texte: 'Bonjour,\n\nv2', statut: 'contacté' });
    expect((await update('v2', 'v3')).body.warnings).toHaveLength(1);
    expect(mockTables.ad_prospects[0].email_texte).toBe('Bonjour,\n\nv2');
  });

  it('enregistre le courrier papier et ne corrige que la version connue', async () => {
    const letter = (text, before = '') => deposit('/prospects', {
      csv: 'entreprise;courrier_destinataire;courrier_source;courrier_objet;courrier_texte;courrier_texte_avant\n'
        + `Banque Test;"Banque Test\nBP 1 Libreville";https://banque.example/contact;Publicité;"${text}";"${before}"\n`,
    });
    await letter('v1');
    expect(mockTables.ad_prospects[0]).toMatchObject({
      courrier_destinataire: 'Banque Test\nBP 1 Libreville', courrier_source: 'https://banque.example/contact', courrier_texte: 'v1',
    });
    expect((await letter('v2', 'v1')).body).toMatchObject({ completed: 1, warnings: [] });
    expect((await letter('v3', 'v1')).body.warnings).toHaveLength(1);
    expect(mockTables.ad_prospects[0].courrier_texte).toBe('v2');
  });

  it('ajoute « à valider » quoi que dise le fichier, et ne touche pas une fiche suivie', async () => {
    const csv = 'entreprise;secteur;statut;remarque\nBanque Test;Banque;contacté;a\n';
    expect((await deposit('/prospects', { csv })).body).toMatchObject({ success: true, added: 1 });
    expect(mockTables.ad_prospects[0]).toMatchObject({ statut: 'à valider', secteur: 'Banque' });

    mockTables.ad_prospects[0].statut = 'gagné';
    const again = await deposit('/prospects', { csv: 'entreprise;ville;statut;remarque\nBanque Test;Libreville;perdu;b\n' });
    expect(again.body).toMatchObject({ added: 0, completed: 1 });
    expect(mockTables.ad_prospects[0]).toMatchObject({ statut: 'gagné', remarque: 'a', ville: 'Libreville' });
  });

  it('refuse un fichier vide', async () => {
    expect((await deposit('/prospects', {})).status).toBe(400);
  });
});

describe('suivi par l\'administrateur', () => {
  it('liste, ouvre, et note l\'historique du statut', async () => {
    await deposit('/rapports', REPORT);
    expect((await admin('get')).body.reports).toHaveLength(1);
    expect((await admin('get', `/${ID}`)).body.report.contenu).toContain('Tout va bien');
    const res = await admin('put', `/${ID}`, { statut: 'à traiter', titre: 'Autre' });
    expect(res.body.report).toMatchObject({ statut: 'à traiter', titre: REPORT.titre });
    expect(res.body.report.historique).toEqual([expect.objectContaining({ de: 'à lire', vers: 'à traiter' })]);
  });

  it('refuse un statut inconnu et un identifiant invalide', async () => {
    await deposit('/rapports', REPORT);
    expect((await admin('put', `/${ID}`, { statut: 'fini' })).status).toBe(400);
    expect((await admin('get', '/pas-un-id')).status).toBe(404);
  });

  it('dit clairement que la table n\'existe pas encore', async () => {
    mockState.error = { code: 'PGRST205', message: 'missing' };
    const res = await admin('get');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('REPORTS_TABLE_MISSING');
  });
});
