-- L'offre Professionnel comprend la veille Essentiel ; WhatsApp n'est plus utilisé pour la veille.
UPDATE public.subscription_plans
   SET features = replace(features::text, 'Réception WhatsApp des veilles et Alerte', 'Veille Essentiel comprise')::jsonb
 WHERE slug = 'pro' AND features::text LIKE '%Réception WhatsApp des veilles et Alerte%';
