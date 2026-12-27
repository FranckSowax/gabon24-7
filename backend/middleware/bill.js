/**
 * Facturation d'un service IA en crédits.
 *
 * Le débit a lieu AVANT l'appel à l'IA (opération atomique en base), puis il est
 * remboursé automatiquement si la route répond en erreur : HTTP >= 400 ou
 * { success: false }. La route n'a donc rien à gérer. À placer après la
 * validation du corps, pour qu'une requête incomplète ne débite rien.
 *
 * @example
 *   router.post('/', requireAuth, validateBody(schema), bill('motivation_letter'), handler);
 *   router.post('/x', requireAuth, bill('business_plan', { share: 10 }), handler); // 1/10 du prix
 */
const pricingService = require('../services/pricing-service');
const { setAiService } = require('../services/ai-usage-log');
const { consumeCredits, refundCredits } = require('../services/credit-manager-premium');

/** Prix d'une unité : le tarif du service, ou une fraction arrondie (au moins 1 crédit). */
async function priceOf(service, share = 1) {
  const full = await pricingService.getServiceCost(service);
  return full > 0 ? Math.max(1, Math.round(full / share)) : 0;
}

/** Débite le service. Renvoie { ok, cost, refund() } ou { ok: false, status, body }. */
async function charge(userId, service, { share = 1, referenceId = null } = {}) {
  const config = await pricingService.getServiceConfig(service);
  if (config.isActive === false) {
    return { ok: false, status: 503, body: { success: false, error: 'Ce service est temporairement désactivé', code: 'SERVICE_DISABLED' } };
  }
  setAiService(pricingService.SERVICE_KEY_MAPPING[service] || service);
  const cost = await priceOf(service, share);
  if (cost === 0) return { ok: true, cost: 0, refund: async () => true };

  const key = pricingService.SERVICE_KEY_MAPPING[service] || service;
  const debit = await consumeCredits(userId, key, cost, config.name || `Service IA : ${key}`, referenceId, { service });
  if (!debit.success) {
    const short = debit.error === 'Solde insuffisant';
    const available = (debit.balance || 0) + (debit.bonus_balance || 0);
    return {
      ok: false,
      status: short ? 402 : 503,
      body: short
        ? { success: false, error: `Crédits insuffisants : ${cost} nécessaires, ${available} disponibles.`, code: 'INSUFFICIENT_CREDITS', needsTopUp: true, requiredCredits: cost, balance: available }
        : { success: false, error: 'Le paiement en crédits est momentanément indisponible. Réessayez dans un instant.', code: 'CREDITS_UNAVAILABLE' },
    };
  }

  const refund = async () => {
    const result = await refundCredits(userId, cost, `Remboursement : ${config.name || key}`, debit.transaction_id,
      { fromBonus: debit.from_bonus, fromBalance: debit.from_balance });
    if (!result.success) console.error(`❌ REMBOURSEMENT ÉCHOUÉ user=${userId} service=${key} montant=${cost} transaction=${debit.transaction_id}: ${result.error}`);
    return result.success;
  };
  return { ok: true, cost, refund, remaining: debit.total_balance, transactionId: debit.transaction_id };
}

function bill(service, { share = 1, when = () => true } = {}) {
  return async (req, res, next) => {
    try {
      if (!when(req)) return next();
      if (!req.user?.id) return res.status(401).json({ success: false, error: 'Connexion requise', code: 'AUTH_REQUIRED' });
      const name = typeof service === 'function' ? service(req) : service;
      const result = await charge(req.user.id, name, { share, referenceId: req.body?.projectId || null });
      if (!result.ok) return res.status(result.status).json(result.body);

      const send = res.json.bind(res);
      let answered = false;
      res.json = (body) => {
        if (answered) return res;
        answered = true;
        if (res.statusCode < 400 && body?.success !== false) {
          send({ ...body, creditsUsed: result.cost, remainingCredits: result.remaining });
        } else {
          result.refund()
            .catch((error) => { console.error('❌ REMBOURSEMENT ÉCHOUÉ', error.message); return false; })
            .then((refunded) => send({ ...body, credits_refunded: refunded }));
        }
        return res;
      };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { bill, charge, priceOf };
