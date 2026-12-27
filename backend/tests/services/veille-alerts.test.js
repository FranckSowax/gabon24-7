/** Veille : choix des articles, notifications, e-mail du matin. Base et envois simulés. */
const mockTables = {};
/** Mini-Supabase : filtres utilisés par le service, index unique de alert_matches compris. */
function mockFrom(table) {
  const rows = () => (mockTables[table] = mockTables[table] || []);
  const filters = [];
  let op = 'select'; let payload; let slice = null;
  const value = (row, col) => row[col] ?? null;
  const run = () => {
    if (op === 'insert') { const list = [].concat(payload); rows().push(...list); return { data: list, error: null }; }
    if (op === 'upsert') {
      const added = payload.filter((row) => !rows().some((r) => r.alert_id === row.alert_id && r.article_id === row.article_id));
      rows().push(...added.map((r) => ({ created_at: mockTables.now, ...r }))); return { data: added, error: null };
    }
    const found = rows().filter((row) => filters.every((f) => f(row)));
    if (op === 'update') found.forEach((row) => Object.assign(row, payload));
    return { data: (slice ? found.slice(slice[0], slice[1] + 1) : found).map((r) => ({ ...r })), error: null };
  };
  const q = {
    select: () => q, order: () => q, limit: () => q,
    range: (a, b) => { slice = [a, b]; return q; },
    eq: (c, v) => { filters.push((r) => value(r, c) === v); return q; },
    is: (c, v) => { filters.push((r) => value(r, c) === v); return q; },
    in: (c, v) => { filters.push((r) => v.includes(value(r, c))); return q; },
    gt: (c, v) => { filters.push((r) => value(r, c) > v); return q; },
    or: (text) => { const limit = text.split('.lt.')[1]; filters.push((r) => !r.last_recap_at || r.last_recap_at < limit); return q; },
    insert: (p) => { op = 'insert'; payload = p; return q; },
    upsert: (p) => { op = 'upsert'; payload = p; return q; },
    update: (p) => { op = 'update'; payload = p; return q; },
    maybeSingle: async () => ({ data: run().data[0] || null, error: null }),
    then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
  };
  return q;
}
jest.mock('../../supabase-config', () => ({ supabase: { from: (table) => mockFrom(table) } }));

const { normalize, indexArticle, matchArticle, dedupeByTitle } = require('../../services/veille-matching');
const { processAlerts, sendMorningRecaps, buildPush, usersWithRunningAlerts } = require('../../services/veille-alerts');

const article = (over = {}) => ({ id: 'a1', title: 'Titre', summary: '', category: null, keywords: [], is_published: true, created_at: '2026-12-27T09:58:00Z', published_at: '2026-12-27T09:50:00Z', ...over });
const match = (art, alert) => matchArticle(indexArticle(article(art)), { scope: 'large', ...alert });

