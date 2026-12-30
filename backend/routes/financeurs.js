/**
 * Portefeuille de financeurs et présentation des dossiers.
 *  - /api/financement/admin/partners…    : portefeuille (admin)
 *  - /api/financement/admin/…/referrals  : à qui un dossier est présenté (admin)
 *  - /api/financement/projects/:id/…     : le porteur voit ce que chaque financeur demande et y envoie son dossier
 *  - /api/financement/financeur/:token   : page privée d'UN dossier pour UN financeur, à son format
 */
const crypto = require('crypto');
const express = require('express');
const { z } = require('zod');
const { supabase } = require('../supabase-config');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { validateBody } = require('../middleware/validation');
const { generatePartnerDossier } = require('../services/financePdfService');
const { SITE, escapeHtml, sendMail, notifyAdmins, notifyApplicant } = require('../services/financing-notify.service');
const { requireReferralsOpen } = require('../services/financing-referrals');
const mailer = require('../services/mailer');
const { formatSchema, fillFormat, mismatch, creditOf, catalogue } = require('../services/financing-format');
const { projectProfile, withActionPlan, loadOwnProject, latestSimulation } = require('./financement');

const router = express.Router();

const LINK_DAYS = 30;
const TITLE = (p) => p?.proposition_titre || p?.article_title || 'Projet';
const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const newLink = () => {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    url: `${SITE}/financeur/${token}`,
    row: { token_hash: hash(token), token_expires_at: new Date(Date.now() + LINK_DAYS * 864e5).toISOString() },
  };
};
const fail = (res, label, error, message = 'Une erreur est survenue. Réessayez.') => {
  console.error(`❌ ${label}:`, error.message || error);
  res.status(500).json({ success: false, error: message });
};

const text = (max) => z.string().trim().max(max).optional().nullable();
const amount = z.coerce.number().nonnegative().max(1e12).optional().nullable();
const partnerFields = {
  name: z.string().trim().min(1, 'Nom requis').max(200),
  type: z.enum(['banque', 'microfinance', 'fonds', 'programme_public', 'investisseur', 'autre']),
  contact_name: text(200),
  email: z.string().trim().email('E-mail invalide').max(200).optional().nullable().or(z.literal('')),
  phone: text(40),
  website: z.string().trim().max(300).regex(/^https?:\/\//, 'Le site doit commencer par https://').optional().nullable().or(z.literal('')),
  min_amount: amount,
  max_amount: amount,
  sectors: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  conditions: text(3000),
  notes: text(5000),
  status: z.enum(['prospect', 'active', 'paused']).optional(),
  show_publicly: z.boolean().optional(),
  dossier_format: formatSchema.optional(),
};
const partnerSchema = z.object(partnerFields);
const partnerUpdateSchema = z.object(partnerFields).partial();
const referralSchema = z.object({
  partner_id: z.string().uuid(),
  send_email: z.boolean().optional(),
  message: text(2000),
});
const referralUpdateSchema = z.object({
  status: z.enum(['sent', 'info_requested', 'interested', 'accepted', 'declined']).optional(),
  notes: text(5000),
});
const OPEN_STATUSES = ['submitted', 'in_review'];
const importSchema = z.object({ partners: z.array(partnerSchema.omit({ status: true, show_publicly: true })).min(1).max(100) });
const exampleSchema = z.object({ name: text(200), dossier_format: formatSchema });
const projectAnswersSchema = z.object({
  answers: z.record(z.string().regex(/^[a-z0-9_]{2,40}$/), z.string().trim().max(5000)),
});
const sendSchema = z.object({
  partner_ids: z.array(z.string().uuid()).min(1, 'Choisissez au moins un financeur').max(30),
  consent: z.literal(true, { message: 'Votre accord est nécessaire pour envoyer le dossier.' }),
  share_identity: z.boolean().optional(),
});
const answerSchema = z.object({
  answer: z.enum(['interested', 'info_requested', 'declined']),
  message: text(2000),
});
const emptyToNull = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' ? null : v]));

// ---------- Portefeuille ----------
router.get('/partners', async (_req, res) => {
  try {
    const { data, error } = await supabase.from('financing_partners').select('name, type, website')
      .eq('status', 'active').eq('show_publicly', true).order('name');
    if (error) throw error;
    res.json({ success: true, partners: data || [] });
  } catch (e) { fail(res, 'partners', e); }
});

router.get('/admin/partners', requireAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabase.from('financing_partners')
      .select('*, financing_referrals(status)').order('name');
    if (error) throw error;
    res.json({
      success: true,
      partners: (data || []).map(({ financing_referrals: r = [], ...p }) => ({
        ...p, dossiers: r.length, accords: r.filter((x) => x.status === 'accepted').length,
      })),
    });
  } catch (e) { fail(res, 'admin/partners', e); }
});

