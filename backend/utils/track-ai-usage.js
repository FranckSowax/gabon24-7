/**
 * Journal des appels IA (modèle, jetons), sans effet sur les crédits.
 *
 * WHY : ce module ajoutait une ligne « consumption » dans credit_transactions.
 * Les services réellement débités apparaissaient donc deux fois dans
 * l'historique du client, et des services jamais débités y figuraient comme
 * payés. Le débit réel est enregistré par consume_credits, et par elle seule.
 */
async function trackAIUsage({ userId, serviceName, usage = {}, metadata = {} }) {
  console.log(`📊 [IA] ${serviceName} user:${userId || 'anonyme'} jetons:${usage?.total_tokens || 0}`, JSON.stringify(metadata));
}

module.exports = { trackAIUsage };
