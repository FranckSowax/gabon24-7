/** Journal TV : lecture du flux officiel, vidéos retirées de YouTube écartées. */
const { getLatestVideos, parseFeed, isAvailable } = require('../../services/tv-journal');

const entry = (id, date) => `<entry><yt:videoId>${id}</yt:videoId><title>Vidéo ${id}</title><link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/><published>${date}</published></entry>`;
const atom = `<?xml version="1.0"?><feed xmlns:yt="y" xmlns="a"><title>Gabon 24</title>${entry('AAAAAAAAAAA', '2026-12-25T20:00:00+00:00')}${entry('BBBBBBBBBBB', '2026-12-26T20:00:00+00:00')}</feed>`;
const rss = `<?xml version="1.0"?><rss xmlns:media="m"><channel><title>x</title><item><title>JT</title><link>https://www.youtube.com/watch?v=CCCCCCCCCCC</link><pubDate>Sat, 26 Dec 2026 20:12:06 GMT</pubDate></item></channel></rss>`;

function youtube({ official = atom, removed = [] } = {}) {
  return jest.fn(async (url, options) => {
    if (url.includes('oembed')) return { status: removed.some((id) => options.params.url.endsWith(id)) ? 404 : 200 };
    if (url.includes('videos.xml')) { if (!official) throw new Error('panne'); return { data: official }; }
    return { data: rss };
  });
}

it('lit les flux YouTube et rss.app, du plus récent au plus ancien', () => {
  expect(parseFeed(atom).map((video) => video.id)).toEqual(['BBBBBBBBBBB', 'AAAAAAAAAAA']);
  expect(parseFeed(rss)[0]).toMatchObject({ id: 'CCCCCCCCCCC', thumbnail: 'https://i.ytimg.com/vi/CCCCCCCCCCC/hqdefault.jpg', publishedAt: '2026-12-26T20:12:06.000Z' });
});
it('écarte une vidéo retirée de YouTube', async () => {
  expect((await getLatestVideos({ get: youtube({ removed: ['BBBBBBBBBBB'] }) })).map((video) => video.id)).toEqual(['AAAAAAAAAAA']);
});
it('passe au flux de secours si YouTube ne répond pas', async () => {
  expect((await getLatestVideos({ get: youtube({ official: null }) }))[0].id).toBe('CCCCCCCCCCC');
});
it('garde la vidéo quand la vérification elle-même échoue', async () => {
  expect(await isAvailable('AAAAAAAAAAA', async () => { throw new Error('délai'); })).toBe(true);
  expect(await isAvailable('AAAAAAAAAAA', async () => ({ status: 429 }))).toBe(true);
  expect(await isAvailable('AAAAAAAAAAA', async () => ({ status: 401 }))).toBe(true);
});