const badRange = (b) => b.min_amount != null && b.max_amount != null && b.min_amount > b.max_amount;

router.post('/admin/partners', requireAdmin, validateBody(partnerSchema), async (req, res) => {
  try {
    if (badRange(req.body)) return res.status(400).json({ success: false, error: 'Le montant minimum dépasse le maximum.' });
    const { data, error } = await supabase.from('financing_partners').insert(emptyToNull(req.body)).select().single();
    if (error) throw error;
    res.json({ success: true, partner: data });
  } catch (e) { fail(res, 'création financeur', e); }
});

router.patch('/admin/partners/:id', requireAdmin, validateBody(partnerUpdateSchema), async (req, res) => {
  try {
    if (badRange(req.body)) return res.status(400).json({ success: false, error: 'Le montant minimum dépasse le maximum.' });
    const { data, error } = await supabase.from('financing_partners')
      .update({ ...emptyToNull(req.body), updated_at: new Date().toISOString() }).eq('id', req.params.id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Financeur introuvable' });
    res.json({ success: true, partner: data });
  } catch (e) { fail(res, 'modification financeur', e); }
});

router.get('/admin/dossier-format/catalogue', requireAdmin, (_req, res) => res.json({ success: true, ...catalogue() }));

// Un exemple fictif au format saisi, pour le relire ou le montrer au financeur.
router.post('/admin/dossier-format/exemple', requireAdmin, validateBody(exampleSchema), async (req, res) => {
  try {
    const { EXAMPLE } = require('../services/financing-example');
    sendPdf(res, await generatePartnerDossier({
      partnerName: req.body.name || 'le financeur', reference: 'EXEMPLE', example: true, shareIdentity: true,
      dossier: fillFormat(req.body.dossier_format, EXAMPLE),
    }), 'exemple-dossier.pdf');
  } catch (e) { fail(res, 'exemple de dossier', e); }
});

// Fichier de fiches : une fiche connue (même nom) est mise à jour, une nouvelle arrive « À contacter ».
router.post('/admin/partners/import', requireAdmin, validateBody(importSchema), async (req, res) => {
  try {
    const bad = req.body.partners.find(badRange);
    if (bad) return res.status(400).json({ success: false, error: `${bad.name} : le montant minimum dépasse le maximum.` });
    const { data: known, error } = await supabase.from('financing_partners').select('id, name');
    if (error) throw error;
    const ids = new Map((known || []).map((p) => [p.name.trim().toLowerCase(), p.id]));
    const result = { created: 0, updated: 0 };
    for (const p of req.body.partners) {
      const row = emptyToNull(p);
      const key = p.name.toLowerCase();
      const id = ids.get(key);
      const q = id
        ? supabase.from('financing_partners').update({ ...row, updated_at: new Date().toISOString() }).eq('id', id)
        : supabase.from('financing_partners').insert({ ...row, status: 'prospect' });
      const { data, error: err } = await q.select('id').single();
      if (err) throw err;
      ids.set(key, data.id);
      result[id ? 'updated' : 'created'] += 1;
    }
    res.json({ success: true, ...result });
  } catch (e) { fail(res, 'import financeurs', e, 'L\'import s\'est arrêté avant la fin. Relancez-le : les fiches déjà reçues seront seulement mises à jour.'); }
});

router.delete('/admin/partners/:id', requireAdmin, async (req, res) => {
  try {
    const { error } = await supabase.from('financing_partners').delete().eq('id', req.params.id);
    if (error?.code === '23503') {
      return res.status(409).json({ success: false, error: 'Ce financeur a déjà reçu des dossiers : mettez-le en pause pour garder l\'historique.' });
    }
    if (error) throw error;
    res.json({ success: true });
  } catch (e) { fail(res, 'suppression financeur', e); }
});

// ---------- Présentation d'un dossier ----------
const loadSubmission = async (id) => {
  const { data, error } = await supabase.from('financing_submissions')
    .select('*, saved_projects(*), financing_simulations(*)').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
};

/** Tout ce qui sert à remplir un dossier : projet, chiffres, réponses du porteur, pièces. */
const loadMaterial = async (project, simulation, userId) => {
  const [answers, docs, profile] = await Promise.all([
    supabase.from('financing_answers').select('answers').eq('project_id', project.id).eq('user_id', userId).maybeSingle(),
    supabase.from('due_diligence_documents').select('doc_type, file_name, file_url, verification_status')
      .eq('user_id', userId).eq('project_id', project.id).order('created_at', { ascending: false }),
    withActionPlan(projectProfile(project)),
  ]);
  if (answers.error || docs.error) throw answers.error || docs.error;
  return { project: profile, simulation, answers: answers.data?.answers || {}, docs: docs.data || [] };
};
const sendPdf = (res, pdf, name) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  res.send(pdf);
};
const referenceOf = (sub) => sub.reference || sub.id.slice(0, 8).toUpperCase();
const brief = (items) => items.map(({ key, label, help, personal, long }) => ({ key, label, help, personal, long }));

