const { generateIllustration, UNAVAILABLE } = require('../../services/projectIllustration');

const realFetch = global.fetch;
const answer = (status, body) => { global.fetch = jest.fn(async () => ({ ok: status < 400, status, json: async () => body })); };

beforeEach(() => { process.env.OPENROUTER_API_KEY = 'cle-test'; delete process.env.AI_IMAGE_MODEL; });
afterEach(() => { global.fetch = realFetch; delete process.env.OPENROUTER_API_KEY; });

test.each([['infographic', '4:5'], ['flyer', '4:5'], ['logo', '1:1']])('%s : Muse Image par OpenRouter, format %s', async (kind, ratio) => {
  answer(200, { data: [{ b64_json: Buffer.from('image').toString('base64'), media_type: 'image/png' }] });
  const result = await generateIllustration(kind, { proposition_titre: 'Boulangerie' }, []);
  expect(result.buffer.toString()).toBe('image');
  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toBe('https://openrouter.ai/api/v1/images');
  expect(options.headers.Authorization).toBe('Bearer cle-test');
  const body = JSON.parse(options.body);
  expect(body).toMatchObject({ model: 'meta/muse-image', aspect_ratio: ratio, output_format: 'png', n: 1 });
  expect(body.prompt).toContain('Boulangerie');
});

test('le détail du fournisseur n\'est jamais montré à l\'utilisateur', async () => {
  answer(402, { error: { message: 'Insufficient credits, add more at https://openrouter.ai' } });
  await expect(generateIllustration('logo', {}, [])).rejects.toThrow(UNAVAILABLE);
  answer(200, { data: [] });
  await expect(generateIllustration('logo', {}, [])).rejects.toThrow(UNAVAILABLE);
  delete process.env.OPENROUTER_API_KEY;
  await expect(generateIllustration('logo', {}, [])).rejects.toThrow(UNAVAILABLE);
});
