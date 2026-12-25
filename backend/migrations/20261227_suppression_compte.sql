-- Suppression réelle d'un compte, en une seule transaction. Réexécutable.
-- À appliquer AVANT la mise en ligne du code qui l'appelle.

-- 1. Les paiements survivent au compte (obligation comptable), sans lien vers la personne.
ALTER TABLE public.ebilling_payments ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.ebilling_payments DROP CONSTRAINT IF EXISTS ebilling_payments_user_id_fkey;
ALTER TABLE public.ebilling_payments ADD CONSTRAINT ebilling_payments_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

-- 2. Journal des suppressions : aucun nom ni e-mail. « files » liste les fichiers restant à effacer.
CREATE TABLE IF NOT EXISTS public.account_deletions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL,
  deleted_by       text NOT NULL CHECK (deleted_by IN ('self', 'admin')),
  deleted_at       timestamptz NOT NULL DEFAULT now(),
  files            jsonb,
  files_deleted_at timestamptz
);
ALTER TABLE public.account_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_deletions TO service_role;

-- 3. Demandes envoyées par des personnes qui ne peuvent plus se connecter.
CREATE TABLE IF NOT EXISTS public.deletion_requests (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL,
  reason     text,
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.deletion_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.deletion_requests TO service_role;
GRANT SELECT, UPDATE ON public.deletion_requests TO authenticated;
DROP POLICY IF EXISTS admin_select ON public.deletion_requests;
DROP POLICY IF EXISTS admin_update ON public.deletion_requests;
CREATE POLICY admin_select ON public.deletion_requests FOR SELECT TO authenticated USING (public.current_user_is_admin());
CREATE POLICY admin_update ON public.deletion_requests FOR UPDATE TO authenticated
  USING (public.current_user_is_admin()) WITH CHECK (public.current_user_is_admin());

-- 4. Suppression ---------------------------------------------------------------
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

REVOKE ALL ON FUNCTION public.delete_user_account(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_account(uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
