-- =====================================================================
-- Livraison des paiements : « payé » et « servi » dans une seule transaction
--
-- deliver_ebilling_payment(id) verrouille le paiement, livre ce qui a été
-- acheté (crédits, abonnement, veille, quiz, campagne) et ne marque
-- credits_granted = true que si tout a réussi. En cas d'échec, rien n'est
-- écrit sauf l'erreur, et la livraison peut être relancée sans risque de doublon.
--
-- Rejouable. Fonctions réservées au serveur (service_role).
-- =====================================================================
BEGIN;

-- 1. Suivi de la livraison ---------------------------------------------------
ALTER TABLE public.ebilling_payments
  ADD COLUMN IF NOT EXISTS delivered_at      timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_error    text;

-- expired : facture abandonnée ; review : montant payé inférieur au montant attendu
ALTER TABLE public.ebilling_payments DROP CONSTRAINT IF EXISTS valid_status;
ALTER TABLE public.ebilling_payments ADD CONSTRAINT valid_status
  CHECK (status IN ('pending','completed','failed','cancelled','expired','review'));

-- 2. Table subscriptions : alignée sur ce que le serveur y écrit --------------
--    (elle refusait le statut « active » et n'avait pas de colonne metadata)
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS metadata               jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS duration_months        integer,
  ADD COLUMN IF NOT EXISTS credits_months_granted integer NOT NULL DEFAULT 0,
  ALTER COLUMN plan_type  DROP NOT NULL,
  ALTER COLUMN start_date DROP NOT NULL,
  ALTER COLUMN end_date   DROP NOT NULL;

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('pending','completed','failed','cancelled','refunded','active','expired','trialing'));

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_payment_reference_uniq
  ON public.subscriptions (payment_reference) WHERE payment_reference IS NOT NULL;

-- Ce déclencheur créditait en plus du serveur : il aurait doublé les crédits.
DROP TRIGGER IF EXISTS on_subscription_activated ON public.subscriptions;

