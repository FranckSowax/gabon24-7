/**
 * financePdfService — Génération PDF dossier de financement Gabon Insight
 *
 * Produit un PDF A4 multi-pages : couverture, pitch, business plan,
 * simulation de crédit, plan d'action, KPIs.
 *
 * Usage:
 *   const buffer = await generateFinanceDossier({ submission, project, simulation, score });
 *   // → Buffer Node, à streamer en réponse HTTP ou pièce jointe email
 */

const PDFDocument = require('pdfkit');

const COLORS = {
  primary: '#697357',   // vert Gabon Insight Project
  dark: '#0f172a',
  text: '#1e293b',
  muted: '#64748b',
  border: '#cbd5e1',
  accent: '#10b981',
  warn: '#ef4444',
};

function fmtXaf(n) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  return new Intl.NumberFormat('fr-FR').format(Math.round(n)).replace(/\s/g, ' ') + ' FCFA';
}
function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function safeText(s, fallback = '—') {
  if (!s) return fallback;
  return String(s).trim();
}

/**
 * Génère le PDF en mémoire et retourne un Buffer.
 * @returns Promise<Buffer>
 */
async function generateFinanceDossier({ submission, project, simulation, score, userInfo }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 60, bottom: 60, left: 50, right: 50 },
        info: {
          Title: `Dossier de financement — ${safeText(project?.proposition_titre, 'Projet')}`,
          Author: 'Gabon Insight',
          Subject: 'Demande de financement',
          Keywords: 'financement, Gabon, entrepreneuriat',
        },
      });

      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      drawCoverPage(doc, { submission, project, score, simulation });
      doc.addPage();
      drawProjectSection(doc, { project });
      drawProjectProfileSection(doc, { project });
      doc.addPage();
      drawSimulationSection(doc, { simulation, submission });
      if (project?.proposition_actions_immediates?.length || project?.proposition_avantages_concurrentiels?.length) {
        doc.addPage();
        drawActionPlanSection(doc, { project });
      }
      drawFooter(doc, { submission, userInfo });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

// =====================================================================
// PAGES
// =====================================================================

function drawCoverPage(doc, { submission, project, score, simulation }) {
  const W = doc.page.width;
  const M = doc.page.margins.left;

  doc.rect(0, 0, W, 8).fill(COLORS.primary);

  doc.fillColor(COLORS.dark)
    .font('Helvetica-Bold').fontSize(28)
    .text('Dossier de financement', M, 80);
  doc.fillColor(COLORS.primary)
    .font('Helvetica-Bold').fontSize(36)
    .text('Gabon Insight Project', M, 115);

  doc.fillColor(COLORS.muted)
    .font('Helvetica').fontSize(11)
    .text('Dossier préparé avec Gabon Insight', M, 165);

  const boxY = 220;
  doc.roundedRect(M, boxY, W - 2 * M, 165, 10).fillAndStroke('#f3f5ef', COLORS.primary);

  doc.fillColor(COLORS.dark)
    .font('Helvetica-Bold').fontSize(18)
    .text(safeText(project?.proposition_titre, 'Projet sans titre'), M + 20, boxY + 25, { width: W - 2 * M - 40 });

  doc.fillColor(COLORS.muted)
    .font('Helvetica').fontSize(10)
    .text(`Secteur : ${safeText(project?.secteur_selectionne, 'Non précisé')}`, M + 20, boxY + 70);

  const kvY = boxY + 100;
  // Ce que le financeur prêterait : le coût du projet moins l'apport.
  const credit = simulation?.montant_demande ? simulation.montant_demande - (simulation.apport_personnel || 0) : submission?.montant_demande;
  drawKv(doc, M + 20, kvY, 'Crédit demandé', fmtXaf(credit));
  drawKv(doc, M + 200, kvY, 'Score Financement', score?.score !== undefined && score?.score !== null ? `${score.score}/100` : '—');
  drawKv(doc, M + 360, kvY, 'Référence', safeText(submission?.reference || submission?.id?.slice(0, 8).toUpperCase(), 'À venir'));

  doc.fillColor(COLORS.muted)
    .font('Helvetica').fontSize(9)
    .text(`Dossier généré le ${fmtDate(new Date())} par Gabon Insight`, M, doc.page.height - 115);
  doc.text(`Ce document a été produit automatiquement à partir des données du projet sur la plateforme Gabon Insight.`, M, doc.page.height - 100, { width: W - 2 * M });
}