describe('choix des articles', () => {
  it('compare des mots entiers, sans accent ni pluriel', () => {
    expect(normalize('Les Appels d’Offres')).toBe('les appel d offre');
    expect(match({ title: 'Nouveaux PÉTROLIERS au large' }, { keywords: ['pétrolier'] })).toMatchObject({ matched: ['pétrolier'], score: 100 });
    expect(match({ title: 'Le candidat invalidé' }, { keywords: ['can'] })).toBeNull();
  });
  it('reconnaît une activité par sa rubrique ou par ses termes', () => {
    expect(match({ category: 'Santé' }, { categories: ['sante'] }).matched).toEqual(['Santé']);
    expect(match({ title: 'Comilog augmente sa production' }, { categories: ['mines'] })).not.toBeNull();
    expect(match({ title: 'Affaire Cuisin’Or à Port-Gentil' }, { categories: ['mines', 'transport'] })).toBeNull();
  });
  it('le mode précis ignore le résumé', () => {
    const art = { title: 'Conseil des ministres', summary: 'La SEEG sera restructurée.' };
    expect(match(art, { keywords: ['seeg'] })).not.toBeNull();
    expect(match(art, { keywords: ['seeg'], scope: 'precis' })).toBeNull();
  });
  it('limite à une zone', () => {
    expect(match({ title: 'Santé : un hôpital à Oyem' }, { categories: ['sante'], zone: 'woleu-ntem' })).not.toBeNull();
    expect(match({ title: 'Santé : un hôpital à Mouila' }, { categories: ['sante'], zone: 'woleu-ntem' })).toBeNull();
  });
  it('suit une activité libre et les critères de l’agent, sans écarter un mot-clé du client', () => {
    expect(match({ title: 'Une pâtisserie ouvre à Oyem' }, { other_activity: 'Boulangerie et pâtisserie' })).not.toBeNull();
    expect(match({ title: 'La farine manque' }, { other_activity: 'Boulangerie', agent_terms: ['farine'] }).matched).toEqual(['Boulangerie']);
    const football = { title: 'Football : la SEEG battue' };
    expect(match(football, { categories: ['energie'], agent_exclusions: ['football'] })).toBeNull();
    expect(match(football, { keywords: ['seeg'], agent_exclusions: ['football'] })).not.toBeNull();
    // Mot-clé du client hors du titre : l'exclusion l'emporte
    expect(match({ title: 'Football : Oyem gagne', summary: 'La formation domine.' }, { keywords: ['formation'], agent_exclusions: ['football'] })).toBeNull();
  });
  it('ignore un mot cité en passant dans le corps de l’article', () => {
    const suivi = { keywords: ['formation'], categories: ['education'] };
    const corps = `${'La rencontre a tenu ses promesses. '.repeat(12)} La formation d’Oyem et ses étudiants jubilent.`;
    expect(match({ title: 'Oyem AC s’offre le CF Mounana', category: 'Sport', summary: corps, summary_ai: 'Oyem AC bat Mounana.' }, suivi)).toBeNull();
    expect(match({ title: 'La CNT précise les pièces à fournir', category: 'Transport', summary: corps }, suivi)).toBeNull();
    expect(match({ title: 'Nouvel accord', summary: 'La formation des jeunes au centre du projet.' }, suivi)).not.toBeNull();
    // Une ville citée dans le corps suffit toujours à situer l'article
    expect(match({ title: 'La formation des enseignants', summary: `${corps} À Bitam.` }, { ...suivi, zone: 'woleu-ntem' })).not.toBeNull();
  });
  it('demande un sujet central pour un article de sport, sauf à qui suit le sport', () => {
    const sport = { title: 'Mangasport gagne', category: 'Sport', summary_ai: 'La formation de Moanda domine.' };
    expect(match(sport, { keywords: ['formation'] })).toBeNull();
    expect(match(sport, { keywords: ['formation'], categories: ['sport'] })).not.toBeNull();
    expect(match({ ...sport, title: 'Fégafoot : formation des arbitres' }, { keywords: ['formation'] })).not.toBeNull();
  });
  it('garde un seul article par titre', () => {
    expect(dedupeByTitle([article(), article({ id: 'a2', title: 'TITRE !' })]).map((a) => a.id)).toEqual(['a1']);
  });
});

