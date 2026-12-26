/**
 * Repérage des articles sponsorisés, pour que les lecteurs voient toujours la
 * mention « Publicité » (page de l'article, accueil, tendances, recherche).
 *
 * WHY: ces articles étaient mêlés aux actualités sans aucune mention. Rien
 * dans les réponses de l'API ne permettait au site de les distinguer.
 *
 * Un article sponsorisé est reconnu à son `external_id`, écrit par
 * services/campaign-creation.js : `sponsored-<id de la campagne>`.
 *
 * @example
 *   isSponsoredArticle({ external_id: 'sponsored-42' }); // => true
 *   const articles = await flagSponsoredArticles(supabase, rpcRows);
 */

const SPONSORED_PREFIX = 'sponsored-';

/** @param {{external_id?: string|null}|null|undefined} article */
function isSponsoredArticle(article) {
  return typeof article?.external_id === 'string' && article.external_id.startsWith(SPONSORED_PREFIX);
}

/**
 * Ajoute `is_sponsored` à des lignes qui n'ont pas `external_id` (résultats des
 * fonctions SQL de recherche et de tendances), par une seule lecture.
 * Ne lève jamais : un échec est journalisé et la liste reste affichée.
 *
 * @param {object} supabase
 * @param {Array<{id?: string, article_id?: string}>} articles
 * @returns {Promise<object[]>}
 */
async function flagSponsoredArticles(supabase, articles) {
  const list = articles || [];
  const ids = list.map((article) => article.article_id || article.id).filter(Boolean);
  if (ids.length === 0) return list;

  let sponsoredIds = new Set();
  try {
    const { data, error } = await supabase
      .from('articles')
      .select('id')
      .in('id', ids)
      .like('external_id', `${SPONSORED_PREFIX}%`);
    if (error) throw error;
    sponsoredIds = new Set((data || []).map((row) => row.id));
  } catch (err) {
    console.error('❌ Articles sponsorisés non repérés:', err.message);
  }

  return list.map((article) => ({
    ...article,
    is_sponsored: isSponsoredArticle(article) || sponsoredIds.has(article.article_id || article.id),
  }));
}

module.exports = { SPONSORED_PREFIX, isSponsoredArticle, flagSponsoredArticles };
