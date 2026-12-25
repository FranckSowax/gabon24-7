-- Retire des offres les promesses de support prioritaire, d'accès API et d'économie.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['credit_packages', 'subscription_plans', 'veille_plans'] LOOP
    EXECUTE format($q$
      UPDATE public.%I p
         SET features = (
               SELECT COALESCE(jsonb_agg(e.v ORDER BY e.i), '[]'::jsonb)
                 FROM jsonb_array_elements(p.features) WITH ORDINALITY AS e(v, i)
                WHERE e.v #>> '{}' !~ '^(Support (prioritaire|VIP|dédié)|Accès API|Économie de .*)$'
             )
       WHERE p.features::text ~ '"(Support (prioritaire|VIP|dédié)|Accès API|Économie de [^"]*)"'
    $q$, t);
  END LOOP;
END $$;

-- Badge « ÉCONOMIE » de la page Crédits (affichage seulement, sans effet sur le prix)
UPDATE public.credit_packages SET discount_percentage = 0 WHERE discount_percentage <> 0;
