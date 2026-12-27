/**
 * SERVICE VEILLE & ALERTES - Gestion des abonnements
 *
 * Gere les abonnements Veille (Essentiel, Pro, Entreprise),
 * les essais de 24 h et les limites de chaque offre.
 */

const supabaseService = require('../supabase-config');

const { includedSubscription } = require('./veille-included');

const supabase = supabaseService.supabase;

/**
 * Veille en cours d'un client : offre payée, sinon celle comprise dans son
 * abonnement Professionnel (statut `included`), sinon essai.
 * @param {string} userId
 * @returns {Promise<object|null>} abonnement et son offre, ou null
 */
async function checkSubscriptionStatus(userId) {
  const own = await ownSubscription(userId);
  if (own?.status === 'active') return own;
  return (await includedSubscription({ supabase, userId })) || own;
}

/** Offre payée ou essai enregistrés pour ce client ; clôt ceux qui sont terminés. */
async function ownSubscription(userId) {
  const { data, error } = await supabase
    .from('veille_subscriptions')
    .select('*, veille_plans(*)')
    .eq('user_id', userId)
    .in('status', ['active', 'trial'])
    .order('created_at', { ascending: false })
    .limit(1)
    .single();

  if (error || !data) return null;

  // Verifier si l'abonnement n'est pas expire
  const now = new Date();
  const periodEnd = new Date(data.current_period_end);

  if (data.status === 'trial' && data.trial_end) {
    const trialEnd = new Date(data.trial_end);
    if (now > trialEnd) {
      // Trial expire, mettre a jour le statut
      await supabase
        .from('veille_subscriptions')
        .update({ status: 'expired', updated_at: now.toISOString() })
        .eq('id', data.id);
      return null;
    }
  }

  if (now > periodEnd) {
    await supabase
      .from('veille_subscriptions')
      .update({ status: 'expired', updated_at: now.toISOString() })
      .eq('id', data.id);
    return null;
  }

  return data;
}

/**
 * Obtenir les limites du plan de l'utilisateur
 * @param {string} userId
 * @returns {object} { allowed, maxAlerts, maxKeywordsPerAlert, maxRecapEmails, planSlug, status, expiresAt }
 */
async function getUserLimits(userId) {
  const sub = await checkSubscriptionStatus(userId);

  if (!sub) {
    return {
      subscribed: false,
      maxAlerts: 0,
      maxKeywordsPerAlert: 0,
      maxRecapEmails: 0,
      planSlug: null,
      status: null,
      expiresAt: null
    };
  }

  const plan = sub.veille_plans;
  return {
    subscribed: true,
    maxAlerts: plan.max_alerts,
    maxKeywordsPerAlert: plan.max_keywords_per_alert,
    maxRecapEmails: plan.max_recap_emails,
    planSlug: plan.slug,
    planName: plan.name,
    status: sub.status,
    expiresAt: sub.current_period_end,
    trialEnd: sub.trial_end
  };
}

/**
 * Une veille respecte-t-elle l'offre du client ?
 * @param {string} userId
 * @param {{keywords?: string[], categories?: string[]}} alert
 * @param {{isNew?: boolean}} [options] à la modification, le nombre de veilles n'est pas recompté
 * @returns {Promise<{ allowed: boolean, message?: string, requiresSubscription?: boolean }>}
 */
async function enforceAlertLimits(userId, alert, { isNew = true } = {}) {
  const limits = await getUserLimits(userId);
  if (!limits.subscribed) {
    return { allowed: false, message: 'Un abonnement Veille est nécessaire', requiresSubscription: true };
  }
  const max = limits.maxKeywordsPerAlert; // -1 = illimité ; vaut aussi pour les activités
  if (max !== -1 && ((alert.keywords || []).length > max || (alert.categories || []).length > max)) {
    return { allowed: false, message: `Votre offre ${limits.planName} permet ${max} mots-clés et ${max} activités par veille.` };
  }
  if (isNew && limits.maxAlerts !== -1) {
    const { count, error } = await supabase
      .from('user_alerts').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (error) throw new Error(error.message);
    if (count >= limits.maxAlerts) {
      return { allowed: false, message: `Votre offre ${limits.planName} permet ${limits.maxAlerts} veilles. Supprimez-en une ou choisissez une offre supérieure.` };
    }
  }
  return { allowed: true };
}