router.get('/admin/submissions/:id/referrals', requireAdmin, async (req, res) => {
  try {
    const sub = await loadSubmission(req.params.id);
    if (!sub) return res.status(404).json({ success: false, error: 'Dossier introuvable' });
    const [refs, partners] = await Promise.all([
      supabase.from('financing_referrals').select('*, financing_partners(name, type, email)').eq('submission_id', sub.id).order('created_at'),
      supabase.from('financing_partners').select('id, name, type, email, min_amount, max_amount, sectors, dossier_format').eq('status', 'active').order('name'),
    ]);
    if (refs.error || partners.error) throw refs.error || partners.error;

    const project = sub.saved_projects;
    const material = project && await loadMaterial(project, sub.financing_simulations, sub.user_id);
    const suggestions = (partners.data || []).map(({ dossier_format, ...p }) => {
      const raison = mismatch({ ...p, dossier_format }, { project, simulation: sub.financing_simulations, submission: sub });
      const d = material && fillFormat(dossier_format, material);
      return { ...p, compatible: !raison, raison, manque: d ? [...d.missing_fields, ...d.missing_documents].map((i) => i.label) : [] };
    }).sort((a, b) => b.compatible - a.compatible);

    res.json({
      success: true,
      consent: !!sub.consent_at,
      mail_ready: mailer.isConfigured(),
      referrals: (refs.data || []).map(({ token_hash, ...r }) => ({
        ...r, link_active: !!token_hash && new Date(r.token_expires_at) > new Date(),
      })),
      partners: suggestions,
    });
  } catch (e) { fail(res, 'referrals', e); }
});

