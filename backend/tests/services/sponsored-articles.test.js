/** Repérage des articles sponsorisés (mention « Publicité »). Supabase simulé. */

const { isSponsoredArticle, flagSponsoredArticles } = require('../../services/sponsored-articles');

function makeSupabase({ data = [], error = null } = {}) {
  const query = {
    select: jest.fn(() => query),
    in: jest.fn(() => query),
    like: jest.fn(async () => ({ data, error })),
  };
  return { from: jest.fn(() => query), query };
}

describe('isSponsoredArticle', () => {
  it.each([
    [{ external_id: 'sponsored-42' }, true],
    [{ external_id: 'https://gabonreview.com/?p=1' }, false],
    [{ external_id: 'non-sponsored-42' }, false],
    [{ external_id: null }, false],
    [{}, false],
    [null, false],
  ])('%j → %s', (article, expected) => {
    expect(isSponsoredArticle(article)).toBe(expected);
  });
});

describe('flagSponsoredArticles', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('marque les lignes des fonctions SQL, avec `id` ou `article_id`', async () => {
    const supabase = makeSupabase({ data: [{ id: 'b' }, { id: 'c' }] });

    const result = await flagSponsoredArticles(supabase, [{ id: 'a' }, { id: 'b' }, { article_id: 'c' }]);

    expect(supabase.query.in).toHaveBeenCalledWith('id', ['a', 'b', 'c']);
    expect(result.map((a) => a.is_sponsored)).toEqual([false, true, true]);
  });

  it('n\'interroge pas la base pour une liste vide', async () => {
    const supabase = makeSupabase();
    expect(await flagSponsoredArticles(supabase, [])).toEqual([]);
    expect(await flagSponsoredArticles(supabase, null)).toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('garde la liste, et ce que external_id dit déjà, si la lecture échoue', async () => {
    const supabase = makeSupabase({ error: { message: 'injoignable' } });

    const result = await flagSponsoredArticles(supabase, [{ id: 'a' }, { id: 'b', external_id: 'sponsored-1' }]);

    expect(result.map((a) => a.is_sponsored)).toEqual([false, true]);
    expect(console.error).toHaveBeenCalled();
  });
});
