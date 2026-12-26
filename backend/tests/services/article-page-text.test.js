/** Lecture du texte d'un article sur la page du média (client HTTP simulé). */

const { fetchArticlePageText, extractArticleText } = require('../../services/article-page-text');

const PARAGRAPH = 'La commune ouvre un nouveau marché couvert de deux cents places au centre-ville. ';
const page = (body) => `<html><body class="share-enabled">${body}</body></html>`;
const ARTICLE = page(`
  <nav><p>${'Menu du site avec beaucoup de liens. '.repeat(20)}</p></nav>
  <div class="entry-content">
    <p>${PARAGRAPH.repeat(5)}</p>
    <p>Lire aussi : un tout autre article publié hier par la rédaction</p>
    <div class="related-posts"><p>${'Un article lié qui ne doit pas être repris. '.repeat(3)}</p></div>
    <script>console.log('non')</script>
  </div>`);

describe('extractArticleText', () => {
  it('garde l\'article, sans menu, renvois ni articles liés', () => {
    const text = extractArticleText(ARTICLE);
    expect(text).toContain('nouveau marché couvert');
    expect(text).not.toMatch(/Menu du site|Lire aussi|article lié|console/);
  });

  it('renvoie une chaîne vide quand la page ne contient pas d\'article', () => {
    expect(extractArticleText(page('<p>One moment, please...</p>'))).toBe('');
    expect(extractArticleText(null)).toBe('');
  });
});

describe('fetchArticlePageText', () => {
  it('lit la page du média', async () => {
    await expect(fetchArticlePageText('https://media.example/article', { get: async () => ARTICLE })).resolves.toContain('nouveau marché');
  });

  it.each(['https://www.facebook.com/reel/1/', 'https://news.google.com/articles/x', 'http://127.0.0.1/admin', 'pas une adresse', null])('n\'appelle pas %s', async (url) => {
    const get = jest.fn();
    await expect(fetchArticlePageText(url, { get })).resolves.toBe('');
    expect(get).not.toHaveBeenCalled();
  });

  it('renvoie une chaîne vide si le site ne répond pas', async () => {
    await expect(fetchArticlePageText('https://media.example/a', { get: async () => { throw new Error('timeout'); } })).resolves.toBe('');
  });
});
