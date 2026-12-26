-- Gabon Insight Project : l'espace financement ne dépend plus d'une banque unique.
-- Gabon Insight prépare les dossiers et les présente aux financeurs de son portefeuille.
-- À appliquer juste avant la mise en ligne du code : l'ancien code lit les anciens noms de tables.

-- 1. Nouveaux noms -----------------------------------------------------------
DO $$
DECLARE t text; r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['scores','simulations','appointments','commissions','sponsorship_grants','sponsorships','submissions','templates'] LOOP
    EXECUTE format('ALTER TABLE public.%I RENAME TO %I', 'bceg_' || t, 'financing_' || t);
  END LOOP;
  FOR r IN SELECT conrelid::regclass AS tbl, conname FROM pg_constraint
           WHERE connamespace = 'public'::regnamespace AND conname LIKE '%bceg%' LOOP
    EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', r.tbl, r.conname, replace(r.conname, 'bceg', 'financing'));
  END LOOP;
  FOR r IN SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE '%bceg%' LOOP
    EXECUTE format('ALTER INDEX public.%I RENAME TO %I', r.indexname, replace(r.indexname, 'bceg', 'financing'));
  END LOOP;
END $$;

ALTER TABLE public.financing_submissions RENAME COLUMN bceg_reference TO reference;
ALTER TABLE public.financing_submissions RENAME COLUMN bceg_score TO score;
ALTER TABLE public.financing_templates RENAME COLUMN bceg_eligible TO financing_eligible;
ALTER TABLE public.financing_appointments RENAME COLUMN bceg_advisor TO advisor;
-- Le taux est une hypothèse du porteur, plus un taux de programme.
ALTER TABLE public.financing_simulations ALTER COLUMN taux_annuel SET DEFAULT 12;

-- 2. Accord du porteur -------------------------------------------------------
ALTER TABLE public.financing_submissions
  ADD COLUMN consent_at timestamptz,
  ADD COLUMN consent_version text,
  ADD COLUMN withdrawn_at timestamptz;
CREATE UNIQUE INDEX financing_submissions_one_open ON public.financing_submissions (project_id)
  WHERE status IN ('submitted', 'in_review', 'accepted');

-- 3. Portefeuille et présentations (serveur uniquement) ----------------------
CREATE TABLE public.financing_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('banque', 'microfinance', 'fonds', 'programme_public', 'investisseur', 'autre')),
  contact_name text,
  email text,
  phone text,
  website text,
  min_amount numeric CHECK (min_amount >= 0),
  max_amount numeric CHECK (max_amount >= 0),
  sectors text[] NOT NULL DEFAULT '{}',
  conditions text,
  notes text,
  status text NOT NULL DEFAULT 'prospect' CHECK (status IN ('prospect', 'active', 'paused')),
  show_publicly boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (min_amount IS NULL OR max_amount IS NULL OR min_amount <= max_amount)
);

CREATE TABLE public.financing_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES public.financing_submissions(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.financing_partners(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'info_requested', 'interested', 'accepted', 'declined', 'withdrawn')),
  token_hash text UNIQUE,            -- empreinte seulement : le lien n'est jamais conservé
  token_expires_at timestamptz,
  sent_at timestamptz NOT NULL DEFAULT now(),
  viewed_at timestamptz,
  answered_at timestamptz,
  decision_at timestamptz,
  partner_message text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (submission_id, partner_id)
);
CREATE INDEX financing_referrals_partner ON public.financing_referrals (partner_id);

ALTER TABLE public.financing_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financing_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financing_partners, public.financing_referrals FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.financing_partners, public.financing_referrals TO service_role;

