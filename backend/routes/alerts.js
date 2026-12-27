/**
 * Veilles d'un client : création, modification, articles retenus.
 * La détection et les envois sont dans services/veille-alerts.js.
 */

const express = require('express');
const router = express.Router();
const supabaseService = require('../supabase-config');
const { requireAuth } = require('../middleware/auth');

/**
 * SECURITE: une alerte ne peut être lue, modifiée ou supprimée que par son
 * propriétaire (ou un administrateur). Répond 404 dans les deux cas "inexistante"
 * et "appartient à un autre" pour ne pas révéler les identifiants valides.
 */
async function loadOwnedAlert(req, res, next) {
  try {
    const { data: alert, error } = await supabaseService.supabase
      .from('user_alerts')
      .select('id, user_id')
      .eq('id', req.params.alertId)
      .single();

    if (error || !alert) {
      return res.status(404).json({ success: false, error: 'Alerte introuvable' });
    }

    if (alert.user_id !== req.user.id) {
      const { data: profile } = await supabaseService.supabase
        .from('users')
        .select('is_admin')
        .eq('id', req.user.id)
        .single();
      if (profile?.is_admin !== true) {
        return res.status(404).json({ success: false, error: 'Alerte introuvable' });
      }
    }

    req.alert = alert;
    next();
  } catch (error) {
    console.error('❌ Erreur vérification propriétaire alerte:', error.message);
    return res.status(500).json({ success: false, error: 'Erreur de vérification' });
  }
}
const requireAlertOwner = [requireAuth, loadOwnedAlert];
const { z } = require('zod');
const { SECTORS, ZONES, SCOPES } = require('../services/veille-matching');
const { processAlerts, defaultName } = require('../services/veille-alerts');
const veilleService = require('../services/veille-subscription.service');

// ==================== CE QUE SUIT UNE VEILLE ====================
const alertFields = {
  name: z.string().trim().max(200).optional(),
  keywords: z.array(z.string().trim().min(2).max(60)).max(50).optional().default([]),
  categories: z.array(z.enum(Object.keys(SECTORS))).max(Object.keys(SECTORS).length).optional().default([]),
  other_activity: z.string().trim().max(80).nullable().optional().transform((text) => text || null),
  scope: z.enum(SCOPES).optional().default('large'),
  zone: z.enum(Object.keys(ZONES)).nullable().optional().default(null),
};
const unique = (list) => [...new Map(list.map((value) => [value.toLowerCase(), value])).values()];
const alertSchema = z.object(alertFields)
  .refine((alert) => alert.keywords.length + alert.categories.length > 0 || Boolean(alert.other_activity), { error: 'Choisissez au moins une activité ou un mot-clé' })
  .transform((alert) => {
    const clean = { ...alert, keywords: unique(alert.keywords), categories: unique(alert.categories) };
    return { ...clean, name: clean.name || defaultName(clean) };
  });
const statusSchema = z.object({ is_active: z.boolean() });
const invalid = (res, error) => res.status(400).json({ success: false, error: error.issues[0]?.message || 'Données invalides' });

// POST /api/alerts/process — passage manuel (administration, tâche planifiée)
router.post('/process', async (req, res) => {
  try {
    res.json({ success: true, ...(await processAlerts()) });
  } catch (error) {
    console.error('❌ Veille :', error.message);
    res.status(500).json({ success: false, error: 'Traitement impossible' });
  }
});

