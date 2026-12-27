/**
 * Modèles de papier à en-tête : décors, positions et couleurs.
 *
 * Ce fichier existe à l'identique dans backend/services/ et frontend/src/lib/ :
 * le serveur en tire le fichier Word, le site l'aperçu. Un test vérifie que les
 * deux copies sont égales. Mesures en millimètres sur une page A4 (210 × 297).
 *
 * Chaque modèle :
 *  - art(p) : décor de la page, en SVG sans texte (p = palette) ;
 *  - on : l'en-tête est écrit sur un fond de couleur ;
 *  - align : 'split' (nom à gauche, coordonnées à droite), 'left' ou 'center' ;
 *  - side / gap : largeur de la colonne de droite et espace qui la précède ;
 *  - header / footer : distance au bord de la page ;
 *  - left / right / top / bottom : marges du texte.
 */

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
/** Mélange `hex` avec `other` ; part = proportion de `other`. */
const mix = (hex, other, part) => { const b = channels(other); return toHex(channels(hex).map((v, i) => v + (b[i] - v) * part)); };
const luminance = (hex) => channels(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; })
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

/** Nuances d'une couleur. `ink` reste lisible sur blanc, `on` sur la couleur, `onDark` sur la teinte foncée. */
function palette(color) {
  const c = color.toLowerCase();
  let ink = c;
  for (let i = 0; i < 20 && contrast(ink, '#ffffff') < 4.5; i += 1) ink = mix(ink, '#000000', 0.1);
  return {
    c, ink,
    dark: mix(c, '#0b1220', 0.45),
    mid: mix(c, '#ffffff', 0.4),
    light: mix(c, '#ffffff', 0.72),
    pale: mix(c, '#ffffff', 0.9),
    on: contrast(c, '#ffffff') >= 3.5 ? '#ffffff' : '#111827',
    onDark: contrast(mix(c, '#0b1220', 0.45), '#ffffff') >= 3.5 ? '#ffffff' : '#111827',
  };
}

const poly = (points, fill) => `<polygon points="${points}" fill="${fill}"/>`;
const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const circle = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const ring = (x, y, r, stroke, width) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;

function mosaic(p) {
  // Carrés de 12 mm coupés en triangles ou en quarts de disque, en haut à droite.
  const s = 12;
  const tiles = [
    [0, 0, 'q1', p.light], [1, 0, 't1', p.mid], [2, 0, 'r', p.c], [3, 0, 'q2', p.dark], [4, 0, 't2', p.c], [5, 0, 'r', p.dark],
    [2, 1, 'q3', p.light], [3, 1, 't2', p.c], [4, 1, 'r', p.mid], [5, 1, 'q1', p.c],
    [4, 2, 't1', p.light], [5, 2, 'q2', p.mid],
    [5, 3, 't2', p.light],
  ];
  return tiles.map(([i, j, kind, fill]) => {
    const x = 138 + i * s;
    const y = j * s;
    if (kind === 'r') return rect(x, y, s, s, fill);
    if (kind === 't1') return poly(`${x},${y} ${x + s},${y} ${x + s},${y + s}`, fill);
    if (kind === 't2') return poly(`${x + s},${y} ${x + s},${y + s} ${x},${y + s}`, fill);
    if (kind === 'q1') return path(`M${x},${y} H${x + s} V${y + s} A${s},${s} 0 0 1 ${x},${y}Z`, fill);
    if (kind === 'q2') return path(`M${x + s},${y + s} H${x} A${s},${s} 0 0 1 ${x + s},${y}Z`, fill);
    return path(`M${x + s},${y} V${y + s} A${s},${s} 0 0 1 ${x},${y}Z`, fill);
  }).join('');
}