function drawProjectSection(doc, { project }) {
  drawSectionTitle(doc, 'PRÉSENTATION DU PROJET');

  if (project?.problematique_centrale && project.problematique_centrale !== 'À définir') {
    drawSubsection(doc, 'Problématique adressée');
    drawParagraph(doc, project.problematique_centrale);
  }

  if (project?.proposition_description) {
    drawSubsection(doc, 'Description de la solution');
    drawParagraph(doc, project.proposition_description);
  }

  if (project?.acteurs_impactes) {
    drawSubsection(doc, 'Acteurs impactés');
    drawParagraph(doc, project.acteurs_impactes);
  }

  // Le formulaire enregistre des valeurs d'attente : elles n'ont rien à faire dans un dossier.
  const fromForm = project?.article_source === 'Formulaire IA';
  const indicators = [
    ['Investissement estimé', project?.proposition_investissement],
    ['Rentabilité projetée', project?.proposition_rentabilite],
    ['Revenus mensuels estimés', project?.proposition_revenus_mensuels],
    ["Score de faisabilité (IA)", !fromForm && project?.proposition_score_faisabilite ? `${project.proposition_score_faisabilite}/100` : null],
    ['Urgence (1-10)', project?.urgence_score],
  ].filter(([_, v]) => v !== null && v !== undefined && v !== '' && !/^À (calculer|estimer|définir)$/.test(v));

  if (indicators.length) drawSubsection(doc, 'Indicateurs clés');
  indicators.forEach(([label, value]) => {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(9).text(`${label} : `, { continued: true });
    doc.fillColor(COLORS.text).font('Helvetica-Bold').text(safeText(String(value)));
  });
  doc.moveDown(0.5);
}

// Dump tous les champs disponibles du projet en mode "profil détaillé"
function drawProjectProfileSection(doc, { project }) {
  doc.moveDown(0.6);
  drawSectionTitle(doc, 'PROFIL DÉTAILLÉ DU PROJET');

  // Mapping label → liste de clés possibles (compat avec différents schémas)
  const FIELDS = [
    ['Idée du projet', ['project_idea', 'idea']],
    ['Vision long terme', ['project_vision', 'long_term_vision']],
    ['Problème résolu', ['problem_solving']],
    ['Public cible / Audience', ['target_audience', 'audience_cible']],
    ['Valeur unique / Différenciation', ['unique_value', 'unique_value_prop']],
    ['Modèle de revenus', ['revenue_model', 'modele_revenus']],
    ['Stratégie de prix', ['pricing_strategy']],
    ['Structure de coûts', ['cost_structure']],
    ['Financement nécessaire', ['funding_needed', 'budget_selectionne']],
    ['Taille du marché', ['market_size']],
    ['Concurrents identifiés', ['competitors']],
    ['Taille de l\'équipe', ['team_size']],
    ['Compétences clés', ['key_skills']],
    ['Calendrier de lancement', ['timeline']],
    ['Localisation', ['location']],
    ['Objectifs à 6 mois', ['short_term_goals', 'objectifs_court_terme']],
    ['Objectifs à 1-3 ans', ['long_term_goals', 'objectifs_long_terme']],
    ['Indicateurs de succès', ['success_metrics']],
    ['Risques identifiés', ['risks']],
  ];

  // Codes du formulaire → texte lisible
  const READABLE = { solo: '1 personne', '2-5': '2 à 5 personnes', '6-10': '6 à 10 personnes', '11+': '11 personnes ou plus',
    '1-3-mois': '1 à 3 mois', '3-6-mois': '3 à 6 mois', '6-12-mois': '6 à 12 mois', '12+-mois': 'Plus de 12 mois' };

  const rows = [];
  for (const [label, keys] of FIELDS) {
    for (const k of keys) {
      const v = project?.[k];
      if (v !== null && v !== undefined && v !== '' && (!Array.isArray(v) || v.length > 0)) {
        const display = Array.isArray(v)
          ? v.map(x => typeof x === 'string' ? x : (x?.titre || x?.label || x?.name || JSON.stringify(x))).join(', ')
          : READABLE[v] || String(v);
        // Déjà imprimé dans la présentation : on ne le répète pas.
        const shown = [project.proposition_description, project.problematique_centrale, project.acteurs_impactes, project.proposition_investissement].filter(Boolean);
        if (!shown.some((x) => display.includes(x))) rows.push([label, display]);
        break;
      }
    }
  }

  if (rows.length === 0) {
    doc.fillColor(COLORS.warn).font('Helvetica-Oblique').fontSize(10)
      .text('Aucun détail projet renseigné. Complétez le wizard de création de projet pour enrichir ce dossier.');
    doc.moveDown(0.5);
    return;
  }

  rows.forEach(([label, value]) => {
    drawSubsection(doc, label);
    drawParagraph(doc, value);
    doc.moveDown(0.2);
  });
}

