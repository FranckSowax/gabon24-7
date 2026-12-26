/**
 * Visuels (logo, flyer, infographie) coupés en pleine génération, par exemple
 * par un redémarrage du serveur : le débit a eu lieu, mais rien ne le rembourse.
 *
 * WHY: on part de credit_transactions, que seul le serveur peut écrire.
 * project_documents.metadata est modifiable par le client : s'y fier permettrait
 * de se faire rembourser un visuel livré.
 */
const { supabase } = require('../supabase-config');
const { refundCredits } = require('./credit-manager-premium');

const SINCE = '2026-12-26T22:37:00Z'; // avant cette date, les livraisons n'étaient pas marquées
const MAX_MS = 10 * 60 * 1000; // une génération est abandonnée au bout de 4 minutes

const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const settle = async (tx, state) => check(await supabase.from('credit_transactions')
  .update({ metadata: { ...tx.metadata, visual: state } }).eq('id', tx.id));

async function markDelivered(transactionId) {
  if (!transactionId) return;
  try {
    await settle(check(await supabase.from('credit_transactions').select('id, metadata').eq('id', transactionId).single()), 'delivered');
  } catch (error) {
    console.error(`❌ Visuel livré mais non marqué (transaction ${transactionId}) :`, error.message);
  }
}

async function refundInterrupted(now = Date.now()) {
  const pending = check(await supabase.from('credit_transactions')
    .select('id, user_id, amount, reference_id, metadata, created_at')
    .eq('type', 'consume').like('service_name', 'illustration_%')
    .gte('created_at', SINCE).lt('created_at', new Date(now - MAX_MS).toISOString())
    .is('metadata->>visual', null).limit(50));

  let refunded = 0;
  for (const tx of pending) {
    const docs = check(await supabase.from('project_documents').select('id, metadata')
      .eq('user_id', tx.user_id).eq('project_id', tx.reference_id)
      .gte('created_at', tx.created_at).lt('created_at', new Date(Date.parse(tx.created_at) + 30_000).toISOString()));
    if (docs.some((d) => d.metadata?.status === 'done')) {
      await settle(tx, 'delivered');
      continue;
    }
    // La base refuse un second remboursement du même débit.
    const cost = Math.abs(tx.amount);
    const result = await refundCredits(tx.user_id, cost, 'Remboursement : visuel interrompu', tx.id, { fromBonus: 0, fromBalance: cost });
    if (!result.success && result.error !== 'Déjà remboursé') {
      console.error(`❌ REMBOURSEMENT ÉCHOUÉ user=${tx.user_id} montant=${cost} transaction=${tx.id}: ${result.error}`);
      continue; // nouvel essai au prochain passage
    }
    if (result.success) refunded += 1;
    for (const doc of docs.filter((d) => d.metadata?.status === 'generating')) {
      check(await supabase.from('project_documents')
        .update({ metadata: { ...doc.metadata, status: 'error', error: `Génération interrompue. Vos ${cost} crédits ont été rendus : vous pouvez la relancer.` } })
        .eq('id', doc.id));
    }
    await settle(tx, 'refunded');
  }
  if (refunded) console.log(`💳 ${refunded} visuel(s) interrompu(s) remboursé(s)`);
  return refunded;
}

module.exports = { markDelivered, refundInterrupted };
