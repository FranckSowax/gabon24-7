/**
 * Texte d'un article lu sur la page du média.
 *
 * WHY: la plupart des flux ne donnent que les premières lignes (souvent moins
 * de 250 caractères). Un résumé tiré de cet extrait répète le titre ; demandé
 * plus long, il inventerait. On lit donc la page une fois, au moment de
 * l'enrichissement. Le texte sert seulement à rédiger le résumé : il n'est ni
 * enregistré ni affiché, et la fenêtre renvoie vers l'article du média.
 *
 * @example
 *   const text = await fetchArticlePageText('https://gabonactu.com/...');
 *   // -> texte de l'article, ou '' si la page est illisible
 */

const axios = require('axios');
const cheerio = require('cheerio');
const { assertPublicUrl, safeRequestOptions } = require('../utils/ssrf-guard');

const REQUEST_TIMEOUT_MS = 8000;
const MAX_TEXT_LENGTH = 6000;
const MIN_PARAGRAPH_LENGTH = 40;
const USER_AGENT = 'Mozilla/5.0 (compatible; GabonInsightBot/1.0; +https://gaboninsight.com)';

// Ces pages demandent une connexion ou ne font que rediriger.
const UNREADABLE_HOSTS = /(^|\.)(facebook\.com|fb\.watch|instagram\.com|tiktok\.com|x\.com|twitter\.com|youtube\.com|youtu\.be|news\.google\.com)$/i;

const NOISE = 'script, style, noscript, iframe, form, nav, aside, footer, header, figure, figcaption, .sharedaddy, .jp-relatedposts, [class*="related"], [class*="newsletter"], [class*="comment"], [class*="share"]';
const LINK_TO_OTHER_ARTICLE = /^(lire aussi|à lire aussi|lire également|voir aussi)\b/i;
const CONTAINERS = ['[itemprop="articleBody"]', '.entry-content', '.post-content', '.td-post-content', '.article-content', '.content-inner', 'article', 'main'];

function _clean(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

/** Paragraphes de l'article, sans menus, partages ni articles liés. */
function extractArticleText(html) {
  const $ = cheerio.load(String(html || ''));
  // Un thème peut mettre « share » ou « comment » sur body : ne pas vider la page.
  $(NOISE).not('html, body, article, main').remove();

  for (const selector of CONTAINERS) {
    // Une page peut contenir plusieurs blocs de ce type : le plus long est l'article.
    const texts = $(selector).toArray().map((element) => $(element).find('p').toArray()
      .map((p) => _clean($(p).text()))
      .filter((paragraph) => paragraph.length >= MIN_PARAGRAPH_LENGTH && !LINK_TO_OTHER_ARTICLE.test(paragraph))
      .join('\n'));
    const longest = texts.reduce((best, text) => (text.length > best.length ? text : best), '');
    if (longest.length >= 300) return longest.slice(0, MAX_TEXT_LENGTH);
  }
  return '';
}

async function _defaultGet(url) {
  const response = await axios.get(url, {
    timeout: REQUEST_TIMEOUT_MS,
    maxRedirects: 3,
    maxContentLength: 3 * 1024 * 1024,
    responseType: 'text',
    transformResponse: [(data) => data],
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    ...safeRequestOptions(),
  });
  return response.data;
}

/** Ne lève jamais : renvoie '' si la page ne peut pas être lue. */
async function fetchArticlePageText(url, { get = _defaultGet } = {}) {
  try {
    const parsed = assertPublicUrl(url);
    if (UNREADABLE_HOSTS.test(parsed.hostname)) return '';
    return extractArticleText(await get(parsed.href));
  } catch {
    return '';
  }
}

module.exports = { fetchArticlePageText, extractArticleText };
