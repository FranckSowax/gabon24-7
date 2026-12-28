/**
 * Suivi de prospection : accès réservé aux administrateurs, contrôle des valeurs,
 * et import qui ne remplace jamais le travail déjà fait dans l'onglet.
 */

const express = require('express');
const request = require('supertest');

const mockDb = { rows: [], error: null };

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
    let action = 'select';
    let payload;
    let id = null;
    const run = () => {
      if (mockDb.error) return { data: null, error: mockDb.error };
      if (action === 'insert') {
        const added = [].concat(payload).map((row, i) => ({
          id: `00000000-0000-4000-8000-${String(mockDb.rows.length + i).padStart(12, '0')}`,
          dernier_contact: null, contact_professionnel: null, historique: [], ...row,
        }));
        if (added.some((row) => mockDb.rows.some((r) => r.entreprise_cle === row.entreprise_cle))) {
          return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
        mockDb.rows.push(...added);
        return { data: added, error: null };
      }
      const found = id ? mockDb.rows.filter((row) => row.id === id) : mockDb.rows;
      if (action === 'update') found.forEach((row) => Object.assign(row, payload));
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    const one = () => { const { data, error } = run(); return Promise.resolve({ data: data?.[0] ?? null, error }); };
    const chain = {
      select: () => chain,
      order: () => chain,
      limit: () => chain,
      insert: (rows) => { action = 'insert'; payload = rows; return chain; },
      update: (values) => { action = 'update'; payload = values; return chain; },
      eq: (_, value) => { id = value; return chain; },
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

const { parseCsv, planImport, todayInLibreville, cleanProspect } = require('../../services/prospects');

const app = express();
app.use(express.json());
app.use('/api/admin/prospects', require('../../routes/admin-prospects'));

const call = (method, path = '', body, token = 'admin') => {
  const req = request(app)[method](`/api/admin/prospects${path}`);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
};

beforeEach(() => { mockDb.rows = []; mockDb.error = null; });

describe('accès', () => {
  const routes = [['get', ''], ['post', ''], ['post', '/import'], ['put', '/00000000-0000-4000-8000-000000000000']];
  it.each(routes)('%s %s refuse un visiteur et un compte non administrateur', async (method, path) => {
    expect((await call(method, path, undefined, null)).status).toBe(401);
    expect((await call(method, path, undefined, 'lecteur')).status).toBe(403);
    expect(mockDb.rows).toHaveLength(0);
  });
});

describe('fiches', () => {
  it('crée une fiche « à valider » et refuse le doublon', async () => {
    const res = await call('post', '', { entreprise: 'Société Test', site_web: 'exemple.test' });
    expect(res.status).toBe(201);
    expect(res.body.prospect).toMatchObject({ statut: 'à valider', site_web: 'https://exemple.test/' });
    expect((await call('post', '', { entreprise: 'SOCIETE  TEST' })).status).toBe(409);
  });

  it('refuse un nom vide, un lien dangereux, une fausse date et un statut inconnu', async () => {
    expect((await call('post', '', {})).status).toBe(400);
    for (const bad of [{ lien_signal: 'javascript:alert(1)' }, { date_action: '2026-02-30' }, { statut: 'envoyé' }, { note_sur_10: 11 }]) {
      expect((await call('post', '', { entreprise: 'A', ...bad })).status).toBe(400);
    }
    expect(mockDb.rows).toHaveLength(0);
  });

  it('note l\'historique et la date du jour quand le statut passe à « contacté »', async () => {
    const { body } = await call('post', '', { entreprise: 'Test' });
    const res = await call('put', `/${body.prospect.id}`, { statut: 'contacté' });
    expect(res.body.prospect.dernier_contact).toBe(todayInLibreville());
    expect(res.body.prospect.historique).toEqual([expect.objectContaining({ de: 'à valider', vers: 'contacté' })]);
  });

  it('garde la date de contact saisie, et ignore les champs inconnus', async () => {
    const { body } = await call('post', '', { entreprise: 'Test', id: 'x', historique: 'x' });
    const res = await call('put', `/${body.prospect.id}`, { statut: 'contacté', dernier_contact: '2026-12-20' });
    expect(res.body.prospect.dernier_contact).toBe('2026-12-20');
    expect(cleanProspect({ historique: [], id: 'x' }).values).toEqual({});
  });

  it('enregistre une adresse e-mail et permet de l\'effacer', async () => {
    const { body } = await call('post', '', { entreprise: 'Test', email_adresse: ' pub.gabon@exemple.test ' });
    expect(body.prospect.email_adresse).toBe('pub.gabon@exemple.test');
    const res = await call('put', `/${body.prospect.id}`, { email_adresse: '' });
    expect(res.body.prospect.email_adresse).toBeNull();
  });

  it.each([
    'exemple.test', 'a@exemple', 'a@b.test, c@d.test', 'a@b.test;c@d.test', 'Nom <a@b.test>',
    'a@b.test\r\nBcc: c@d.test', 'a@b.test?bcc=c', 'a..b@exemple.test', `${'a'.repeat(250)}@b.test`,
  ])('refuse l\'adresse e-mail %j', async (email_adresse) => {
    const res = await call('post', '', { entreprise: 'Test', email_adresse });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Adresse e-mail non valide');
    expect(mockDb.rows).toHaveLength(0);
  });

  it('dit clairement que la colonne n\'existe pas encore', async () => {
    mockDb.error = { code: 'PGRST204', message: 'missing' };
    const res = await call('post', '', { entreprise: 'Test', email_adresse: 'a@exemple.test' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('PROSPECTS_COLUMN_MISSING');
  });

  it('dit clairement que la table n\'existe pas encore', async () => {
    mockDb.error = { code: 'PGRST205', message: 'missing' };
    const res = await call('get');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('PROSPECTS_TABLE_MISSING');
  });
});

describe('import', () => {
  const HEADER = 'entreprise;secteur;contact_professionnel;note_sur_10;statut;remarque';

  it('lit les guillemets, les retours à la ligne, le BOM et les fins de ligne Windows', () => {
    expect(parseCsv('\uFEFFa;b\r\n"x;""y""\nz";2\r\n\r\n')).toEqual([['a', 'b'], ['x;"y"\nz', '2']]);
    expect(() => parseCsv('a;"b')).toThrow('guillemet');
  });

  it('ajoute les nouvelles entreprises et complète les fiches sans rien remplacer', async () => {
    await call('post', '', { entreprise: 'Banque Test', statut: 'contacté', remarque: 'Ma note' });
    const res = await call('post', '/import', {
      csv: `${HEADER}\nBANQUE TEST;Banque;pub@exemple.test;8;à valider;Autre\nAssurance Test;;;7,5;;\n`,
    });
    expect(res.body).toMatchObject({ added: 1, completed: 1, unchanged: 0, warnings: [] });
    expect(mockDb.rows[0]).toMatchObject({
      statut: 'contacté', remarque: 'Ma note', secteur: 'Banque', contact_professionnel: 'pub@exemple.test',
    });
    expect(mockDb.rows[1]).toMatchObject({ entreprise: 'Assurance Test', statut: 'à valider', note_sur_10: 7.5 });
  });

  it('complète une fiche avec la personne à contacter, sans remplacer un nom déjà saisi', () => {
    const csv = 'entreprise;decideur_nom;decideur_poste;decideur_linkedin\nA;Nom Exemple;Directrice marketing;https://www.linkedin.com/in/exemple\n';
    const vide = { id: '1', entreprise: 'A', entreprise_cle: 'a', statut: 'validé', decideur_nom: null, decideur_poste: null, decideur_linkedin: null };
    expect(planImport(csv, [{ ...vide }]).updates).toEqual([{
      id: '1', decideur_nom: 'Nom Exemple', decideur_poste: 'Directrice marketing', decideur_linkedin: 'https://www.linkedin.com/in/exemple',
    }]);
    expect(planImport(csv, [{ ...vide, decideur_nom: 'Saisi à la main' }]).updates).toEqual([]);
    expect(cleanProspect({ decideur_linkedin: 'javascript:alert(1)' }).errors).toHaveLength(1);
  });

  it('complète l\'adresse e-mail sans remplacer celle de la fiche ni reprendre celle d\'une autre personne', () => {
    const fiche = { id: '1', entreprise: 'A', entreprise_cle: 'a', statut: 'validé', decideur_nom: null, email_adresse: null };
    const csv = 'entreprise;email_adresse\nA;pub@exemple.test\n';
    const avecNom = 'entreprise;email_adresse;decideur_nom\nA;pub@exemple.test;Nom Exemple\n';
    const ajout = [{ id: '1', email_adresse: 'pub@exemple.test' }];

    expect(planImport(csv, [{ ...fiche }]).updates).toEqual(ajout);
    expect(planImport(csv, [{ ...fiche, email_adresse: 'main@exemple.test' }]).updates).toEqual([]);
    expect(planImport(csv, [{ ...fiche, decideur_nom: 'Saisi à la main' }]).updates).toEqual(ajout);
    expect(planImport(avecNom, [{ ...fiche, decideur_nom: 'Nom Exemple' }]).updates).toEqual(ajout);

    const autre = planImport(avecNom, [{ ...fiche, decideur_nom: 'Saisi à la main' }]);
    expect(autre.updates).toEqual([]);
    expect(autre.warnings).toEqual([expect.stringContaining('adresse e-mail non reprise')]);

    const invalide = planImport('entreprise;ville;email_adresse\nA;Libreville;pas une adresse\n', [{ ...fiche }]);
    expect(invalide.updates).toEqual([{ id: '1', ville: 'Libreville' }]);
    expect(invalide.warnings).toHaveLength(1);
  });

  it('réimporter le même fichier ne change rien', async () => {
    const csv = `${HEADER}\nA;x;y;8;;z\n`;
    await call('post', '/import', { csv });
    expect((await call('post', '/import', { csv })).body).toMatchObject({ added: 0, completed: 0, unchanged: 1 });
  });

  it('signale les valeurs illisibles et fusionne les lignes en double', () => {
    const plan = planImport(`${HEADER}\nA;;;20;;\na;Banque;;;;\nB;;;;;;en trop\n`, []);
    expect(plan.inserts).toEqual([expect.objectContaining({ entreprise: 'A', secteur: 'Banque' })]);
    expect(plan.warnings).toHaveLength(2);
  });

  it('refuse un fichier sans colonne entreprise', async () => {
    expect((await call('post', '/import', { csv: 'nom,ville\nA,B' })).status).toBe(400);
  });
});
