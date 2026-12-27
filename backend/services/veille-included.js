/**
 * Veille comprise dans l'abonnement Professionnel : l'offre Essentiel, tant que
 * l'abonnement est en cours. Rien n'est copié dans `veille_subscriptions` : le
 * droit suit l'abonnement, sans double à tenir à jour à l'échéance.
 */
const INCLUDED_IN = 'pro'; // subscription_plans.slug
const INCLUDED_PLAN = 'particulier'; // veille_plans.slug (Essentiel)
// `subscriptions` reçoit les abonnements payés, `user_subscriptions` garde les anciens.
const TABLES = ['subscriptions', 'user_subscriptions'];

const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

/**
 * @param {{supabase: object, now?: Date, userId?: string}} params `userId` : ce client seulement
 * @returns {Promise<Map<string, string>>} client → fin de son abonnement Professionnel
 */
async function professionalSubscribers({ supabase, now = new Date(), userId }) {
  const ends = new Map();
  const plan = check(await supabase.from('subscription_plans').select('id').eq('slug', INCLUDED_IN).maybeSingle());
  if (!plan) return ends;
  for (const table of TABLES) {
    let query = supabase.from(table).select('user_id, current_period_end')
      .eq('plan_id', plan.id).eq('status', 'active').gt('current_period_end', now.toISOString());
    if (userId) query = query.eq('user_id', userId);
    for (const row of check(await query) || []) {
      if (!ends.has(row.user_id) || ends.get(row.user_id) < row.current_period_end) ends.set(row.user_id, row.current_period_end);
    }
  }
  return ends;
}

/** Abonnement veille équivalent, de même forme qu'une ligne de `veille_subscriptions`, ou null. */
async function includedSubscription({ supabase, userId }) {
  const end = (await professionalSubscribers({ supabase, userId })).get(userId);
  if (!end) return null;
  const plan = check(await supabase.from('veille_plans').select('*').eq('slug', INCLUDED_PLAN).maybeSingle());
  return plan ? { status: 'included', user_id: userId, plan_id: plan.id, current_period_end: end, trial_end: null, veille_plans: plan } : null;
}

module.exports = { professionalSubscribers, includedSubscription };
