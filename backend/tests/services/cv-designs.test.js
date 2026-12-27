const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { TEMPLATES, artwork } = require('../../services/cv-designs');
const { buildFile } = require('../../services/word-documents');

const cv = {
  color: '#e8b45a', fullName: 'Prénom Nom', headline: 'Comptable', profile: 'Profil.', phone: '', email: '', city: 'Libreville', link: '',
  skills: ['Excel'], extras: [], languages: [{ name: 'Français', level: '' }], education: [{ degree: 'Licence', school: '', place: '', year: '2015' }],
  experiences: [{ role: 'Caissier', company: 'Boutique', place: '', start: '2020', end: '', bullets: ['Tient la caisse.'] }],
};

it('le site et le serveur utilisent les mêmes modèles de CV', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '../../..', p), 'utf8');
  expect(read('frontend/src/lib/cv-designs.js')).toBe(read('backend/services/cv-designs.js'));
});

it.each(TEMPLATES)('produit un fichier Word avec le modèle %s, avec ou sans photo, et même presque vide', async (template) => {
  const data = await sharp({ create: { width: 48, height: 48, channels: 3, background: 'red' } }).jpeg().toBuffer();
  const empty = { ...cv, template, headline: '', profile: '', city: '', skills: [], languages: [], education: [], experiences: [] };
  for (const [d, image] of [[{ ...cv, template }, { data, width: 48, height: 48, type: 'jpg' }], [{ ...cv, template }, null], [empty, null]]) {
    expect((await buildFile('cv', d, image)).subarray(0, 2).toString()).toBe('PK');
  }
  expect(artwork(template, '#e8b45a') + artwork(template, '#e8b45a', false)).not.toMatch(/undefined|NaN/);
});