/**
 * Un compte a-t-il encore droit à l'essai ? Les démos de l'ancien service, qui
 * passaient par WhatsApp, ne comptent pas.
 */
async function isTrialAvailable(userId, email) {
  const count = (table) => supabase.from(table).select('id', { count: 'exact', head: true });
  const results = await Promise.all([
    count('veille_demo_trials').eq('user_id', userId).is('whatsapp_number', null),
    count('veille_demo_trials').eq('email', String(email).trim().toLowerCase()).is('whatsapp_number', null),
    count('veille_subscriptions').eq('user_id', userId).eq('payment_method', 'ebilling'),
  ]);
  const failed = results.find((result) => result.error);
  if (failed) throw new Error(failed.error.message);
  return results.every((result) => !result.count);
}

/**
 * Essai gratuit de 24 h, une seule fois par compte.
 * @returns {Promise<{ success: boolean, trialEnd?: string, code?: string }>}
 */
async function startTrial({ userId, email, alert }) {
  const address = String(email).trim().toLowerCase();
  if (!await isTrialAvailable(userId, address)) return { success: false, code: 'already_used' };

  const { data: plan, error: planError } = await supabase.from('veille_plans').select('id').eq('slug', 'particulier').single();
  if (planError) throw new Error(planError.message);

  const now = new Date();
  const trialEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const { data: trial, error: trialError } = await supabase.from('veille_demo_trials')
    .insert({ user_id: userId, email: address, trial_start: now.toISOString(), trial_end: trialEnd }).select('id').single();
  if (trialError?.code === '23505') return { success: false, code: 'already_used' }; // double clic
  if (trialError) throw new Error(trialError.message);

  const write = async (query) => { const { error } = await query; if (error) throw new Error(error.message); };
  try {
    await write(supabase.from('user_alerts').insert({ user_id: userId, is_active: true, ...alert }));
    await write(supabase.from('veille_recap_recipients')
      .upsert({ user_id: userId, email: address }, { onConflict: 'user_id,email', ignoreDuplicates: true }));
    await write(supabase.from('veille_subscriptions').insert({
      user_id: userId, plan_id: plan.id, status: 'trial', payment_method: 'trial',
      current_period_start: now.toISOString(), current_period_end: trialEnd, trial_end: trialEnd, metadata: { demo: true },
    }));
  } catch (error) {
    // L'essai n'a pas commencé : le client doit pouvoir recommencer.
    await supabase.from('veille_demo_trials').delete().eq('id', trial.id);
    throw error;
  }
  return { success: true, trialEnd };
}

/** Clôt les essais terminés et invite à s'abonner. Appelé toutes les heures. */
async function expireTrials() {
  const now = new Date().toISOString();
  const { data: ended, error } = await supabase
    .from('veille_demo_trials').update({ is_expired: true })
    .eq('is_expired', false).lt('trial_end', now)
    .select('user_id, converted_to_subscription');
  if (error) throw new Error(error.message);

  for (const { user_id: userId, converted_to_subscription: converted } of ended || []) {
    if (!userId) continue;
    const { error: updateError } = await supabase.from('veille_subscriptions')
      .update({ status: 'expired', updated_at: now }).eq('user_id', userId).eq('status', 'trial');
    if (updateError) console.error('❌ Fin d\'essai de veille :', updateError.message);
    if (converted) continue;
    const { error: notifyError } = await supabase.from('notifications').insert({
      user_id: userId, type: 'info', category: 'veille', priority: 'normal',
      title: 'Votre essai de veille est terminé',
      message: 'Abonnez-vous pour continuer à recevoir les articles qui vous concernent.',
      action_url: '/veille-alertes#tarifs', action_label: 'Voir les offres',
    });
    if (notifyError) console.error('❌ Fin d\'essai de veille :', notifyError.message);
  }
  return { expired: (ended || []).length };
}

module.exports = {
  checkSubscriptionStatus,
  getUserLimits,
  enforceAlertLimits,
  startTrial,
  expireTrials,
  isTrialAvailable,
};