function drawSimulationSection(doc, { simulation, submission }) {
  doc.moveDown(1);
  drawSectionTitle(doc, 'SIMULATION DE CRÉDIT');

  const W = doc.page.width;
  const M = doc.page.margins.left;

  // Si pas de simulation, afficher un encart d'erreur visible
  if (!simulation || (!simulation.mensualite && !simulation.montant_demande)) {
    doc.roundedRect(M, doc.y, W - 2 * M, 80, 8).fillAndStroke('#fef2f2', COLORS.warn);
    const startY = doc.y + 14;
    doc.fillColor(COLORS.warn).font('Helvetica-Bold').fontSize(12)
      .text('Aucune simulation enregistrée', M + 15, startY);
    doc.fillColor(COLORS.text).font('Helvetica').fontSize(9.5)
      .text('Pour enrichir votre dossier, enregistrez une simulation sur la page « Dossier de financement » de votre projet.', M + 15, startY + 18, { width: W - 2 * M - 30 });
    doc.y = doc.y + 90;
    return;
  }

  const recapY = doc.y;
  doc.roundedRect(M, recapY, W - 2 * M, 90, 8).fillAndStroke('#f8fafc', COLORS.border);

  doc.fillColor(COLORS.dark).font('Helvetica-Bold').fontSize(11)
    .text('Mensualité estimée', M + 15, recapY + 12);
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(20)
    .text(fmtXaf(simulation?.mensualite), M + 15, recapY + 30);

  const right = M + 250;
  drawKvSmall(doc, right, recapY + 12, 'Type', simulation?.type === 'entreprise' ? 'Entreprise' : 'Particulier');
  drawKvSmall(doc, right, recapY + 32, 'Durée', simulation?.duree_mois ? `${simulation.duree_mois} mois` : '—');
  drawKvSmall(doc, right, recapY + 52, 'Taux annuel', simulation?.taux_annuel ? `${simulation.taux_annuel} %` : '—');

  doc.y = recapY + 110;

  drawSubsection(doc, 'Détail de la simulation');
  const items = [
    ['Coût du projet', fmtXaf(simulation?.montant_demande || submission?.montant_demande)],
    ['Apport personnel', `${fmtXaf(simulation?.apport_personnel)} (${Math.round(simulation?.apport_pct ?? 0)} %)`],
    ['Crédit demandé (coût moins apport)', fmtXaf((simulation?.montant_demande || 0) - (simulation?.apport_personnel || 0))],
    ['Durée du prêt', simulation?.duree_mois ? `${simulation.duree_mois} mois (${(simulation.duree_mois / 12).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ans)` : '—'],
    ['Taux annuel (hypothèse du porteur)', simulation?.taux_annuel ? `${simulation.taux_annuel} %` : '—'],
    ['Mensualité', fmtXaf(simulation?.mensualite)],
    ['Coût total du crédit', fmtXaf(simulation?.cout_credit)],
    ['Total à rembourser', fmtXaf(simulation?.total_a_rembourser)],
  ];
  items.forEach(([k, v]) => {
    const y = doc.y;
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(9.5).text(k, M, y);
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(9.5).text(v, M + 250, y);
    doc.moveDown(0.4);
  });

  doc.moveDown(0.4);
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
    .text('Simulation indicative. Le taux, la durée et les garanties sont fixés par le financeur.', M, doc.y);

  if (simulation?.capacite_remboursement_ok !== null && simulation?.capacite_remboursement_ok !== undefined) {
    doc.moveDown(0.5);
    const ok = simulation.capacite_remboursement_ok;
    doc.fillColor(ok ? COLORS.accent : COLORS.warn)
      .font('Helvetica-Bold').fontSize(10)
      .text(ok ? 'Mensualité inférieure à 33 % du revenu déclaré'
               : 'Mensualité supérieure à 33 % du revenu déclaré');
  }
}

