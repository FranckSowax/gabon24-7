-- Retour arrière de 20261230 (structure seulement : les textes et bannières restent neutres).
DROP TABLE public.financing_referrals;
DROP TABLE public.financing_partners;
DROP INDEX public.financing_submissions_one_open;
ALTER TABLE public.financing_submissions DROP COLUMN consent_at, DROP COLUMN consent_version, DROP COLUMN withdrawn_at;
ALTER TABLE public.financing_submissions RENAME COLUMN reference TO bceg_reference;
ALTER TABLE public.financing_submissions RENAME COLUMN score TO bceg_score;
ALTER TABLE public.financing_templates RENAME COLUMN financing_eligible TO bceg_eligible;
ALTER TABLE public.financing_appointments RENAME COLUMN advisor TO bceg_advisor;
ALTER TABLE public.financing_simulations ALTER COLUMN taux_annuel SET DEFAULT 5.0;
ALTER TABLE public.financing_scores RENAME TO bceg_scores;
ALTER TABLE public.financing_simulations RENAME TO bceg_simulations;
ALTER TABLE public.financing_appointments RENAME TO bceg_appointments;
ALTER TABLE public.financing_commissions RENAME TO bceg_commissions;
ALTER TABLE public.financing_sponsorship_grants RENAME TO bceg_sponsorship_grants;
ALTER TABLE public.financing_sponsorships RENAME TO bceg_sponsorships;
ALTER TABLE public.financing_submissions RENAME TO bceg_submissions;
ALTER TABLE public.financing_templates RENAME TO bceg_templates;
CREATE OR REPLACE FUNCTION public.delete_user_account(p_user_id uuid, p_deleted_by text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- Statistiques et factures : la ligne reste, le lien vers la personne disparaît.
  c_anonymise constant text[] := ARRAY[
    'ebilling_payments', 'pvit_payments', 'bceg_commissions', 'ai_usage_logs', 'openai_usage_logs',
    'analytics_events', 'campaign_analytics', 'ticker_logs', 'system_logs', 'ad_clicks', 'article_shares'];
  v_email text;
  v_files jsonb;
  v_id    uuid;
  r       record;
BEGIN
  PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM 1 FROM auth.users WHERE id = p_user_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'code', 'not_found'); END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND is_admin) THEN
    RETURN jsonb_build_object('success', false, 'code', 'admin');
  END IF;
  -- Argent en route ou encaissé sans livraison : supprimer ferait perdre l'achat.
  IF EXISTS (
    SELECT 1 FROM ebilling_payments
     WHERE user_id = p_user_id
       AND ((status = 'pending' AND created_at > now() - interval '90 minutes')
         OR (status = 'review' AND created_at > now() - interval '7 days')
         OR (status = 'completed' AND credits_granted IS NOT TRUE AND created_at > now() - interval '7 days'))
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'payment_pending');
  END IF;

  -- E-mail confirmé seulement : une adresse non vérifiée peut être celle d'un tiers.
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = p_user_id AND email_confirmed_at IS NOT NULL;

  -- Fichiers, à effacer ensuite par l'API de stockage
  SELECT jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name)) INTO v_files
    FROM storage.objects o
   WHERE o.owner_id = p_user_id::text
      OR strpos(o.name, p_user_id::text) > 0
      OR (o.bucket_id = 'campaign-images' AND EXISTS (
            SELECT 1 FROM campaigns c WHERE c.user_id = p_user_id AND strpos(to_jsonb(c)::text, o.name) > 0)
          AND NOT EXISTS (
            SELECT 1 FROM campaigns c WHERE c.user_id IS DISTINCT FROM p_user_id AND strpos(to_jsonb(c)::text, o.name) > 0));

  -- Données nominatives des paiements conservés
  UPDATE ebilling_payments
     SET veille_whatsapp_number = NULL,
         metadata = COALESCE(metadata, '{}'::jsonb) - 'veille_keywords' - 'veille_whatsapp_number',
         status = CASE WHEN status IN ('pending', 'expired', 'review') THEN 'cancelled' ELSE status END
   WHERE user_id = p_user_id;
  UPDATE pvit_payments SET phone = '', metadata = NULL, pvit_response = NULL, callback_data = NULL
   WHERE user_id = p_user_id;
  UPDATE payment_history SET subscription_id = NULL, metadata = NULL
   WHERE subscription_id IN (SELECT id FROM user_subscriptions WHERE user_id = p_user_id);

  DELETE FROM enrichment_metrics
   WHERE opportunity_id IN (SELECT id FROM opportunity_analyses WHERE user_id = p_user_id);
  UPDATE poll_votes SET user_id = NULL WHERE user_id = p_user_id::text;
  UPDATE system_logs SET admin_user_id = NULL WHERE admin_user_id = p_user_id;
  UPDATE editorials SET journalist_id = NULL WHERE journalist_id = p_user_id;
  DELETE FROM project_collaborators WHERE collaborator_id = p_user_id;

  -- Lignes rattachées à la personne par son seul e-mail
  IF v_email IS NOT NULL THEN
    DELETE FROM project_collaborators WHERE lower(collaborator_email) = v_email;
    DELETE FROM formation_candidates  WHERE lower(email) = v_email;
    DELETE FROM game_registrations    WHERE lower(email) = v_email;
    DELETE FROM veille_demo_trials    WHERE lower(email) = v_email;
    DELETE FROM deletion_requests     WHERE lower(email) = v_email;
  END IF;

  -- Toute table ayant user_id ou owner_id, y compris celles créées plus tard
  FOR r IN
    SELECT c.oid::regclass AS tbl, c.relname::text AS name, a.attname AS col
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
       AND a.attname IN ('user_id', 'owner_id') AND a.atttypid = 'uuid'::regtype AND NOT a.attisdropped
       AND c.relname <> 'account_deletions'
     ORDER BY c.relname
  LOOP
    IF r.name = ANY (c_anonymise) THEN
      EXECUTE format('UPDATE %s SET %I = NULL WHERE %I = $1', r.tbl, r.col, r.col) USING p_user_id;
    ELSE
      EXECUTE format('DELETE FROM %s WHERE %I = $1', r.tbl, r.col) USING p_user_id;
    END IF;
  END LOOP;

  -- Mentions « créé par », « validé par »… qui bloqueraient la suppression
  FOR r IN
    SELECT k.conrelid::regclass AS tbl, a.attname AS col
      FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
     WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace AND k.confdeltype IN ('a', 'r')
       AND k.confrelid IN ('auth.users'::regclass, 'public.users'::regclass) AND NOT a.attnotnull
  LOOP
    EXECUTE format('UPDATE %s SET %I = NULL WHERE %I = $1', r.tbl, r.col, r.col) USING p_user_id;
  END LOOP;

  DELETE FROM users WHERE id = p_user_id;
  DELETE FROM auth.users WHERE id = p_user_id;  -- identités et sessions suivent

  INSERT INTO account_deletions (user_id, deleted_by, files, files_deleted_at)
  VALUES (p_user_id, p_deleted_by, v_files, CASE WHEN v_files IS NULL THEN now() END)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('success', true, 'deletion_id', v_id, 'files', COALESCE(v_files, '[]'::jsonb));
END $$;
NOTIFY pgrst, 'reload schema';