const mailPartner = ({ partner, project, submission, url, message }) => {
  const intro = message || 'Nous vous présentons un dossier de financement préparé avec Gabon Insight, selon les éléments que vous demandez.';
  const montant = `${new Intl.NumberFormat('fr-FR').format(creditOf(submission.financing_simulations, submission) || 0)} FCFA`;
  return sendMail({
    to: partner.email,
    subject: `Dossier de financement — ${TITLE(project)}`,
    text: `${partner.contact_name ? `Bonjour ${partner.contact_name},` : 'Bonjour,'}\n\n${intro}\n\nProjet : ${TITLE(project)}\nSecteur : ${project?.secteur_selectionne || 'non précisé'}\nFinancement demandé : ${montant}\n\nConsulter le dossier et répondre (lien personnel, valable ${LINK_DAYS} jours) :\n${url}\n\nL'équipe Gabon Insight`,
    html: `<div style="font-family:sans-serif;max-width:600px;color:#1e293b"><p>${partner.contact_name ? `Bonjour ${escapeHtml(partner.contact_name)},` : 'Bonjour,'}</p><p>${escapeHtml(intro).replace(/\n/g, '<br>')}</p><p><b>${escapeHtml(TITLE(project))}</b><br>Secteur : ${escapeHtml(project?.secteur_selectionne || 'non précisé')}<br>Financement demandé : ${montant}</p><p><a href="${url}" style="background:#697357;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Consulter le dossier</a></p><p style="font-size:12px;color:#64748b">Lien personnel et confidentiel, valable ${LINK_DAYS} jours.</p><p>L'équipe Gabon Insight</p></div>`,
  });
};

/** Crée le lien privé d'un financeur, au format qu'il demande aujourd'hui, et l'envoie si demandé. */
const present = async ({ submission, partner, userId, shareIdentity = false, sendEmail, message }) => {
  const link = newLink();
  const { data: referral, error } = await supabase.from('financing_referrals')
    .insert({
      submission_id: submission.id, partner_id: partner.id, status: 'sent', sent_at: new Date().toISOString(), created_by: userId,
      dossier_format: partner.dossier_format || {}, share_identity: shareIdentity, ...link.row,
    }).select().single();
  if (error?.code === '23505') return { duplicate: true };
  if (error) throw error;
  const emailed = !!sendEmail && await mailPartner({ partner, project: submission.saved_projects, submission, url: link.url, message });
  return { referral, url: link.url, emailed };
};

/** Première présentation : le dossier passe « en examen » et le porteur l'apprend. */
const markInReview = async (submission, names) => {
  if (submission.status !== 'submitted') return;
  const { error } = await supabase.from('financing_submissions')
    .update({ status: 'in_review', updated_at: new Date().toISOString() }).eq('id', submission.id).eq('status', 'submitted');
  if (error) console.error('⚠️ passage en examen:', error.message);
  await notifyApplicant({
    submission, title: names.length > 1 ? 'Votre dossier est présenté à des financeurs' : 'Votre dossier est présenté à un financeur',
    message: `Gabon Insight a présenté votre dossier à ${names.join(', ')}. Nous vous préviendrons de chaque réponse.`,
  });
};

router.post('/admin/submissions/:id/referrals', requireAdmin, requireReferralsOpen, validateBody(referralSchema), async (req, res) => {
  try {
    const { partner_id, send_email = false, message } = req.body;
    const [submission, partnerRes] = await Promise.all([
      loadSubmission(req.params.id),
      supabase.from('financing_partners').select('*').eq('id', partner_id).maybeSingle(),
    ]);
    if (partnerRes.error) throw partnerRes.error;
    const partner = partnerRes.data;
    if (!submission || !partner) return res.status(404).json({ success: false, error: 'Dossier ou financeur introuvable' });
    if (!submission.consent_at) {
      return res.status(409).json({ success: false, error: 'Le porteur n\'a pas donné (ou a retiré) son accord : ce dossier ne peut pas être présenté.' });
    }
    if (partner.status !== 'active') return res.status(409).json({ success: false, error: 'Ce financeur n\'est pas actif.' });

    const { referral, url, emailed, duplicate } = await present({ submission, partner, userId: req.user.id, sendEmail: send_email, message });
    if (duplicate) return res.status(409).json({ success: false, error: 'Ce dossier a déjà été présenté à ce financeur.' });
    await markInReview(submission, [partner.name]);
    const { token_hash, ...safe } = referral;
    res.json({ success: true, referral: safe, url, emailed });
  } catch (e) { fail(res, 'présentation dossier', e); }
});

