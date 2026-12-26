/**
 * Portefeuille de financeurs et présentation des dossiers.
 *  - /api/financement/admin/partners…    : portefeuille (admin)
 *  - /api/financement/admin/…/referrals  : à qui un dossier est présenté (admin)
 *  - /api/financement/financeur/:token   : page privée d'UN dossier pour UN financeur
 */
const crypto = require('crypto');
const express = require('express');
const { z } = require('zod');
const { supabase } = require('../supabase-config');
const { requireAdmin } = require('../middleware/auth');
const { validateBody } = require('../middleware/validation');
const { generateFinanceDossier } = require('../services/financePdfService');
const { SITE, escapeHtml, sendMail, notifyAdmins, notifyApplicant } = require('../services/financing-notify.service');
const { requireReferralsOpen } = require('../services/financing-referrals');
const { projectProfile, scoreProject, withActionPlan } = require('./financement');

const router = express.Router();

const LINK_DAYS = 30;
// Pièce d'identité et RIB ne passent jamais par le lien : remis sur demande.
const SHARED_DOCS = {
  business_plan: 'Business plan', plan_action: 'Plan d\'action', illustration: 'Infographie',
  devis: 'Devis', rccm: 'RCCM',
};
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

router.get('/admin/submissions/:id/referrals', requireAdmin, async (req, res) => {
  try {
    const sub = await loadSubmission(req.params.id);
    if (!sub) return res.status(404).json({ success: false, error: 'Dossier introuvable' });
    const [refs, partners] = await Promise.all([
      supabase.from('financing_referrals').select('*, financing_partners(name, type, email)').eq('submission_id', sub.id).order('created_at'),
      supabase.from('financing_partners').select('id, name, type, email, min_amount, max_amount, sectors').eq('status', 'active').order('name'),
    ]);
    if (refs.error || partners.error) throw refs.error || partners.error;

    const montant = Number(sub.montant_demande) || null;
    const secteur = (sub.saved_projects?.secteur_selectionne || '').toLowerCase();
    const suggestions = (partners.data || []).map((p) => {
      const okAmount = !montant || ((p.min_amount == null || montant >= p.min_amount) && (p.max_amount == null || montant <= p.max_amount));
      const okSector = !p.sectors?.length || (!!secteur && p.sectors.some((s) => secteur.includes(s.toLowerCase()) || s.toLowerCase().includes(secteur)));
      return { ...p, compatible: okAmount && okSector, raison: !okAmount ? 'Montant hors de sa fourchette' : !okSector ? 'Secteur non couvert' : null };
    }).sort((a, b) => b.compatible - a.compatible);

    res.json({
      success: true,
      consent: !!sub.consent_at,
      mail_ready: !!process.env.SENDGRID_API_KEY,
      referrals: (refs.data || []).map(({ token_hash, ...r }) => ({
        ...r, link_active: !!token_hash && new Date(r.token_expires_at) > new Date(),
      })),
      partners: suggestions,
    });
  } catch (e) { fail(res, 'referrals', e); }
});