const DESIGNS = {
  horizon: {
    name: 'Horizon', on: true, align: 'split', side: 48, gap: 10, header: 9, footer: 13, left: 18, right: 18, top: 52, bottom: 36,
    art: (p) => rect(0, 0, 210, 38, p.c) + poly('149,0 210,0 210,38 139,38', p.dark) + poly('144,0 149,0 139,38 134,38', p.mid)
      + rect(0, 38, 210, 1.2, p.light)
      + rect(0, 289, 210, 8, p.c) + poly('150,289 210,289 210,297 145,297', p.dark) + poly('146,289 150,289 145,297 141,297', p.mid),
  },
  vague: {
    name: 'Vague', align: 'split', header: 30, footer: 17, left: 20, right: 20, top: 66, bottom: 42,
    art: (p) => path('M0,0 H210 V21 C170,33 128,6 82,17 C48,25 22,29 0,20Z', p.light)
      + path('M0,0 H210 V13 C176,27 132,3 88,12 C52,20 24,23 0,14Z', p.mid)
      + path('M0,0 H210 V6 C178,19 138,-1 94,7 C56,14 26,16 0,8Z', p.c)
      + path('M0,297 H210 V284 C172,279 140,294 96,289 C56,284 28,281 0,287Z', p.light)
      + path('M0,297 H210 V289 C174,284 142,297 98,293 C58,288 30,287 0,292Z', p.c),
  },
  diagonale: {
    name: 'Diagonale', align: 'left', header: 16, footer: 13, left: 20, right: 20, top: 56, bottom: 36,
    art: (p) => poly('120,0 210,0 210,62', p.light) + poly('142,0 210,0 210,47', p.mid) + poly('164,0 210,0 210,32', p.c) + poly('187,0 210,0 210,16', p.dark)
      + poly('0,262 0,297 24,297', p.light) + poly('0,275 0,297 15,297', p.c) + poly('0,287 0,297 7,297', p.dark),
  },
  colonne: {
    name: 'Colonne', align: 'split', header: 17, footer: 13, left: 32, right: 18, top: 58, bottom: 36,
    art: (p) => rect(0, 0, 15, 297, p.c) + rect(0, 0, 15, 46, p.dark) + rect(15, 0, 1.6, 297, p.light)
      + [0, 1, 2, 3, 4, 5].map((i) => [0, 1].map((j) => circle(5 + j * 5, 262 + i * 5, 0.8, p.on)).join('')).join('')
      + rect(32, 46, 22, 1.4, p.c),
  },
  minimal: {
    name: 'Minimal', align: 'split', caps: true, header: 18, footer: 14, left: 24, right: 24, top: 60, bottom: 38,
    art: (p) => rect(24, 11, 9, 2.4, p.c) + rect(34.5, 11, 2.4, 2.4, p.light) + rect(24, 48, 162, 0.35, p.mid)
      + rect(24, 266, 162, 0.35, p.mid) + rect(177, 283, 9, 2.4, p.c) + rect(173.1, 283, 2.4, 2.4, p.light),
  },
  cercles: {
    name: 'Cercles', align: 'left', header: 16, footer: 13, left: 20, right: 20, top: 58, bottom: 36,
    art: (p) => circle(199, 6, 46, p.pale) + circle(206, 2, 33, p.light) + circle(178, 5, 15, p.mid) + circle(210, 0, 22, p.c)
      + ring(164, 24, 6, p.c, 0.8) + circle(151, 10, 2.2, p.dark)
      + circle(0, 297, 18, p.pale) + circle(0, 297, 11, p.c) + ring(9, 271, 3, p.mid, 0.8),
  },
  prestige: {
    name: 'Prestige', align: 'center', serif: true, header: 19, footer: 19, left: 28, right: 28, top: 68, bottom: 46,
    art: (p) => `<rect x="9" y="9" width="192" height="279" fill="none" stroke="${p.c}" stroke-width="0.9"/>`
      + `<rect x="11.5" y="11.5" width="187" height="274" fill="none" stroke="${p.mid}" stroke-width="0.3"/>`
      + [[9, 9], [201, 9], [9, 288], [201, 288]].map(([x, y]) => rect(x - 4, y - 4, 8, 8, '#ffffff')
        + poly(`${x},${y - 3} ${x + 3},${y} ${x},${y + 3} ${x - 3},${y}`, p.c)).join('')
      + rect(60, 57, 40, 0.35, p.mid) + rect(110, 57, 40, 0.35, p.mid) + poly('105,55 107.2,57.2 105,59.4 102.8,57.2', p.c),
  },
  mosaique: {
    name: 'Mosaïque', align: 'left', header: 16, footer: 13, left: 20, right: 20, top: 60, bottom: 36,
    art: (p) => mosaic(p) + Array.from({ length: 35 }, (_, i) => rect(i * 6, 291, 6, 6, [p.c, p.light, p.dark, p.mid, p.light][i % 5])).join(''),
  },
};

const LAYOUTS = Object.keys(DESIGNS);

/** Décor de la page complète, en SVG. */
const artwork = (layout, color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210" height="297">${DESIGNS[layout].art(palette(color))}</svg>`;

/** Taille du nom en points : réduite pour les noms longs. */
const nameSize = (company, design) => { const n = company.length; const size = n > 60 ? 12 : n > 36 ? 15 : n > 22 ? 19 : 24; return design.caps ? Math.round(size * 0.72) : size; };

const joined = (parts) => parts.filter(Boolean).join('  •  ');

/** Coordonnées à droite de l'en-tête, pour les modèles « split ». */
const headerContacts = (d) => (DESIGNS[d.layout].align === 'split' ? [d.address, d.phone && `Tél. : ${d.phone}`, d.email, d.website].filter(Boolean) : []);

/** Largeur de la colonne de droite : coordonnées, ou place laissée au décor. */
const sideWidth = (d) => { const { align, side = 58 } = DESIGNS[d.layout]; return align === 'left' ? 48 : headerContacts(d).length ? side : 0; };

/** Lignes du pied de page. */
const footerLines = (d) => [
  joined([d.company, d.legalForm, d.rccm && `RCCM : ${d.rccm}`, d.nif && `NIF : ${d.nif}`]),
  headerContacts(d).length ? '' : joined([d.address, d.phone && `Tél. : ${d.phone}`, d.email, d.website]),
  d.footerNote || '',
].filter(Boolean);

module.exports = { DESIGNS, LAYOUTS, palette, artwork, nameSize, sideWidth, headerContacts, footerLines };