// Le lien n'est jamais relisible (seule son empreinte est gardée) : on en crée un nouveau.
router.post('/admin/referrals/:id/link', requireAdmin, requireReferralsOpen, async (req, res) => {
  try {
    const { data: ref, error: refErr } = await supabase.from('financing_referrals')
      .select('id, financing_submissions(consent_at)').eq('id', req.params.id).maybeSingle();
    if (refErr) throw refErr;
    if (!ref?.financing_submissions?.consent_at) return res.status(409).json({ success: false, error: 'Accord du porteur absent ou retiré.' });
    const link = newLink();
    const { error } = await supabase.from('financing_referrals').update(link.row).eq('id', ref.id);
    if (error) throw error;
    res.json({ success: true, url: link.url });
  } catch (e) { fail(res, 'nouveau lien', e); }
});

router.patch('/admin/referrals/:id', requireAdmin, validateBody(referralUpdateSchema), async (req, res) => {
  try {
    const { status } = req.body;
    const now = new Date().toISOString();
    const update = { ...req.body, updated_at: now };
    if (['accepted', 'declined'].includes(status)) update.decision_at = now;
    const { data, error } = await supabase.from('financing_referrals').update(update)
      .eq('id', req.params.id).neq('status', 'withdrawn').select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Présentation introuvable ou retirée' });
    const { token_hash, ...safe } = data;
    res.json({ success: true, referral: safe });
  } catch (e) { fail(res, 'suivi financeur', e); }
});

// ---------- Côté porteur : ce que chacun demande, puis l'envoi ----------
async function ownProject(req, res, next) {
  try {
    const project = z.string().uuid().safeParse(req.params.projectId).success && await loadOwnProject(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ success: false, error: 'Projet introuvable' });
    req.project = project;
    next();
  } catch (e) { fail(res, 'projet du porteur', e); }
}

router.get('/projects/:projectId/partners', requireAuth, requireReferralsOpen, ownProject, async (req, res) => {
  try {
    const simulation = await latestSimulation(req.project.id, req.user.id);
    const [material, partners] = await Promise.all([
      loadMaterial(req.project, simulation, req.user.id),
      supabase.from('financing_partners').select('*').eq('status', 'active').order('name'),
    ]);
    if (partners.error) throw partners.error;
    res.json({
      success: true,
      answers: material.answers,
      // Ni contact, ni conditions, ni notes internes : le porteur voit seulement ce qu'on lui demande.
      partners: (partners.data || []).map((p) => {
        const reason = mismatch(p, { project: req.project, simulation });
        const d = fillFormat(p.dossier_format, material);
        return {
          id: p.id, name: p.name, type: p.type, compatible: !reason, reason,
          missing_fields: brief(d.missing_fields), missing_documents: brief(d.missing_documents),
          has_personal: d.has_personal, ready: !!simulation && !d.missing_fields.length && !d.missing_documents.length,
        };
      }).sort((a, b) => b.compatible - a.compatible),
    });
  } catch (e) { fail(res, 'financeurs du projet', e); }
});

router.put('/projects/:projectId/answers', requireAuth, requireReferralsOpen, validateBody(projectAnswersSchema), ownProject, async (req, res) => {
  try {
    const { data: old, error: readErr } = await supabase.from('financing_answers').select('answers')
      .eq('project_id', req.project.id).eq('user_id', req.user.id).maybeSingle();
    if (readErr) throw readErr;
    const answers = Object.fromEntries(Object.entries({ ...old?.answers, ...req.body.answers }).filter(([, v]) => v));
    if (Object.keys(answers).length > 200) return res.status(400).json({ success: false, error: 'Trop de réponses enregistrées.' });
    const { error } = await supabase.from('financing_answers')
      .upsert({ project_id: req.project.id, user_id: req.user.id, answers, updated_at: new Date().toISOString() }, { onConflict: 'project_id' });
    if (error) throw error;
    res.json({ success: true, answers });
  } catch (e) { fail(res, 'réponses du porteur', e, 'Vos réponses n\'ont pas été enregistrées. Réessayez.'); }
});

