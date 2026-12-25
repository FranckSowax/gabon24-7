const supabaseService = require('../supabase-config');

/**
 * Suppression de compte. La base est vidée en une transaction (delete_user_account),
 * puis les fichiers sont effacés ; un échec de stockage est repris par la tâche horaire.
 */
const REFUSALS = {
  not_found: { status: 404, error: 'Compte introuvable.' },
  admin: { status: 403, error: 'Un compte administrateur ne peut pas être supprimé. Retirez d\'abord ses droits.' },
  payment_pending: {
    status: 409,
    error: 'Un paiement est encore en cours sur ce compte. Réessayez dans 90 minutes, ou écrivez à contact@gaboninsight.com.',
  },
};

async function deleteAccount(userId, deletedBy) {
  const { data, error } = await supabaseService.supabase.rpc('delete_user_account', {
    p_user_id: userId,
    p_deleted_by: deletedBy,
  });
  if (error) throw new Error(error.message);
  if (!data?.success) {
    const refusal = REFUSALS[data?.code];
    if (!refusal) throw new Error('Réponse inattendue de delete_user_account');
    return { success: false, code: data.code, ...refusal };
  }

  console.log(`🗑️ Compte ${userId} supprimé (${deletedBy})`);
  // Le compte n'existe plus : un fichier récalcitrant ne doit pas faire croire à un échec.
  await purgeFiles({ id: data.deletion_id, files: data.files }).catch((err) =>
    console.error('❌ Fichiers du compte supprimé à reprendre:', err.message));
  return { success: true };
}

async function purgeFiles({ id, files }) {
  if (!files?.length) return;
  const byBucket = {};
  for (const { bucket, name } of files) (byBucket[bucket] ||= []).push(name);

  for (const [bucket, names] of Object.entries(byBucket)) {
    for (let i = 0; i < names.length; i += 100) {
      const { error } = await supabaseService.supabase.storage.from(bucket).remove(names.slice(i, i + 100));
      if (error) throw new Error(`${bucket}: ${error.message}`);
    }
  }
  const { error } = await supabaseService.supabase
    .from('account_deletions')
    .update({ files: null, files_deleted_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

async function retryPendingFiles() {
  const { data, error } = await supabaseService.supabase
    .from('account_deletions').select('id, files').is('files_deleted_at', null).limit(20);
  if (error) throw new Error(error.message);
  for (const row of data || []) {
    await purgeFiles(row).catch((err) => console.error('❌ Fichiers du compte supprimé à reprendre:', err.message));
  }
}

/** Demande d'une personne non connectée : un admin vérifie son identité avant de supprimer. */
async function requestDeletion(email, reason) {
  const { supabase } = supabaseService;
  const { error } = await supabase.from('deletion_requests').insert({ email, reason });
  if (error) throw new Error(error.message);

  try {
    const { data: admins } = await supabase.from('users').select('id').eq('is_admin', true);
    if (!admins?.length) return;
    const { error: alertError } = await supabase.from('notifications').insert(admins.map(({ id }) => ({
      user_id: id,
      type: 'warning',
      category: 'admin',
      priority: 'high',
      title: 'Demande de suppression de données',
      message: `${email} demande la suppression de ses données (délai : 30 jours). Vérifiez son identité avant de supprimer le compte.`,
    })));
    if (alertError) throw new Error(alertError.message);
  } catch (err) {
    console.error('❌ Alerte admin non envoyée (demande enregistrée):', err.message);
  }
}

module.exports = { deleteAccount, retryPendingFiles, requestDeletion };
