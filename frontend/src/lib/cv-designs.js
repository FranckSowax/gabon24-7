/**
 * Modèles de CV : décors, positions et couleurs.
 *
 * Ce fichier existe à l'identique dans backend/services/ et frontend/src/lib/ :
 * le serveur en tire le fichier Word, le site l'aperçu et le PDF. Un test vérifie
 * que les deux copies sont égales. Mesures en millimètres sur une page A4 (210 × 297).
 *
 * Chaque modèle :
 *  - art(p) : décor de la première page, next(p) : décor des suivantes (SVG sans texte) ;
 *  - head : où va le nom : 'band' (sur le bandeau), 'main' (colonne principale), 'center' ou 'mono' (avec initiales) ;
 *  - headHeight : hauteur réservée à l'en-tête pour 'band' ;
 *  - side : colonne secondaire { at: 'left' | 'right', w: largeur, gap: espace avant l'autre colonne, dark } ;
 *  - labels : largeur de la colonne des titres de rubrique ; dates : largeur de la colonne des dates ;
 *  - rail : filet vertical le long des expériences ;
 *  - photo : 'round' ou 'square'.
 */
const { palette } = require('./letterhead-designs');

const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const GREY = '#f3f5f8';

const DESIGNS = {
  direction: {
    name: 'Direction', about: 'Bandeau et colonne à droite', head: 'band', headHeight: 45, photo: 'square',
    left: 16, right: 12, top: 15, bottom: 14, side: { at: 'right', w: 44, gap: 16 },
    art: (p) => rect(148, 0, 62, 297, GREY) + rect(0, 0, 210, 52, p.dark) + rect(0, 52, 210, 1.4, p.c),
    next: () => rect(148, 0, 62, 297, GREY),
  },
  cabinet: {
    name: 'Cabinet', about: 'Classique, une colonne', head: 'center', serif: true, photo: 'square',
    left: 24, right: 24, top: 20, bottom: 18, dates: 34,
    art: (p) => rect(24, 11, 162, 0.9, p.ink) + rect(24, 12.8, 162, 0.25, p.ink),
    next: (p) => rect(24, 11, 162, 0.25, p.ink),
  },
  suisse: {
    name: 'Suisse', about: 'Titres à gauche, très aéré', head: 'main', big: true, photo: 'square',
    left: 18, right: 18, top: 20, bottom: 16, labels: 44,
    art: (p) => rect(18, 0, 26, 5, p.c),
    next: (p) => rect(18, 0, 26, 2.5, p.c),
  },
  colonne: {
    name: 'Colonne', about: 'Colonne de couleur à gauche', head: 'main', photo: 'round',
    left: 10, right: 15, top: 17, bottom: 15, side: { at: 'left', w: 48, gap: 20, dark: true },
    art: (p) => rect(0, 0, 66, 297, p.dark) + rect(66, 0, 1.2, 297, p.c),
    next: (p) => rect(0, 0, 66, 297, p.dark) + rect(66, 0, 1.2, 297, p.c),
  },
  parcours: {
    name: 'Parcours', about: 'Fil des expériences', head: 'main', rail: true, photo: 'round',
    left: 12, right: 16, top: 17, bottom: 15, side: { at: 'left', w: 46, gap: 22 },
    art: (p) => rect(0, 0, 66, 297, GREY) + rect(0, 0, 66, 4, p.c),
    next: () => rect(0, 0, 66, 297, GREY),
  },
  monogramme: {
    name: 'Monogramme', about: 'Initiales et deux colonnes', head: 'mono', photo: 'square',
    left: 18, right: 18, top: 18, bottom: 16, side: { at: 'right', w: 48, gap: 14 },
    art: (p) => rect(0, 294, 210, 3, p.c),
    next: (p) => rect(0, 294, 210, 3, p.c),
  },
};

const TEMPLATES = Object.keys(DESIGNS);
/** Anciens modèles, encore présents dans des CV enregistrés. */
const LEGACY = { moderne: 'colonne', epure: 'cabinet' };
const templateOf = (value) => LEGACY[value] || value;

/** Décor d'une page, en SVG. `first` : première page. */
const artwork = (template, color, first = true) => {
  const design = DESIGNS[template];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="100%" height="100%">${(first ? design.art : design.next)(palette(color))}</svg>`;
};

/** Taille du nom en points : réduite pour les noms longs. */
const nameSize = (name, design) => { const n = name.length; const size = n > 40 ? 17 : n > 28 ? 20 : n > 20 ? 24 : 28; return design.big ? size + 6 : design.serif ? size - 2 : size; };
const initials = (name) => { const words = name.trim().split(/\s+/).filter(Boolean); return ((words[0] || '')[0] || '').concat(words.length > 1 ? words[words.length - 1][0] : '').toUpperCase(); };

const joined = (parts, separator) => parts.filter(Boolean).join(separator);
const period = (item) => joined([item.start, item.end], ' – ');
const contacts = (d) => [d.phone, d.email, d.city, d.link].filter(Boolean);
const lists = (d) => [
  ['Compétences', d.skills],
  ['Langues', d.languages.map((l) => joined([l.name, l.level], ' – '))],
  ['Informations', d.extras],
].map(([label, values]) => [label, values.map((v) => v.trim()).filter(Boolean)]).filter(([, values]) => values.length);

module.exports = { DESIGNS, TEMPLATES, templateOf, palette, artwork, nameSize, initials, joined, period, contacts, lists };
