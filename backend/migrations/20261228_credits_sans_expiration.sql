-- Les crédits n'expirent pas : retire les mentions « Valable … » des packs.
UPDATE public.credit_packages p
   SET features = (
         SELECT COALESCE(jsonb_agg(e.v ORDER BY e.i), '[]'::jsonb)
           FROM jsonb_array_elements(p.features) WITH ORDINALITY AS e(v, i)
          WHERE e.v #>> '{}' NOT LIKE 'Valable %'
       ),
       updated_at = now()
 WHERE p.features::text LIKE '%"Valable %';