-- 4. Suppression de compte : même fonction, nouveau nom de table -------------
CREATE OR REPLACE FUNCTION public.delete_user_account(p_user_id uuid, p_deleted_by text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- Statistiques et factures : la ligne reste, le lien vers la personne disparaît.
  c_anonymise constant text[] := ARRAY[
    'ebilling_payments', 'pvit_payments', 'financing_commissions', 'ai_usage_logs', 'openai_usage_logs',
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

-- 5. Contenus enregistrés en base --------------------------------------------
CREATE TEMP TABLE _r (n serial, a text, b text) ON COMMIT DROP;
INSERT INTO _r (a, b) VALUES
  ($t$(source : BCEG)$t$, $t$(ordre de grandeur, à vérifier sur votre marché)$t$),
  ($t$**Au Gabon, 40 % des entrepreneurs surestiment la volonté de leurs clients de payer** (ordre de grandeur, à vérifier sur votre marché)$t$, $t$**Beaucoup d'entrepreneurs surestiment la volonté de leurs clients de payer**$t$),
  ($t$sur les paiements par carte à la BCEG)$t$, $t$sur les paiements par carte)$t$),
  ($t$à la BCEG (Banque des États de l’Afrique Centrale)$t$, $t$à votre banque$t$),
  ($t$(la **BCEG** propose des comptes à 5 000 FCFA/mois pour les petits entrepreneurs)$t$, $t$(certaines banques et microfinances ont des comptes moins chers pour les petits entrepreneurs)$t$),
  ($t$(ex : **Compte Épargne BCEG** à 3% d’intérêt)$t$, $t$(un compte d’épargne, par exemple)$t$),
  ($t$Négocier un découvert de 800 000 FCFA avec la BCEG$t$, $t$Négocier un découvert de 800 000 FCFA avec sa banque$t$),
  ($t$ (disponible sur le site de la [BCEG](https://www.bceg.ga))$t$, $t$$t$),
  ($t$les banques comme la **BCEG** ou les fonds$t$, $t$les banques, les microfinances ou les fonds$t$),
  ($t$avec la BCEG.$t$, $t$avec sa banque.$t$),
  ($t$alors que la BCEG exige un apport personnel de 30 %$t$, $t$alors que la banque attend un apport personnel de 30 %$t$),
  ($t$Convaincre la BCEG ou un investisseur$t$, $t$Convaincre une banque ou un investisseur$t$),
  ($t$Pour la BCEG (Banque des États de l’Afrique Centrale)$t$, $t$Pour une banque ou une microfinance$t$),
  ($t$"BCEG"$t$, $t$"Une agence bancaire"$t$),
  ($t$virement BCEG$t$, $t$virement bancaire$t$),
  ($t$domine avec **68% des entrepreneurs** l’utilisant comme principal canal de vente (étude BCEG 2023)$t$, $t$est un canal de vente très utilisé par les entrepreneurs$t$),
  ($t$Sans suivi, 80% des budgets marketing en Afrique centrale sont gaspillés (source : BCEG 2022).$t$, $t$Sans suivi, vous ne savez pas quelles dépenses rapportent.$t$),
  ($t$Quel canal de vente est utilisé par 68 % des entrepreneurs au Gabon selon une étude BCEG 2023 ?$t$, $t$Quel canal de vente le module recommande-t-il en premier aux entrepreneurs gabonais ?$t$),
  ($t$WhatsApp Business est le canal dominant pour les entrepreneurs gabonais, avec 68 % d'utilisation comme principal outil de vente.$t$, $t$WhatsApp Business permet de présenter un catalogue et d'échanger directement avec ses clients.$t$),
  ($t$(prêt bancaire, BCEG)$t$, $t$(prêt bancaire, microfinance)$t$),
  ($t$Pitch investisseurs & BCEG$t$, $t$Pitch investisseurs & banques$t$),
  ($t$## 3. Adapté à la BCEG$t$, $t$## 3. Adapté au financeur$t$),
  ($t$La BCEG finance des entrepreneurs gabonais sérieux et préparés.$t$, $t$Banques, microfinances et investisseurs cherchent des entrepreneurs sérieux et préparés.$t$),
  ($t$de financeurs comme la BCEG$t$, $t$de financeurs$t$),
  ($t$les financeurs publics comme la BCEG$t$, $t$beaucoup de financeurs$t$),
  ($t$La BCEG privilégie les projets$t$, $t$Beaucoup de financeurs privilégient les projets$t$),
  ($t$La BCEG vous demande$t$, $t$Le financeur vous demande$t$),
  ($t$devant la BCEG$t$, $t$devant un financeur$t$),
  ($t$pour la BCEG$t$, $t$pour un financeur$t$),
  ($t$dossier BCEG$t$, $t$dossier de financement$t$);

DO $$
DECLARE r record; c record; v_content text; v_quiz text; v_title text; v_brief text;
BEGIN
  FOR c IN SELECT * FROM public.formation_courses WHERE to_jsonb(formation_courses)::text ILIKE '%bceg%' LOOP
    v_content := c.content; v_quiz := c.quiz::text; v_title := c.title; v_brief := c.deliverable_brief;
    FOR r IN SELECT a, b FROM _r ORDER BY n LOOP
      v_content := replace(v_content, r.a, r.b);
      v_quiz := replace(v_quiz, r.a, r.b);
      v_title := replace(v_title, r.a, r.b);
      v_brief := replace(v_brief, r.a, r.b);
    END LOOP;
    UPDATE public.formation_courses
       SET content = v_content, quiz = v_quiz::jsonb, title = v_title, deliverable_brief = v_brief,
           id = replace(id, 'n3-m5-pitch-bceg', 'n3-m5-pitch-financeurs'), updated_at = now()
     WHERE id = c.id;
  END LOOP;
END $$;
UPDATE public.formation_progress SET module_id = 'n3-m5-pitch-financeurs' WHERE module_id = 'n3-m5-pitch-bceg';
UPDATE public.formation_deliverables SET module_id = 'n3-m5-pitch-financeurs' WHERE module_id = 'n3-m5-pitch-bceg';
UPDATE public.formation_reviews SET module_id = 'n3-m5-pitch-financeurs' WHERE module_id = 'n3-m5-pitch-bceg';

UPDATE public.financing_templates
   SET competitive_advantages = competitive_advantages
         - 'Subventionné CATR Agriculture' - 'Subvention CATR Agriculture' - 'Subvention CATR Habitat possible'
 WHERE competitive_advantages::text LIKE '%CATR%';

UPDATE public.flip_ad_config
   SET title = 'Gabon Insight Project', subtitle = 'Préparez un dossier de financement complet, étape par étape.',
       image_url = '/icons/icon-512.png', redirect_url = '/programme-entrepreneur', updated_at = now()
 WHERE title ILIKE '%bceg%';

-- Bannières de la banque : éteintes, pas supprimées.
UPDATE public.feed_banners SET is_active = false WHERE is_active AND to_jsonb(feed_banners)::text ILIKE '%bceg%';
UPDATE public.promotional_slides SET is_active = false WHERE is_active AND to_jsonb(promotional_slides)::text ILIKE '%bceg%';

-- Rien ne doit rester dans les formations, sinon tout est annulé.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.formation_courses WHERE to_jsonb(formation_courses)::text ~* 'bceg|famad|\mcatr\M') THEN
    RAISE EXCEPTION 'Mention restante dans formation_courses';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