const mailPartner = ({ partner, project, submission, url, message }) => {
  const intro = message || 'Nous vous présentons un dossier de financement préparé avec Gabon Insight.';
  const montant = `${new Intl.NumberFormat('fr-FR').format(submission.montant_demande || 0)} FCFA`;
  return sendMail({
    to: partner.email,
    subject: `Dossier de financement — ${TITLE(project)}`,
    text: `${partner.contact_name ? `Bonjour ${partner.contact_name},` : 'Bonjour,'}\n\n${intro}\n\nProjet : ${TITLE(project)}\nSecteur : ${project?.secteur_selectionne || 'non précisé'}\nMontant recherché : ${montant}\n\nConsulter le dossier et répondre (lien personnel, valable ${LINK_DAYS} jours) :\n${url}\n\nL'équipe Gabon Insight`,
    html: `<div style="font-family:sans-serif;max-width:600px;color:#1e293b"><p>${partner.contact_name ? `Bonjour ${escapeHtml(partner.contact_name)},` : 'Bonjour,'}</p><p>${escapeHtml(intro).replace(/\n/g, '<br>')}</p><p><b>${escapeHtml(TITLE(project))}</b><br>Secteur : ${escapeHtml(project?.secteur_selectionne || 'non précisé')}<br>Montant recherché : ${montant}</p><p><a href="${url}" style="background:#697357;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Consulter le dossier</a></p><p style="font-size:12px;color:#64748b">Lien personnel et confidentiel, valable ${LINK_DAYS} jours.</p><p>L'équipe Gabon Insight</p></div>`,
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

    const link = newLink();
    const { data: referral, error } = await supabase.from('financing_referrals')
      .insert({ submission_id: submission.id, partner_id, status: 'sent', sent_at: new Date().toISOString(), created_by: req.user.id, ...link.row })
      .select().single();
    if (error?.code === '23505') return res.status(409).json({ success: false, error: 'Ce dossier a déjà été présenté à ce financeur.' });
    if (error) throw error;

    const emailed = send_email && await mailPartner({ partner, project: submission.saved_projects, submission, url: link.url, message });

    // Première présentation : le dossier passe « en examen » et le porteur l'apprend.
    if (submission.status === 'submitted') {
      const { error: upErr } = await supabase.from('financing_submissions')
        .update({ status: 'in_review', updated_at: new Date().toISOString() }).eq('id', submission.id).eq('status', 'submitted');
      if (upErr) console.error('⚠️ passage en examen:', upErr.message);
      await notifyApplicant({
        submission, title: 'Votre dossier est présenté à un financeur',
        message: `Gabon Insight a présenté votre dossier à ${partner.name}. Nous vous préviendrons de sa réponse.`,
      });
    }
    const { token_hash, ...safe } = referral;
    res.json({ success: true, referral: safe, url: link.url, emailed });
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

// ---------- Page privée du financeur ----------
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
    if (!sub?.consent_at) return res.status(404).json({ success: false, error: 'Lien invalide ou expiré.' });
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
    const { data: docs, error } = await supabase.from('due_diligence_documents')
      .select('doc_type, file_name, file_url').eq('user_id', submission.user_id).eq('project_id', submission.project_id)
      .in('doc_type', Object.keys(SHARED_DOCS)).neq('verification_status', 'rejected').order('created_at', { ascending: false });
    if (error) throw error;
    const pieces = (await Promise.all((docs || []).map(async (d) => {
      const { data } = await supabase.storage.from('due-diligence').createSignedUrl(String(d.file_url).replace(/^due-diligence\//, ''), 900);
      return data?.signedUrl ? { label: SHARED_DOCS[d.doc_type], file_name: d.file_name, url: data.signedUrl } : null;
    }))).filter(Boolean);

    res.json({
      success: true,
      dossier: {
        financeur: referral.financing_partners?.name,
        reference: submission.reference || submission.id.slice(0, 8).toUpperCase(),
        titre: TITLE(project),
        secteur: project.secteur_selectionne,
        lieu: project.location,
        probleme: project.problematique_centrale,
        description: project.proposition_description,
        montant: submission.montant_demande,
        score: submission.score,
        simulation: sim && {
          apport_personnel: sim.apport_personnel, apport_pct: sim.apport_pct, duree_mois: sim.duree_mois,
          taux_annuel: sim.taux_annuel, mensualite: sim.mensualite,
        },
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
    const { submission } = req;
    if (!submission.saved_projects) return res.status(404).json({ success: false, error: 'Projet supprimé' });
    const score = await scoreProject(submission.saved_projects, submission.financing_simulations, submission.user_id);
    const pdf = await generateFinanceDossier({
      submission, project: await withActionPlan(projectProfile(submission.saved_projects)), simulation: submission.financing_simulations,
      score: { ...score, score: submission.score ?? score.score }, userInfo: null,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="dossier-financement-${submission.id.slice(0, 8)}.pdf"`);
    res.send(pdf);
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
