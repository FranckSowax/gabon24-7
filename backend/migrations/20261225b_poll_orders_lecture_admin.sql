-- À appliquer APRÈS la mise en ligne de frontend/src/app/sondages-pro/page.tsx (sans .select()).
-- Les demandes de sondage (nom, e-mail, téléphone) étaient lisibles par tout compte connecté.
BEGIN;
DROP POLICY IF EXISTS "Admins peuvent lire poll_orders" ON public.poll_orders;
CREATE POLICY "Admins peuvent lire poll_orders" ON public.poll_orders FOR SELECT TO authenticated
  USING (public.current_user_is_admin());
COMMIT;