function drawActionPlanSection(doc, { project }) {
  drawSectionTitle(doc, "PLAN D'ACTION & ANALYSE");

  if (project?.proposition_actions_immediates?.length) {
    drawSubsection(doc, 'Actions immédiates prévues');
    const actions = Array.isArray(project.proposition_actions_immediates)
      ? project.proposition_actions_immediates
      : (typeof project.proposition_actions_immediates === 'string'
          ? [project.proposition_actions_immediates]
          : []);
    actions.forEach((a, i) => {
      doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(10)
        .text(`${i + 1}.`, { continued: true, indent: 0 });
      doc.fillColor(COLORS.text).font('Helvetica').fontSize(10)
        .text(' ' + safeText(typeof a === 'string' ? a : (a.titre || a.action || '')));
      doc.moveDown(0.2);
    });
  }

  if (project?.proposition_avantages_concurrentiels) {
    drawSubsection(doc, 'Avantages concurrentiels');
    const advs = Array.isArray(project.proposition_avantages_concurrentiels)
      ? project.proposition_avantages_concurrentiels
      : [];
    advs.forEach(a => {
      doc.fillColor(COLORS.accent).font('Helvetica-Bold').fontSize(10).text('•', { continued: true, indent: 0 });
      doc.fillColor(COLORS.text).font('Helvetica').fontSize(10).text(' ' + safeText(typeof a === 'string' ? a : (a.titre || '')));
      doc.moveDown(0.2);
    });
  }
}

// =====================================================================
// HELPERS RENDU
// =====================================================================

function drawSectionTitle(doc, title) {
  const M = doc.page.margins.left;
  doc.moveDown(1);
  if (doc.y > doc.page.height - 160) doc.addPage(); // pas de titre seul en bas de page
  const y = doc.y;
  doc.fillColor(COLORS.primary).rect(M, y, 4, 16).fill();
  doc.fillColor(COLORS.dark).font('Helvetica-Bold').fontSize(14).text(title, M + 12, y + 2);
  doc.x = M;
  doc.moveDown(0.8);
}

function drawSubsection(doc, title) {
  doc.moveDown(0.6);
  doc.fillColor(COLORS.dark).font('Helvetica-Bold').fontSize(11).text(title, doc.page.margins.left);
  doc.moveDown(0.4);
  doc.fillColor(COLORS.text);
}

function drawParagraph(doc, text) {
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(10).text(safeText(text), { align: 'justify' });
}

function drawKv(doc, x, y, label, value) {
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(label.toUpperCase(), x, y);
  doc.fillColor(COLORS.dark).font('Helvetica-Bold').fontSize(13).text(value, x, y + 12, { width: 150 });
}

function drawKvSmall(doc, x, y, label, value) {
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8).text(label, x, y);
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10).text(value, x + 70, y);
}

function drawFooter(doc, { submission, userInfo }) {
  const W = doc.page.width;
  const H = doc.page.height;
  const M = doc.page.margins.left;
  const y = H - 50;
  doc.page.margins.bottom = 0; // sinon pdfkit crée une page pour le pied de page
  doc.fillColor(COLORS.border).rect(M, y - 8, W - 2 * M, 0.5).fill();
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
    .text(`Dossier ID : ${submission?.id || '—'}  •  ${userInfo?.email || 'gaboninsight.com'}  •  ${fmtDate(submission?.created_at)}`, M, y);
}

// =====================================================================
// DOSSIER AU FORMAT D'UN FINANCEUR
// =====================================================================

/**
 * Même dossier, dans l'ordre et avec les paramètres et pièces demandés par UN financeur.
 * @param {object} dossier résultat de fillFormat (services/financing-format)
 * @param {boolean} shareIdentity le porteur accepte de montrer ses éléments personnels
 */
