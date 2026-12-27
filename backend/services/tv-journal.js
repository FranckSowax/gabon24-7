/**
 * Dernières vidéos de Gabon 24 pour le module « Journal TV ».
 *
 * WHY: le flux rss.app garde les vidéos retirées de YouTube ; leur vignette est
 * alors une image grise et leur lien ne mène à rien. On lit donc le flux
 * officiel de la chaîne, rss.app ne servant que de secours, et on vérifie que la
 * vidéo mise en avant existe encore.
 */
const axios = require('axios');
const { DOMParser } = require('@xmldom/xmldom');

const FEEDS = [
  'https://www.youtube.com/feeds/videos.xml?channel_id=UC7E__Dp9FSIgt6iMa5_uvlw',
  'https://rss.app/feeds/JMQQ0e08D1OlELDI.xml',
];
const VIDEO_ID = /(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|ytimg\.com\/vi\/)([\w-]{11})/;
const MAX_VIDEOS = 5;

/** Lit un flux Atom (YouTube) ou RSS (rss.app). */
function parseFeed(xml) {
  const doc = new DOMParser({ onError: () => {} }).parseFromString(xml, 'text/xml');
  const nodes = ['entry', 'item'].flatMap((tag) => Array.from(doc.getElementsByTagName(tag)));
  return nodes.flatMap((node) => {
    const element = (name) => node.getElementsByTagName(name)[0];
    const text = (name) => (element(name)?.textContent || '').trim();
    const id = text('yt:videoId')
      || [text('link'), element('link')?.getAttribute('href'), text('description'), element('media:content')?.getAttribute('url')]
        .map((value) => VIDEO_ID.exec(value || '')?.[1]).find(Boolean);
    const date = new Date(text('published') || text('pubDate'));
    const title = text('title');
    if (!id || !title || Number.isNaN(date.getTime())) return [];
    return [{
      id,
      title,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${id}`,
      publishedAt: date.toISOString(),
    }];
  }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** Faux seulement si YouTube dit que la vidéo n'existe plus ou est privée ; un doute (panne, limite) la garde. */
async function isAvailable(id, get = axios.get) {
  try {
    const { status } = await get('https://www.youtube.com/oembed', {
      params: { url: `https://www.youtube.com/watch?v=${id}`, format: 'json' },
      timeout: 8000,
      validateStatus: () => true,
    });
    return ![400, 403, 404].includes(status);
  } catch {
    return true;
  }
}

async function getLatestVideos({ get = axios.get } = {}) {
  let lastError = new Error('aucune vidéo');
  for (const feed of FEEDS) {
    try {
      const { data } = await get(feed, { timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GabonInsight/1.0)' } });
      const candidates = parseFeed(data).slice(0, MAX_VIDEOS * 2);
      const available = await Promise.all(candidates.map(({ id }) => isAvailable(id, get)));
      const videos = candidates.filter((_, index) => available[index]).slice(0, MAX_VIDEOS);
      if (videos.length) return videos;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

module.exports = { getLatestVideos, parseFeed, isAvailable };