// GET /api/alerts/matches/:alertId - Récupérer matches d'une alerte spécifique
router.get('/matches/:alertId', requireAlertOwner, async (req, res) => {
  try {
    const { alertId } = req.params;
    const { limit = 20, offset = 0 } = req.query;

    const { data: matches, error } = await supabaseService.supabase
      .from('alert_matches')
      .select(`
        id,
        alert_id,
        article_id,
        matched_keywords,
        confidence_score,
        created_at,
        articles (
          id, title, summary, source, url, published_at, image_urls,
          category, sentiment_score, importance, is_breaking
        ),
        user_alerts (
          id, name, keywords
        )
      `)
      .eq('alert_id', alertId)
      .is('rejected_at', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('Erreur récupération matches par alerte:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    res.json({
      success: true,
      matches: matches || [],
      total: matches?.length || 0
    });

  } catch (error) {
    console.error('❌ Erreur get matches:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/alerts/create - Créer une veille. Un admin peut la créer pour un client (user_id).
router.post('/create', requireAuth, async (req, res) => {
  try {
    const parsed = alertSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    const forClient = z.uuid().safeParse(req.body.user_id);
    const userId = req.user.isAdmin === true && forClient.success ? forClient.data : req.user.id;

    const limit = await veilleService.enforceAlertLimits(userId, parsed.data);
    if (!limit.allowed) {
      return res.status(403).json({ success: false, error: limit.message, requiresSubscription: Boolean(limit.requiresSubscription) });
    }
    const { data: alert, error } = await supabaseService.supabase
      .from('user_alerts').insert({ user_id: userId, is_active: true, ...parsed.data }).select().single();
    if (error) throw new Error(error.message);
    const { count } = await supabaseService.supabase
      .from('user_alerts').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (userId === req.user.id && count === 1) {
      // Première veille d'un abonné Professionnel : il n'est passé ni par l'essai ni par un paiement.
      const { error: recapError } = await supabaseService.supabase.from('veille_recap_recipients')
        .upsert({ user_id: userId, email: req.user.email.toLowerCase() }, { onConflict: 'user_id,email', ignoreDuplicates: true });
      if (recapError) console.error('❌ E-mail du matin :', recapError.message);
    }
    return res.status(201).json({ success: true, alert });
  } catch (error) {
    console.error('❌ Création de veille :', error.message);
    return res.status(500).json({ success: false, error: 'Enregistrement impossible pour le moment' });
  }
});

// PUT /api/alerts/:alertId - Modifier ce que suit une veille
router.put('/:alertId', requireAlertOwner, async (req, res) => {
  try {
    const parsed = alertSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    const limit = await veilleService.enforceAlertLimits(req.alert.user_id, parsed.data, { isNew: false });
    if (!limit.allowed) {
      return res.status(403).json({ success: false, error: limit.message, requiresSubscription: Boolean(limit.requiresSubscription) });
    }
    // Le client a changé son choix : les critères de l'agent ne valent plus, il les refera.
    return await saveAlert(req, res, { ...parsed.data, agent_terms: [], agent_exclusions: [], agent_reviewed_at: null });
  } catch (error) {
    console.error('❌ Modification de veille :', error.message);
    return res.status(500).json({ success: false, error: 'Enregistrement impossible pour le moment' });
  }
});

// PATCH /api/alerts/:alertId - Mettre en pause ou relancer
router.patch('/:alertId', requireAlertOwner, async (req, res) => {
  try {
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    return await saveAlert(req, res, parsed.data);
  } catch (error) {
    console.error('❌ Modification de veille :', error.message);
    return res.status(500).json({ success: false, error: 'Enregistrement impossible pour le moment' });
  }
});

async function saveAlert(req, res, changes) {
  const { data: alert, error } = await supabaseService.supabase
    .from('user_alerts').update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', req.params.alertId).select().single();
  if (error) throw new Error(error.message);
  return res.json({ success: true, alert });
}

// GET /api/alerts/user - Récupérer toutes les alertes de l'utilisateur connecté
router.get('/user', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id; // Extrait du JWT

    const { data: alerts, error } = await supabaseService.supabase
      .from('user_alerts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ success: false, error: error.message });
    }

    res.json({
      success: true,
      alerts: alerts || []
    });

  } catch (error) {
    console.error('Erreur récupération alertes utilisateur:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/alerts/recent-matches - Récupérer matches récents de l'utilisateur connecté
router.get('/recent-matches', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id; // Extrait du JWT
    const { limit = 50 } = req.query;

    // D'abord récupérer les IDs des alertes de l'utilisateur
    const { data: userAlerts, error: alertsError } = await supabaseService.supabase
      .from('user_alerts')
      .select('id')
      .eq('user_id', userId);

    if (alertsError) {
      console.error('Erreur récupération alertes:', alertsError);
      return res.status(500).json({ success: false, error: alertsError.message });
    }

    if (!userAlerts || userAlerts.length === 0) {
      return res.json({ success: true, matches: [] });
    }

    const alertIds = userAlerts.map(a => a.id);

    // Récupérer les matches pour ces alertes
    const { data: matches, error } = await supabaseService.supabase
      .from('alert_matches')
      .select(`
        id,
        alert_id,
        article_id,
        matched_keywords,
        confidence_score,
        created_at,
        user_alerts!inner (name),
        articles (
          title,
          url,
          image_url,
          image_urls,
          published_at,
          category,
          sentiment_score,
          importance,
          is_breaking
        )
      `)
      .in('alert_id', alertIds)
      .is('rejected_at', null)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Erreur récupération matches:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    // Formater les données
    const formattedMatches = (matches || []).map(match => ({
      match_id: match.id,
      alert_name: match.user_alerts?.name || 'Alerte inconnue',
      article_title: match.articles?.title || 'Titre non disponible',
      article_url: match.articles?.url || '#',
      article_image: match.articles?.image_url || match.articles?.image_urls?.[0] || null,
      matched_keywords: match.matched_keywords || [],
      confidence_score: match.confidence_score || 0,
      created_at: match.created_at,
      article_id: match.article_id,
      ai_category: match.articles?.category,
      ai_sentiment: match.articles?.sentiment_score,
      ai_importance: match.articles?.importance,
      ai_is_breaking: match.articles?.is_breaking,
      published_at: match.articles?.published_at
    }));

    res.json({
      success: true,
      matches: formattedMatches
    });

  } catch (error) {
    console.error('Erreur récupération matches récents:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/alerts/stats - Statistiques alertes de l'utilisateur connecté
router.get('/stats', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id; // Extrait du JWT

    // Compter les alertes
    const { count: totalAlerts } = await supabaseService.supabase
      .from('user_alerts')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId);

    const { count: activeAlerts } = await supabaseService.supabase
      .from('user_alerts')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_active', true);

    // Récupérer les IDs des alertes de l'utilisateur
    const { data: userAlerts } = await supabaseService.supabase
      .from('user_alerts')
      .select('id')
      .eq('user_id', userId);

    const alertIds = (userAlerts || []).map(a => a.id);

    // Compter les matches pour ces alertes
    const { count: totalMatches } = alertIds.length > 0
      ? await supabaseService.supabase
          .from('alert_matches')
          .select('*', { count: 'exact', head: true })
          .in('alert_id', alertIds)
      : { count: 0 };

    // Calculer confiance moyenne
    const { data: matchesData } = alertIds.length > 0
      ? await supabaseService.supabase
          .from('alert_matches')
          .select('confidence_score')
          .in('alert_id', alertIds)
      : { data: [] };

    const avgConfidence = matchesData && matchesData.length > 0
      ? matchesData.reduce((sum, m) => sum + (m.confidence_score || 0), 0) / matchesData.length
      : 0;

    // Compter notifications envoyées (approximation)
    const notificationsSent = totalMatches || 0;

    res.json({
      success: true,
      stats: {
        total_alerts: totalAlerts || 0,
        active_alerts: activeAlerts || 0,
        total_matches: totalMatches || 0,
        notifications_sent: notificationsSent,
        avg_confidence: avgConfidence
      }
    });

  } catch (error) {
    console.error('Erreur récupération stats:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/alerts/:alertId - Supprimer une alerte
router.delete('/:alertId', requireAlertOwner, async (req, res) => {
  try {
    const { alertId } = req.params;

    const { error } = await supabaseService.supabase
      .from('user_alerts')
      .delete()
      .eq('id', alertId);

    if (error) {
      return res.status(500).json({ success: false, error: error.message });
    }

    res.json({
      success: true,
      message: 'Alerte supprimée'
    });

  } catch (error) {
    console.error('Erreur suppression alerte:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
module.exports.alertSchema = alertSchema;