async function generatePartnerDossier({ partnerName, dossier, reference, shareIdentity = false, example = false }) {
  const doc = new PDFDocument({
    size: 'A4', bufferPages: true, margins: { top: 50, bottom: 70, left: 50, right: 50 },
    info: { Title: 'Dossier de financement', Author: 'Gabon Insight', Subject: `Dossier préparé pour ${partnerName}` },
  });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const M = 50;
  const W = doc.page.width - 2 * M;
  // Helvetica ne connaît pas les espaces fines ni les emojis : ils s'imprimeraient en signes illisibles.
  const print = (t) => String(t ?? '').replace(/[\u202f\u00a0\u2009]/g, ' ').replace(/[\u{1F000}-\u{1FFFF}\u2600-\u27BF\uFE0F]/gu, '').trim();
  const room = (h) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };
  const title = (t) => {
    room(80);
    doc.moveDown(0.8);
    const y = doc.y;
    doc.rect(M, y, 4, 17).fill(COLORS.primary);
    doc.fillColor(COLORS.dark).font('Helvetica-Bold').fontSize(14).text(print(t), M + 12, y + 1, { width: W - 12 });
    doc.x = M;
    doc.moveDown(0.6);
  };

  const all = dossier.sections.flatMap((s) => s.fields);
  const name = all.find((f) => f.key === 'titre')?.value || 'Projet';
  doc.rect(0, 0, doc.page.width, 8).fill(COLORS.primary);
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(11).text(example ? 'EXEMPLE FICTIF - DOSSIER DE FINANCEMENT' : 'DOSSIER DE FINANCEMENT', M, 40);
  doc.fillColor(COLORS.dark).fontSize(22).text(print(name), { width: W });
  doc.moveDown(0.3);
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(10)
    .text(print(`Préparé pour ${partnerName}  |  Référence ${reference}  |  ${fmtDate(new Date())}`), { width: W });

  dossier.sections.forEach((s) => {
    // Un paramètre facultatif sans réponse ne s'imprime pas ; un obligatoire manquant se voit.
    const rows = s.fields.filter((f) => f.value || f.required);
    if (!rows.length) return;
    title(s.title);
    rows.forEach((f) => {
      const hidden = f.personal && !shareIdentity;
      const value = print(!f.value ? 'Non renseigné' : hidden ? 'Sur demande auprès de Gabon Insight' : f.value);
      const muted = !f.value || hidden;
      if (value.length > 70 || value.includes('\n')) {
        room(50);
        doc.fillColor(COLORS.muted).font('Helvetica').fontSize(9).text(print(f.label), M, doc.y, { width: W });
        doc.moveDown(0.15);
        doc.fillColor(muted ? COLORS.muted : COLORS.text).font('Helvetica').fontSize(10.5).text(value, { width: W, lineGap: 2 });
      } else {
        doc.fontSize(10.5).font('Helvetica-Bold');
        const h = Math.max(doc.heightOfString(value, { width: W - 190 }), doc.font('Helvetica').heightOfString(print(f.label), { width: 175 }));
        room(h + 6);
        const y = doc.y;
        doc.fillColor(COLORS.muted).font('Helvetica').text(print(f.label), M, y, { width: 175 });
        doc.fillColor(muted ? COLORS.muted : COLORS.text).font(muted ? 'Helvetica' : 'Helvetica-Bold').text(value, M + 190, y, { width: W - 190 });
        doc.x = M;
        doc.y = y + h;
      }
      doc.moveDown(0.5);
    });
  });

  if (dossier.documents.length) {
    title('Pièces du dossier');
    dossier.documents.forEach((d) => {
      const state = !d.files.length ? (d.required ? 'Manquante' : 'Non fournie') : d.personal && !shareIdentity ? 'Sur demande' : 'Jointe';
      const label = print(`${d.label}${d.required ? ' (obligatoire)' : ''}`);
      doc.font('Helvetica').fontSize(10.5);
      const h = doc.heightOfString(label, { width: W - 120 });
      room(h + 8);
      const y = doc.y;
      doc.fillColor(COLORS.text).text(label, M, y, { width: W - 120 });
      doc.fillColor(state === 'Jointe' ? COLORS.primary : COLORS.muted).font('Helvetica-Bold').text(state, M + W - 110, y, { width: 110, align: 'right' });
      doc.x = M;
      doc.y = y + h + 5;
    });
  }
  room(40);
  doc.moveDown(1);
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
    .text('Informations déclarées par le porteur, à vérifier par le financeur. Le financeur fixe seul son accord, son taux, sa durée et ses garanties.', M, doc.y, { width: W });

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // sinon le pied de page crée une page
    const y = doc.page.height - 45;
    doc.rect(M, y - 8, W, 0.5).fill(COLORS.border);
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
      .text('Gabon Insight by Studia Academy  |  gaboninsight.com  |  Document confidentiel', M, y, { width: W - 60, lineBreak: false });
    doc.text(`${i - start + 1} / ${count}`, M + W - 60, y, { width: 60, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

module.exports = { generateFinanceDossier, generatePartnerDossier };
