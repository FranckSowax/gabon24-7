-- Veille : nouvelle grille. Le slug « particulier » est conservé (paiements et essais y font référence).
UPDATE public.veille_plans SET
  name = 'Essentiel', price_monthly = 3000, max_alerts = 3, sort_order = 1,
  features = '["3 veilles", "3 mots-clés et 3 activités par veille", "Notification dès la parution, dans l''application", "Récapitulatif par e-mail chaque matin"]'::jsonb,
  updated_at = now()
WHERE slug = 'particulier';

INSERT INTO public.veille_plans
  (slug, name, description, price_monthly, max_alerts, max_keywords_per_alert, max_recap_emails, sort_order, is_active, features)
VALUES
  ('pro', 'Pro', 'Pour suivre un marché et ses concurrents', 10000, 10, 10, 3, 2, true,
   '["10 veilles", "10 mots-clés et 10 activités par veille", "Notification dès la parution, sur tous vos appareils", "Récapitulatif envoyé chaque matin à 3 adresses e-mail au plus"]'::jsonb)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, price_monthly = EXCLUDED.price_monthly,
  max_alerts = EXCLUDED.max_alerts, max_keywords_per_alert = EXCLUDED.max_keywords_per_alert,
  max_recap_emails = EXCLUDED.max_recap_emails, sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active, features = EXCLUDED.features, updated_at = now();

UPDATE public.veille_plans SET price_monthly = 30000, sort_order = 3, updated_at = now()
WHERE slug = 'entreprise';
