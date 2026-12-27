-- Veille : notifications dans l'application et e-mail du matin, sans WhatsApp.

-- 1. Ce que suit une veille. `categories` contient désormais des clés d'activité
--    (voir services/veille-matching.js) ; les anciennes alertes, toutes inactives,
--    y gardent d'anciennes rubriques, sans effet.
ALTER TABLE public.user_alerts
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'large' CHECK (scope IN ('precis', 'large')),
  ADD COLUMN IF NOT EXISTS zone text;

-- Les limites de l'offre sont vérifiées par le serveur : pas d'écriture directe.
DROP POLICY IF EXISTS "Users can create their own alerts" ON public.user_alerts;
DROP POLICY IF EXISTS "Users can update their own alerts" ON public.user_alerts;

-- 2. Un article n'est annoncé qu'une fois par veille.
CREATE UNIQUE INDEX IF NOT EXISTS alert_matches_alert_article_key ON public.alert_matches (alert_id, article_id);
CREATE INDEX IF NOT EXISTS idx_alert_matches_user_created ON public.alert_matches (user_id, created_at DESC);

-- 3. Appareils rattachés à un compte.
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions (user_id);

-- 4. Destinataires de l'e-mail du matin. L'identifiant sert de lien de désinscription.
CREATE TABLE IF NOT EXISTS public.veille_recap_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email) AND length(email) <= 255),
  last_recap_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, email)
);
ALTER TABLE public.veille_recap_recipients ENABLE ROW LEVEL SECURITY; -- serveur uniquement
REVOKE ALL ON public.veille_recap_recipients FROM anon, authenticated;
GRANT ALL ON public.veille_recap_recipients TO service_role;

-- 5. Abonnement et essai sans numéro WhatsApp ; un seul essai par compte.
ALTER TABLE public.veille_subscriptions ALTER COLUMN whatsapp_number DROP NOT NULL;
ALTER TABLE public.veille_demo_trials ALTER COLUMN whatsapp_number DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS veille_demo_trials_user_key
  ON public.veille_demo_trials (user_id) WHERE whatsapp_number IS NULL;

-- 6. Offres
ALTER TABLE public.veille_plans ADD COLUMN IF NOT EXISTS max_recap_emails integer NOT NULL DEFAULT 1;
UPDATE public.veille_plans SET
  description = 'Pour suivre votre activité',
  features = '["5 veilles", "3 mots-clés et 3 activités par veille", "Notification dès la parution, dans l''application", "Récapitulatif par e-mail chaque matin"]'::jsonb,
  updated_at = now()
WHERE slug = 'particulier';
UPDATE public.veille_plans SET
  description = 'Pour toute votre équipe',
  max_recap_emails = 10,
  features = '["Veilles illimitées", "Mots-clés et activités illimités", "Notification dès la parution, sur tous vos appareils", "Récapitulatif envoyé chaque matin à 10 adresses e-mail au plus"]'::jsonb,
  updated_at = now()
WHERE slug = 'entreprise';

-- 7. Livraison d'un paiement : la veille est créée telle que choisie avant de payer.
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
  v_alert    jsonb;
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

      -- Veille choisie avant le paiement : { name, keywords, categories, scope, zone }.
      -- Les paiements plus anciens ne contiennent qu'une liste de mots-clés.
      v_alert := COALESCE(pay.metadata -> 'veille_alert', pay.metadata -> 'veille_keywords');
      IF jsonb_typeof(v_alert) = 'array' THEN v_alert := jsonb_build_object('keywords', v_alert); END IF;
      IF jsonb_typeof(v_alert) = 'object'
         AND NOT EXISTS (SELECT 1 FROM user_alerts WHERE user_id = pay.user_id AND is_active) THEN
        v_keywords := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_alert -> 'keywords', '[]'::jsonb)));
        INSERT INTO user_alerts (user_id, name, keywords, categories, scope, zone, is_active)
        VALUES (pay.user_id,
                left(COALESCE(v_alert ->> 'name', array_to_string(v_keywords, ', '), 'Ma veille'), 200),
                v_keywords,
                ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_alert -> 'categories', '[]'::jsonb))),
                COALESCE(v_alert ->> 'scope', 'large'), v_alert ->> 'zone', true);
      END IF;
      INSERT INTO veille_recap_recipients (user_id, email)
      SELECT id, lower(email) FROM users WHERE id = pay.user_id AND email IS NOT NULL
      ON CONFLICT (user_id, email) DO NOTHING;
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

REVOKE ALL ON FUNCTION public.deliver_ebilling_payment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_ebilling_payment(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