// Le porteur relit exactement ce que ce financeur recevra.
router.get('/projects/:projectId/partners/:partnerId/apercu.pdf', requireAuth, requireReferralsOpen, ownProject, async (req, res) => {
  try {
    const { data: partner, error } = await supabase.from('financing_partners').select('*').eq('id', req.params.partnerId).eq('status', 'active').maybeSingle();
    if (error) throw error;
    if (!partner) return res.status(404).json({ success: false, error: 'Financeur introuvable' });
    const material = await loadMaterial(req.project, await latestSimulation(req.project.id, req.user.id), req.user.id);
    res.setHeader('Cache-Control', 'private, no-store');
    sendPdf(res, await generatePartnerDossier({
      partnerName: partner.name, reference: 'APERÇU', shareIdentity: req.query.identite === '1', dossier: fillFormat(partner.dossier_format, material),
    }), 'apercu-dossier.pdf');
  } catch (e) { fail(res, 'aperçu financeur', e); }
});

router.post('/my-submissions/:id/send', requireAuth, requireReferralsOpen, validateBody(sendSchema), async (req, res) => {
  try {
    const submission = z.string().uuid().safeParse(req.params.id).success && await loadSubmission(req.params.id);
    if (!submission || submission.user_id !== req.user.id || !submission.saved_projects) return res.status(404).json({ success: false, error: 'Dossier introuvable' });
    if (!submission.consent_at || !OPEN_STATUSES.includes(submission.status)) {
      return res.status(409).json({ success: false, error: 'Confiez d\'abord ce dossier à Gabon Insight.' });
    }
    const { data: partners, error } = await supabase.from('financing_partners').select('*').in('id', req.body.partner_ids).eq('status', 'active');
    if (error) throw error;
    const material = await loadMaterial(submission.saved_projects, submission.financing_simulations, req.user.id);

    const sent = []; const skipped = []; const byHand = [];
    for (const partner of partners || []) {
      const skip = (reason) => skipped.push({ name: partner.name, reason });
      const why = mismatch(partner, { project: submission.saved_projects, simulation: submission.financing_simulations, submission });
      const d = fillFormat(partner.dossier_format, material);
      if (why) { skip(why); continue; }
      if (d.missing_fields.length || d.missing_documents.length) { skip('Il manque des éléments demandés'); continue; }
      // Sans e-mail, rien ne partirait : l'équipe présente le dossier elle-même.
      if (!partner.email || !mailer.isConfigured()) { byHand.push(partner.name); continue; }
      const r = await present({ submission, partner, userId: req.user.id, shareIdentity: !!req.body.share_identity, sendEmail: true });
      if (r.duplicate) skip('Déjà envoyé');
      else if (r.emailed) sent.push(partner.name);
      else {
        // Le financeur n'a rien reçu : on efface la présentation pour que le porteur puisse réessayer.
        const { error: undo } = await supabase.from('financing_referrals').delete().eq('id', r.referral.id);
        if (undo) throw undo;
        skip('L\'e-mail n\'est pas parti, réessayez plus tard');
      }
    }
    if (sent.length) await markInReview(submission, sent);
    if (sent.length || byHand.length) {
      await notifyAdmins({
        title: byHand.length ? 'Dossier à présenter à la main' : 'Dossier envoyé à des financeurs',
        message: [TITLE(submission.saved_projects), sent.length && `envoyé à ${sent.join(', ')}`, byHand.length && `à présenter vous-même à ${byHand.join(', ')}`].filter(Boolean).join(' — '),
        referenceId: submission.id,
      });
    }
    res.json({ success: true, sent, by_hand: byHand, skipped });
  } catch (e) { fail(res, 'envoi aux financeurs', e, 'L\'envoi s\'est arrêté. Vérifiez la liste « Présenté à » avant de recommencer.'); }
});