describe('notifications', () => {
  const now = new Date('2026-12-27T10:00:00Z');
  const sendToUser = jest.fn(async () => ({ sent: 1 }));
  beforeEach(() => {
    sendToUser.mockClear();
    Object.keys(mockTables).forEach((k) => delete mockTables[k]);
    mockTables.now = '2026-12-27T10:00:00Z';
    mockTables.veille_subscriptions = [
      { user_id: 'client', status: 'active', current_period_end: '2027-01-10T00:00:00Z' },
      { user_id: 'fini', status: 'active', current_period_end: '2026-12-01T00:00:00Z' },
    ];
    mockTables.user_alerts = ['client', 'fini'].map((id) => ({ id: `alerte-${id}`, user_id: id, is_active: true, keywords: ['seeg'], categories: [], scope: 'large', zone: null, created_at: '2026-12-20T00:00:00Z' }));
    mockTables.articles = [article({ title: 'SEEG : retour du courant' }), article({ id: 'a2', title: 'Football' }), article({ id: 'a3', title: 'SEEG, une ancienne panne', created_at: '2026-12-26T20:00:00Z' })];
  });
  it('annonce l’article au seul abonné en cours, avec le titre demandé, une seule fois', async () => {
    expect(await processAlerts({ now, sendToUser })).toMatchObject({ matches: 2, notified: 1 });
    expect(sendToUser).toHaveBeenCalledTimes(1);
    expect(sendToUser.mock.calls[0][0]).toMatchObject({ userId: 'client', notifications: [{ title: 'Alerte Gabon Insight', body: 'SEEG : retour du courant', url: '/article/a1/' }] });
    expect(mockTables.notifications).toHaveLength(1);
    expect(await processAlerts({ now, sendToUser })).toMatchObject({ matches: 0, notified: 0 });
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });
  it('regroupe un afflux d’articles', () => {
    const list = Array.from({ length: 6 }, (_, i) => article({ id: `n${i}`, title: `Titre ${i}` }));
    expect(buildPush(list.slice(0, 5))).toHaveLength(5);
    expect(buildPush(list)).toMatchObject([{ title: 'Alerte Gabon Insight', url: '/veille', body: expect.stringContaining('+ 5 autres') }]);
  });
  it('retire de l’envoi général les seuls clients dont la veille tourne', async () => {
    expect(await usersWithRunningAlerts({ now })).toEqual(['client']);
  });
});

describe('e-mail du matin', () => {
  const matin = new Date('2026-12-28T06:00:00Z'); // 7 h à Libreville
  const send = jest.fn(async () => ({ id: 'x' }));
  beforeEach(() => {
    send.mockReset().mockResolvedValue({ id: 'x' });
    Object.keys(mockTables).forEach((k) => delete mockTables[k]);
    mockTables.veille_subscriptions = [{ user_id: 'client', status: 'trial', current_period_end: '2026-12-28T10:00:00Z' }];
    mockTables.veille_recap_recipients = [{ id: 'r1', user_id: 'client', email: 'c@exemple.ga' }, { id: 'r2', user_id: 'client', email: 'parti@exemple.ga', unsubscribed_at: '2026-12-01' }];
    mockTables.alert_matches = [{ user_id: 'client', created_at: '2026-12-27T12:00:00Z', user_alerts: { name: 'Énergie' }, articles: { id: 'a1', title: 'SEEG <b>& Cie</b>', summary: 'Résumé' } }];
  });
  it('part une fois par jour, sans les désinscrits, avec un texte protégé', async () => {
    expect(await sendMorningRecaps({ now: matin, send, configured: true })).toMatchObject({ sent: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail).toMatchObject({ to: 'c@exemple.ga', subject: 'Votre veille Gabon Insight : 1 article' });
    expect(mail.html).toContain('SEEG &lt;b&gt;&amp; Cie');
    expect(mail.html).toContain('/veille-alertes/desinscription?id=r1');
    await sendMorningRecaps({ now: new Date('2026-12-28T07:00:00Z'), send, configured: true });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('reprend un envoi en échec', async () => {
    send.mockRejectedValueOnce(new Error('panne'));
    expect(await sendMorningRecaps({ now: matin, send, configured: true })).toMatchObject({ failed: 1 });
    expect(await sendMorningRecaps({ now: new Date('2026-12-28T07:00:00Z'), send, configured: true })).toMatchObject({ sent: 1 });
  });
  it('n’envoie rien sans article, avant 7 h ou sans service d’e-mail', async () => {
    expect(await sendMorningRecaps({ now: new Date('2026-12-28T05:00:00Z'), send, configured: true })).toMatchObject({ sent: 0 });
    expect(await sendMorningRecaps({ now: matin, send, configured: false })).toHaveProperty('skipped');
    mockTables.alert_matches = [];
    expect(await sendMorningRecaps({ now: matin, send, configured: true })).toMatchObject({ sent: 0, empty: 1 });
    expect(send).not.toHaveBeenCalled();
  });
});
