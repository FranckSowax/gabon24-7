-- Répare les comptes de connexion restés sans profil ou sans ligne de crédits
-- (voir 20261228_profil_inscription.sql, à appliquer AVANT). Réexécutable.
-- N'efface et ne modifie aucune ligne existante. Aucun crédit offert.
-- Un compte dont l'e-mail appartient déjà à un autre profil est laissé de côté et
-- compté dans un avertissement : le rattacher demande une décision humaine.
DO $$
DECLARE
  profils   integer;
  credits   integer;
  conflits  integer;
BEGIN
  INSERT INTO public.users (
    id, email, is_admin, full_name, subscription_type, subscription_status,
    subscription_start_date, preferred_language, notification_preferences,
    is_active, journalist_verified, credits_balance, created_at, updated_at
  )
  SELECT
    a.id,
    a.email,
    false,
    COALESCE(a.raw_user_meta_data->>'full_name', a.raw_user_meta_data->>'name', split_part(a.email, '@', 1)),
    'free',
    'active',
    a.created_at,
    'fr',
    '{"sms": false, "email": true, "whatsapp": true}'::jsonb,
    true,
    false,
    0,
    a.created_at,   -- vraie date d'inscription, pour que les statistiques restent justes
    NOW()
  FROM auth.users a
  WHERE a.email IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = a.id)
    AND NOT EXISTS (SELECT 1 FROM public.users u WHERE lower(u.email) = lower(a.email));
  GET DIAGNOSTICS profils = ROW_COUNT;

  INSERT INTO public.user_credits (user_id, balance, updated_at)
  SELECT a.id, 0, NOW()
  FROM auth.users a
  WHERE NOT EXISTS (SELECT 1 FROM public.user_credits c WHERE c.user_id = a.id);
  GET DIAGNOSTICS credits = ROW_COUNT;

  SELECT count(*) INTO conflits
  FROM auth.users a
  WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = a.id);

  RAISE NOTICE 'Profils créés : %, lignes de crédits créées : %', profils, credits;
  IF conflits > 0 THEN
    RAISE WARNING '% compte(s) toujours sans profil : e-mail déjà pris par un autre profil, ou absent', conflits;
  END IF;
END $$;