// ---------- Page privée du financeur ----------
/** Le dossier au format figé à l'envoi : le modifier ensuite dans l'admin ne change pas ce lien. */
const referralDossier = async (referral, submission) => fillFormat(
  referral.dossier_format, await loadMaterial(submission.saved_projects, submission.financing_simulations, submission.user_id),
);
async function byToken(req, res, next) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  try {
    if (!/^[\w-]{43}$/.test(req.params.token)) return res.status(404).json({ success: false, error: 'Lien invalide ou expiré.' });
    const { data: ref, error } = await supabase.from('financing_referrals')
      .select('*, financing_partners(name)').eq('token_hash', hash(req.params.token))
      .gt('token_expires_at', new Date().toISOString()).neq('status', 'withdrawn').maybeSingle();
    if (error) throw error;
    const sub = ref && await loadSubmission(ref.submission_id);
    if (!sub?.consent_at || !sub.saved_projects) return res.status(404).json({ success: false, error: 'Lien invalide ou expiré.' });
    req.referral = ref;
    req.submission = sub;
    next();
  } catch (e) { fail(res, 'lien financeur', e); }
}

router.get('/financeur/:token', requireReferralsOpen, byToken, async (req, res) => {
  try {
    const { referral, submission } = req;
    const project = submission.saved_projects || {};
    const sim = submission.financing_simulations;
    if (!referral.viewed_at) {
      await supabase.from('financing_referrals').update({ viewed_at: new Date().toISOString() }).eq('id', referral.id);
    }
    const shown = (i) => !i.personal || referral.share_identity;
    const d = await referralDossier(referral, submission);
    const pieces = await Promise.all(d.documents.map(async (doc) => {
      const files = !shown(doc) ? [] : (await Promise.all(doc.files.map(async (f) => {
        const { data } = await supabase.storage.from('due-diligence').createSignedUrl(String(f.file_url).replace(/^due-diligence\//, ''), 900);
        return data?.signedUrl ? { file_name: f.file_name, url: data.signedUrl } : null;
      }))).filter(Boolean);
      return { label: doc.label, required: doc.required, files, on_request: !!doc.files.length && !shown(doc) };
    }));

    res.json({
      success: true,
      dossier: {
        financeur: referral.financing_partners?.name,
        reference: referenceOf(submission),
        titre: TITLE(project),
        financement: creditOf(sim, submission),
        rubriques: d.sections.map((x) => ({
          titre: x.title,
          champs: x.fields.filter((i) => i.value || i.required).map((i) => ({
            label: i.label, value: shown(i) ? i.value : null, on_request: !!i.value && !shown(i),
          })),
        })).filter((x) => x.champs.length),
        pieces,
        status: referral.status,
        reponse_message: referral.partner_message,
        expire_le: referral.token_expires_at,
      },
    });
  } catch (e) { fail(res, 'dossier financeur', e); }
});

router.get('/financeur/:token/dossier.pdf', requireReferralsOpen, byToken, async (req, res) => {
  try {
    const { referral, submission } = req;
    sendPdf(res, await generatePartnerDossier({
      partnerName: referral.financing_partners?.name || 'le financeur', reference: referenceOf(submission),
      shareIdentity: !!referral.share_identity, dossier: await referralDossier(referral, submission),
    }), `dossier-financement-${submission.id.slice(0, 8)}.pdf`);
  } catch (e) { fail(res, 'PDF financeur', e); }
});

router.post('/financeur/:token/reponse', requireReferralsOpen, byToken, validateBody(answerSchema), async (req, res) => {
  try {
    const { referral, submission } = req;
    if (referral.status === 'accepted') return res.status(409).json({ success: false, error: 'Un accord est déjà enregistré pour ce dossier.' });
    const { answer, message } = req.body;
    const now = new Date().toISOString();
    const { error } = await supabase.from('financing_referrals').update({
      status: answer, partner_message: message || null, answered_at: now, updated_at: now,
      decision_at: answer === 'declined' ? now : null,
    }).eq('id', referral.id);
    if (error) throw error;
    const label = { interested: 'est intéressé', info_requested: 'demande des compléments', declined: 'décline' }[answer];
    await notifyAdmins({
      title: `${referral.financing_partners?.name} ${label}`.slice(0, 255),
      message: `${TITLE(submission.saved_projects)}${message ? ` — « ${message} »` : ''}`, referenceId: submission.id,
    });
    res.json({ success: true });
  } catch (e) { fail(res, 'réponse financeur', e, 'Votre réponse n\'a pas été enregistrée. Réessayez.'); }
});

module.exports = router;