-- 3. Ajout de crédits ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_user_account(
  p_user_id uuid, p_credits integer, p_bonus integer, p_type text, p_description text,
  p_payment_reference text DEFAULT NULL, p_package_id uuid DEFAULT NULL,
  p_price_xaf integer DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_balance integer;
  v_bonus   integer;
BEGIN
  IF p_credits < 0 OR p_bonus < 0 OR p_credits + p_bonus <= 0 THEN
    RAISE EXCEPTION 'Nombre de crédits invalide';
  END IF;

  INSERT INTO user_credits AS uc (user_id, balance, bonus_balance, total_earned, last_purchase_at, updated_at)
  VALUES (p_user_id, p_credits, p_bonus, p_credits + p_bonus,
          CASE WHEN p_payment_reference IS NOT NULL THEN now() END, now())
  ON CONFLICT (user_id) DO UPDATE SET
    balance          = COALESCE(uc.balance, 0) + p_credits,
    bonus_balance    = COALESCE(uc.bonus_balance, 0) + p_bonus,
    total_earned     = COALESCE(uc.total_earned, 0) + p_credits + p_bonus,
    last_purchase_at = CASE WHEN p_payment_reference IS NOT NULL THEN now() ELSE uc.last_purchase_at END,
    updated_at       = now()
  RETURNING uc.balance, uc.bonus_balance INTO v_balance, v_bonus;

  INSERT INTO credit_transactions (
    user_id, type, amount, balance_after, bonus_balance_after, description,
    package_id, payment_method, payment_reference, price_paid_xaf, metadata, status
  ) VALUES (
    p_user_id, p_type, p_credits + p_bonus, v_balance, v_bonus, p_description,
    p_package_id, CASE WHEN p_payment_reference IS NOT NULL THEN 'ebilling' END,
    p_payment_reference, p_price_xaf, COALESCE(p_metadata, '{}'::jsonb), 'completed'
  );
  RETURN v_balance;
END $$;

-- add_user_credits écrivait dans une colonne inexistante et échouait toujours.
CREATE OR REPLACE FUNCTION public.add_user_credits(
  p_user_id uuid, p_amount integer, p_reason text DEFAULT 'manual', p_description text DEFAULT NULL
) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT credit_user_account(
    p_user_id, p_amount, 0,
    CASE WHEN p_reason LIKE 'subscription%' THEN 'subscription'
         WHEN p_reason = 'purchase' THEN 'purchase'
         ELSE 'bonus' END,
    COALESCE(p_description, 'Crédits ajoutés: ' || p_reason),
    NULL, NULL, NULL, jsonb_build_object('reason', p_reason));
$$;

-- 4. Livraison d'un paiement ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.deliver_ebilling_payment(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  pay        ebilling_payments%ROWTYPE;
  plan       subscription_plans%ROWTYPE;
  vplan      veille_plans%ROWTYPE;
  v_months   integer;
  v_carry    integer := 0;
  v_base     timestamptz;
  v_end      timestamptz;
  v_keywords text[];
  v_count    integer;
  v_details  jsonb := '{}'::jsonb;
BEGIN
  -- Verrou : callback, page d'attente et tâche planifiée passent un par un.
  SELECT * INTO pay FROM ebilling_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paiement introuvable');
  END IF;
  IF pay.status <> 'completed' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paiement non confirmé');
  END IF;
  IF pay.credits_granted THEN
    RETURN jsonb_build_object('success', true, 'already', true);
  END IF;

  BEGIN
    v_months := GREATEST(COALESCE(pay.plan_duration, 1), 1);

    IF pay.payment_type = 'credits' THEN
      -- Déjà crédité par l'ancien code sans avoir été marqué : ne pas recréditer.
      IF NOT EXISTS (
        SELECT 1 FROM credit_transactions
        WHERE user_id = pay.user_id AND type = 'purchase'
          AND payment_reference IN (pay.reference, pay.bill_id)
      ) THEN
        PERFORM credit_user_account(
          pay.user_id, COALESCE(pay.credits_to_add, 0), COALESCE(pay.bonus_credits, 0),
          'purchase', 'Achat E-Billing - ' || pay.reference,
          pay.reference, pay.package_id, pay.amount::integer);
      END IF;
      v_details := jsonb_build_object('credits', COALESCE(pay.credits_to_add, 0) + COALESCE(pay.bonus_credits, 0));

    ELSIF pay.payment_type = 'subscription' THEN
      SELECT * INTO plan FROM subscription_plans WHERE slug = pay.plan_slug;
      IF NOT FOUND THEN RAISE EXCEPTION 'Plan introuvable: %', pay.plan_slug; END IF;

      -- Deux paiements du même plan : la durée s'ajoute au lieu de se perdre.
      PERFORM 1 FROM users WHERE id = pay.user_id FOR UPDATE;
      SELECT current_period_end, GREATEST(COALESCE(duration_months, 0) - credits_months_granted, 0)
        INTO v_base, v_carry
        FROM subscriptions
       WHERE user_id = pay.user_id AND status = 'active' AND plan_id = plan.id AND current_period_end > now()
       ORDER BY current_period_end DESC LIMIT 1;
      v_carry := COALESCE(v_carry, 0);
      v_end := COALESCE(v_base, now()) + make_interval(months => v_months);

      UPDATE subscriptions SET status = 'expired', updated_at = now()
       WHERE user_id = pay.user_id AND status = 'active';

      INSERT INTO subscriptions (
        user_id, plan_id, status, payment_method, payment_reference, amount,
        current_period_start, current_period_end, duration_months, credits_months_granted, metadata
      ) VALUES (
        pay.user_id, plan.id, 'active', 'ebilling', pay.reference, pay.amount,
        now(), v_end, v_months + v_carry, 1,
        jsonb_build_object('ebilling_bill_id', pay.bill_id, 'duration_months', v_months)
      );

      IF COALESCE(plan.monthly_credits, 0) > 0 THEN
        PERFORM credit_user_account(
          pay.user_id, plan.monthly_credits, 0, 'subscription',
          'Crédits mensuels - Abonnement ' || plan.name, pay.reference);
      END IF;
      UPDATE users SET subscription_type = plan.slug, updated_at = now() WHERE id = pay.user_id;
      v_details := jsonb_build_object('plan', plan.name, 'credits', COALESCE(plan.monthly_credits, 0), 'ends_at', v_end);

    ELSIF pay.payment_type = 'veille_subscription' THEN
      SELECT * INTO vplan FROM veille_plans WHERE slug = COALESCE(pay.veille_plan_slug, pay.plan_slug);
      IF NOT FOUND THEN RAISE EXCEPTION 'Plan veille introuvable'; END IF;
      IF COALESCE(pay.veille_whatsapp_number, '') = '' THEN RAISE EXCEPTION 'Numéro WhatsApp veille manquant'; END IF;

      PERFORM 1 FROM users WHERE id = pay.user_id FOR UPDATE;
      SELECT max(current_period_end) INTO v_base FROM veille_subscriptions
       WHERE user_id = pay.user_id AND status = 'active' AND plan_id = vplan.id AND current_period_end > now();
      v_end := COALESCE(v_base, now()) + make_interval(months => v_months);

      UPDATE veille_subscriptions SET status = 'expired', updated_at = now()
       WHERE user_id = pay.user_id AND status IN ('active', 'trial');
      INSERT INTO veille_subscriptions (
        user_id, plan_id, status, whatsapp_number, payment_method,
        current_period_start, current_period_end, metadata
      ) VALUES (
        pay.user_id, vplan.id, 'active', pay.veille_whatsapp_number, 'ebilling', now(), v_end,
        jsonb_build_object('ebilling_reference', pay.reference, 'plan_slug', vplan.slug, 'duration_months', v_months)
      );
      UPDATE veille_demo_trials SET converted_to_subscription = true WHERE user_id = pay.user_id;

      IF jsonb_typeof(pay.metadata -> 'veille_keywords') = 'array' THEN
        SELECT array_agg(k) INTO v_keywords FROM jsonb_array_elements_text(pay.metadata -> 'veille_keywords') k;
      END IF;
      IF COALESCE(array_length(v_keywords, 1), 0) >= 2
         AND NOT EXISTS (SELECT 1 FROM user_alerts WHERE user_id = pay.user_id AND is_active) THEN
        INSERT INTO user_alerts (user_id, name, keywords, is_active, whatsapp_enabled, whatsapp_numbers)
        VALUES (pay.user_id, left('Veille ' || vplan.name || ' (' || array_to_string(v_keywords, ', ') || ')', 255),
                v_keywords, true, true, ARRAY[pay.veille_whatsapp_number::text]);
      END IF;
      v_details := jsonb_build_object('plan', vplan.name, 'ends_at', v_end);

    ELSIF pay.payment_type = 'quiz' THEN
      IF pay.quiz_id IS NULL THEN RAISE EXCEPTION 'Quiz manquant'; END IF;
      INSERT INTO quiz_participants (quiz_id, user_id, payment_reference, payment_amount, status, registered_at)
      VALUES (pay.quiz_id, pay.user_id, pay.reference, pay.amount, 'registered', now());

    ELSIF pay.payment_type = 'campaign' THEN
      IF COALESCE(array_length(pay.campaign_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Campagnes manquantes'; END IF;
      SELECT count(*) INTO v_count FROM campaigns WHERE id = ANY (pay.campaign_ids);
      IF v_count <> array_length(pay.campaign_ids, 1) THEN RAISE EXCEPTION 'Campagne payée introuvable'; END IF;
      UPDATE campaigns SET payment_status = 'completed', status = 'pending', updated_at = now()
       WHERE id = ANY (pay.campaign_ids) AND payment_status IS DISTINCT FROM 'completed';

    ELSE
      RAISE EXCEPTION 'Type de paiement inconnu: %', pay.payment_type;
    END IF;

    UPDATE ebilling_payments
       SET credits_granted = true, delivered_at = now(), delivery_error = NULL,
           delivery_attempts = delivery_attempts + 1
     WHERE id = pay.id;
  EXCEPTION WHEN OTHERS THEN
    -- Tout le bloc ci-dessus est annulé : le paiement reste à livrer.
    UPDATE ebilling_payments
       SET delivery_attempts = delivery_attempts + 1, delivery_error = left(SQLERRM, 500)
     WHERE id = pay.id;
    RETURN jsonb_build_object('success', false, 'error', SQLERRM);
  END;

  RETURN jsonb_build_object('success', true, 'already', false) || v_details;
END $$;

-- 5. Abonnements de plusieurs mois : crédits versés chaque mois -----------------
CREATE OR REPLACE FUNCTION public.grant_due_subscription_credits()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s record;
  v_total integer := 0;
BEGIN
  FOR s IN
    SELECT sub.id, sub.user_id, sub.payment_reference, sub.credits_months_granted, p.name, p.monthly_credits
      FROM subscriptions sub JOIN subscription_plans p ON p.id = sub.plan_id
     WHERE sub.status = 'active' AND sub.payment_reference IS NOT NULL
       AND sub.credits_months_granted < sub.duration_months
       AND sub.current_period_end > now()
       AND now() >= sub.current_period_start + make_interval(months => sub.credits_months_granted)
       AND p.monthly_credits > 0
     FOR UPDATE OF sub SKIP LOCKED
  LOOP
    PERFORM credit_user_account(
      s.user_id, s.monthly_credits, 0, 'subscription',
      'Crédits mensuels - Abonnement ' || s.name || ' (mois ' || (s.credits_months_granted + 1) || ')',
      s.payment_reference);
    UPDATE subscriptions SET credits_months_granted = credits_months_granted + 1, updated_at = now() WHERE id = s.id;
    v_total := v_total + 1;
  END LOOP;
  RETURN v_total;
END $$;

-- 6. Le tableau de bord lisait une autre table que celle des abonnements payés ---
CREATE OR REPLACE FUNCTION public.get_user_subscription_status(user_uuid uuid)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'is_active', true, 'plan_name', p.name, 'plan_slug', p.slug,
      'expires_at', s.current_period_end, 'features', p.features, 'limitations', p.limitations)
    FROM (
      SELECT plan_id, current_period_end, 1 AS prio FROM subscriptions
       WHERE user_id = user_uuid AND status = 'active' AND current_period_end > now()
      UNION ALL
      SELECT plan_id, current_period_end, 2 FROM user_subscriptions
       WHERE user_id = user_uuid AND status = 'active' AND current_period_end > now()
    ) s JOIN subscription_plans p ON p.id = s.plan_id
    ORDER BY s.prio, s.current_period_end DESC LIMIT 1
  ), '{"is_active": false, "plan_name": "free"}'::jsonb);
$$;

-- 7. Droits : serveur uniquement -------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.credit_user_account(uuid,integer,integer,text,text,text,uuid,integer,jsonb)',
    'public.add_user_credits(uuid,integer,text,text)',
    'public.deliver_ebilling_payment(uuid)',
    'public.grant_due_subscription_credits()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
