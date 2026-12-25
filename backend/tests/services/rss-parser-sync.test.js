/**
 * Import des flux RSS directs : un article déjà connu ne doit ni bloquer les
 * suivants, ni faire retélécharger sa page. Aucun appel réseau.
 */

jest.mock('axios');
jest.mock('../../openai-service', () => jest.fn().mockImplementation(() => ({
  generateMockSummary: () => 'résumé',
  generateMockKeywords: () => [],
})));
jest.mock('../../supabase-config', () => ({ supabase: {} }));

const axios = require('axios');
const RSSParserService = require('../../rss-parser-service');

const item = (n) => ({ title: `Titre ${n}`, link: `https://media.example/${n}`, guid: `g${n}`, content: 'texte' });
const FEED_A = { id: 'a', name: 'A', url: 'https://a.example/feed', status: 'active' };
const FEED_B = { id: 'b', name: 'B', url: 'https://b.example/feed', status: 'active' };

function setup({ feeds, knownIds = [], knownUrls = [], addArticle } = {}) {
  const db = {
    getRSSFeeds: jest.fn().mockResolvedValue([FEED_A, FEED_B]),
    getArticles: jest.fn().mockResolvedValue({ articles: [] }),
    updateRSSFeed: jest.fn().mockResolvedValue({}),
    findExistingArticleValues: jest.fn(async (column) => new Set(column === 'url' ? knownUrls : knownIds)),
    addArticle: jest.fn(addArticle || (async (article) => ({ id: `id-${article.external_id}`, ...article }))),
  };
  const service = new RSSParserService(db);
  service.parser = {
    parseURL: jest.fn(async (url) => {
      if (feeds[url] instanceof Error) throw feeds[url];
      return { items: feeds[url] || [] };
    }),
  };
  return { service, db };
}

const saved = (db) => db.addArticle.mock.calls.map(([a]) => a.external_id);

beforeEach(() => {
  axios.get.mockReset().mockResolvedValue({ data: '<html></html>' });
  for (const level of ['log', 'error', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it('un doublon refusé par la base ne bloque pas les articles suivants, toutes sources confondues', async () => {
  const { service, db } = setup({
    feeds: { [FEED_A.url]: [item(1), item(2)], [FEED_B.url]: [item(3)] },
    addArticle: async (a) => (a.external_id === 'g1' ? null : { id: a.external_id }),
  });

  await service.parseFeed(FEED_A);
  await service.parseFeed(FEED_B);

  expect(saved(db)).toEqual(['g1', 'g2', 'g3']);
  expect(service.articles).not.toContain(null);
  expect(service.articles.map((a) => a.id)).toEqual(['g3', 'g2']);
});

it('n\'ouvre pas la page des articles déjà en base (même identifiant ou même adresse)', async () => {
  const { service, db } = setup({
    feeds: { [FEED_A.url]: [item(1), item(2), item(3), item(3)] },
    knownIds: ['g1'],
    knownUrls: ['https://media.example/2'],
  });

  await service.parseFeed(FEED_A);

  expect(saved(db)).toEqual(['g3']);
  expect(axios.get.mock.calls.every(([url]) => url === 'https://media.example/3')).toBe(true);
});

it('un doublon refusé une fois n\'est pas retenté au passage suivant', async () => {
  const duplicate = Object.assign(new Error('duplicate key'), { code: '23505' });
  const { service, db } = setup({
    feeds: { [FEED_A.url]: [item(1)] },
    addArticle: async () => { throw duplicate; },
  });

  await service.parseFeed(FEED_A);
  await service.parseFeed(FEED_A);

  expect(db.addArticle).toHaveBeenCalledTimes(1);
});

it('une vraie erreur d\'écriture est retentée au passage suivant', async () => {
  const { service, db } = setup({
    feeds: { [FEED_A.url]: [item(1)] },
    addArticle: async () => { throw new Error('base indisponible'); },
  });

  await service.parseFeed(FEED_A);
  await service.parseFeed(FEED_A);

  expect(db.addArticle).toHaveBeenCalledTimes(2);
});

it('flux illisible : l\'erreur est enregistrée, puis effacée au succès suivant', async () => {
  const feeds = { [FEED_A.url]: new Error('XML invalide') };
  const { service, db } = setup({ feeds });

  await service.parseFeed(FEED_A);
  expect(db.updateRSSFeed.mock.calls[0][1]).toMatchObject({ last_error: 'XML invalide' });

  feeds[FEED_A.url] = [item(1)];
  await service.parseFeed(FEED_A);
  const success = db.updateRSSFeed.mock.calls[1][1];
  expect(success.last_error).toBeNull();
  expect(success).not.toHaveProperty('total_articles_count');
});

it('syncFeed importe un flux lisible et signale un flux illisible', async () => {
  const { service, db } = setup({ feeds: { [FEED_A.url]: [item(1)], [FEED_B.url]: new Error('404') } });

  await service.syncFeed(FEED_A);
  expect(saved(db)).toEqual(['g1']);
  await expect(service.syncFeed(FEED_B)).rejects.toThrow('404');
});

it('deux synchronisations simultanées n\'en font qu\'une', async () => {
  const { service } = setup({ feeds: {} });
  service.runSync = jest.fn().mockResolvedValue('ok');

  await Promise.all([service.syncAllFeeds(), service.syncAllFeeds()]);
  expect(service.runSync).toHaveBeenCalledTimes(1);

  await service.syncAllFeeds();
  expect(service.runSync).toHaveBeenCalledTimes(2);
});
