const fs = require('fs');
const path = require('path');
const { LAYOUTS, palette, artwork } = require('../../services/letterhead-designs');
const { buildFile } = require('../../services/word-documents');

const base = { company: 'Ma Société', tagline: '', legalForm: '', rccm: '', nif: '', address: 'Libreville', phone: '', email: '', website: '', footerNote: '' };

it('le site et le serveur utilisent les mêmes modèles', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '../../..', p), 'utf8');
  expect(read('frontend/src/lib/letterhead-designs.js')).toBe(read('backend/services/letterhead-designs.js'));
});

it.each(LAYOUTS)('produit un fichier Word avec le modèle %s', async (layout) => {
  const file = await buildFile('letterhead', { ...base, layout, color: '#e8b45a' }, null);
  expect(file.subarray(0, 2).toString()).toBe('PK');
  expect(file.includes('word/header1.xml')).toBe(true);
  expect(artwork(layout, '#e8b45a')).not.toMatch(/undefined|NaN/);
});

it.each(['#ffffff', '#e8b45a', '#4d553e', '#000000'])('garde un texte lisible avec la couleur %s', (color) => {
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const p = palette(color);
  expect(contrast(p.ink, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  expect(contrast(p.on, p.c)).toBeGreaterThanOrEqual(3.5);
  expect(contrast(p.onDark, p.dark)).toBeGreaterThanOrEqual(3.5);
});
