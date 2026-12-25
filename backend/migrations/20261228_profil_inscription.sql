-- Inscription : le profil était refusé à chaque nouveau compte.
-- handle_new_user écrivait dans public.users.role, colonne absente de la production.
-- L'erreur était interceptée : le compte de connexion existait, sans profil ni crédits.
-- Réexécutable. Seul changement par rapport à 20261114 : la colonne role n'est plus écrite.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (
    id,
    email,
    is_admin,
    full_name,
    subscription_type,
    subscription_status,
    subscription_start_date,
    preferred_language,
    notification_preferences,
    is_active,
    journalist_verified,
    credits_balance,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    NEW.email,
    false,    -- SECURITE : jamais depuis raw_user_meta_data
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    'free',
    'active',
    NOW(),
    'fr',
    '{"sms": false, "email": true, "whatsapp": true}'::jsonb,
    true,
    false,
    0,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.users.full_name),
    updated_at = NOW();

  INSERT INTO public.user_credits (user_id, balance, updated_at)
  VALUES (NEW.id, 0, NOW())
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Ne pas bloquer la création du compte si le profil échoue
    RAISE WARNING 'Erreur dans handle_new_user: %', SQLERRM;
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.handle_new_user() IS
  'Crée le profil et la ligne de crédits à l''inscription. is_admin est fixé côté serveur, jamais lu dans les métadonnées client.';
