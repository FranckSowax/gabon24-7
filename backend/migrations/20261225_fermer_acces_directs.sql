-- ============================================================
-- 20261225_fermer_acces_directs.sql
-- Ferme les accès directs à la base avec la clé publique (points 1 et 2 de l'audit).
-- ============================================================
-- Le serveur et les fonctions Netlify utilisent la clé service_role : non impactés.
-- Rejouable sans effet de bord. Tout passe, ou rien (une seule transaction).
-- Prérequis : 20261114 appliquée (fonction public.current_user_is_admin()).

BEGIN;

-- ------------------------------------------------------------
-- 1. Fonctions réservées au serveur
-- ------------------------------------------------------------
-- 20260603_m1 retirait le droit à anon et authenticated, mais pas à PUBLIC,
-- dont ces deux rôles héritent. Il faut retirer les trois.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN (
        -- crédits et paiements
        'add_credits', 'add_user_credits', 'consume_credits', 'consume_user_credits',
        'refund_credits', 'refund_credits_split', 'initialize_user_credits',
        'grant_subscription_credits', 'process_pvit_callback', 'check_user_credits',
        'get_user_payments', 'get_user_by_email',
        'get_user_credit_balance', 'get_total_credit_balance',
        -- lecture ou écriture pour un utilisateur passé en paramètre, sans contrôle,
        -- et non appelées par le navigateur
        'get_user_reading_history', 'get_user_reading_stats',
        'get_user_opportunity_stats', 'get_user_saved_projects_stats',
        'record_article_read_with_content', 'record_article_view', 'record_article_share',
        'toggle_article_bookmark', 'toggle_article_favorite'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- Appelées par le navigateur : elles passent sous les règles d'accès de l'appelant,
-- donc chacun n'agit plus que sur ses propres lignes.
ALTER FUNCTION public.get_unread_count(uuid)                SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.mark_notification_as_read(uuid, uuid) SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.mark_all_notifications_as_read(uuid)  SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.get_user_subscription_status(uuid)    SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.get_user_alert_stats(uuid)            SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.get_user_recent_matches(uuid, integer) SECURITY INVOKER SET search_path = public;

-- L'écran admin « veille » consulte les alertes de tous les clients.
DROP POLICY IF EXISTS admin_select ON public.user_alerts;
CREATE POLICY admin_select ON public.user_alerts FOR SELECT TO authenticated
  USING (public.current_user_is_admin());
DROP POLICY IF EXISTS admin_select ON public.alert_matches;
CREATE POLICY admin_select ON public.alert_matches FOR SELECT TO authenticated
  USING (public.current_user_is_admin());

-- ------------------------------------------------------------
-- 2. Utilisateurs
-- ------------------------------------------------------------
-- Restent : lecture et modification de son propre profil, et « Admins manage users ».
DROP POLICY IF EXISTS "Public can read users for stats" ON public.users;
DROP POLICY IF EXISTS "Public can read demo system user" ON public.users;
DROP POLICY IF EXISTS "Users can read own profile" ON public.users;  -- ouvrait tout à tout compte connecté
DROP POLICY IF EXISTS "Admins can view all users" ON public.users;   -- se fiait au domaine de l'e-mail
DROP POLICY IF EXISTS "Public can insert users" ON public.users;

-- ------------------------------------------------------------
-- 3. Projets, documents et plans d'action
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Allow all operations for demo" ON public.saved_projects;
DROP POLICY IF EXISTS own_all ON public.saved_projects;
CREATE POLICY own_all ON public.saved_projects FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS admin_all ON public.saved_projects;
CREATE POLICY admin_all ON public.saved_projects FOR ALL TO authenticated
  USING (public.current_user_is_admin()) WITH CHECK (public.current_user_is_admin());

DROP POLICY IF EXISTS "Allow all operations for authenticated users (demo)" ON public.saved_docs;
DROP POLICY IF EXISTS own_all ON public.saved_docs;
CREATE POLICY own_all ON public.saved_docs FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Service role access for action_plans" ON public.action_plans;
DROP POLICY IF EXISTS "Service role access for action_items" ON public.action_items;
DROP POLICY IF EXISTS "Service role access for action_item_comments" ON public.action_item_comments;
DROP POLICY IF EXISTS "Service role access for action_item_attachments" ON public.action_item_attachments;
DROP POLICY IF EXISTS psl_public ON public.project_share_links;
ALTER VIEW public.action_plan_checklist_summary SET (security_invoker = true);

-- ------------------------------------------------------------
-- 4. Campagnes, bannières, sondages
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can read all campaigns" ON public.campaigns;   -- valait pour tous
DROP POLICY IF EXISTS "Public can read active campaigns" ON public.campaigns; -- incluait pending et completed
-- Ces deux règles lisent auth.users, interdit aux visiteurs : masquées jusqu'ici par
-- les règles « true », elles feraient échouer toute lecture une fois celles-ci retirées.
DROP POLICY IF EXISTS "Admins can view all campaigns" ON public.campaigns;
DROP POLICY IF EXISTS "Allow admin read access" ON public.slide_analytics;

DROP POLICY IF EXISTS public_read ON public.ad_campaigns;             -- contacts des annonceurs
DROP POLICY IF EXISTS campaigns_public_read ON public.ad_campaigns;

DROP POLICY IF EXISTS "Authenticated users can manage banners" ON public.business_banners;
DROP POLICY IF EXISTS admin_all ON public.business_banners;
CREATE POLICY admin_all ON public.business_banners FOR ALL TO authenticated
  USING (public.current_user_is_admin()) WITH CHECK (public.current_user_is_admin());

DROP POLICY IF EXISTS "Authenticated users can manage slides" ON public.hero_slides;
DROP POLICY IF EXISTS "Admins can manage hero slides" ON public.hero_slides;
DROP POLICY IF EXISTS admin_all ON public.hero_slides;
CREATE POLICY admin_all ON public.hero_slides FOR ALL TO authenticated
  USING (public.current_user_is_admin()) WITH CHECK (public.current_user_is_admin());

DROP POLICY IF EXISTS "Enable insert access for polls" ON public.polls;
DROP POLICY IF EXISTS "Enable update access for polls" ON public.polls;
DROP POLICY IF EXISTS admin_all ON public.polls;
CREATE POLICY admin_all ON public.polls FOR ALL TO authenticated
  USING (public.current_user_is_admin()) WITH CHECK (public.current_user_is_admin());

DROP POLICY IF EXISTS "Enable all access for poll_responses" ON public.poll_responses;
DROP POLICY IF EXISTS "Allow insert poll responses" ON public.poll_responses;
DROP POLICY IF EXISTS "Enable all access for poll_stats" ON public.poll_stats;  -- la lecture publique reste
DROP POLICY IF EXISTS "Anyone can vote" ON public.poll_votes;  -- le vote passe par l'API
-- Le widget ne lit que la réponse : l'identité du votant n'est plus exposée.
REVOKE SELECT ON public.poll_votes FROM anon, authenticated;
GRANT SELECT (id, poll_id, question_id, response, created_at) ON public.poll_votes TO anon, authenticated;

-- ------------------------------------------------------------
-- 5. Jeu
-- ------------------------------------------------------------
-- Tout passe par l'API. Les questions exposaient aussi les bonnes réponses.
DROP POLICY IF EXISTS "Public read game_registrations" ON public.game_registrations;
DROP POLICY IF EXISTS "Public insert game_registrations" ON public.game_registrations;
DROP POLICY IF EXISTS "Public read access" ON public.game_questions;
DROP POLICY IF EXISTS "Public read game_questions" ON public.game_questions;
DROP POLICY IF EXISTS "Service role write access" ON public.game_questions;
DROP POLICY IF EXISTS "Public read game_daily_questions" ON public.game_daily_questions;
DROP POLICY IF EXISTS "Public insert game_daily_questions" ON public.game_daily_questions;
DROP POLICY IF EXISTS "Public read game_session_questions" ON public.game_session_questions;
DROP POLICY IF EXISTS "Public insert game_session_questions" ON public.game_session_questions;

-- ------------------------------------------------------------
-- 6. Tables internes et contenus gérés par le serveur
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Events can be inserted by service role" ON public.events;
DROP POLICY IF EXISTS "Events can be updated by service role" ON public.events;
DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.youtube_cache;
DROP POLICY IF EXISTS "Enable update for authenticated users" ON public.youtube_cache;

DROP POLICY IF EXISTS "Allow all users to read clients" ON public.clients;
DROP POLICY IF EXISTS "Allow all users to insert clients" ON public.clients;
DROP POLICY IF EXISTS "Allow all users to update clients" ON public.clients;
DROP POLICY IF EXISTS "Allow all users to read products" ON public.products;
DROP POLICY IF EXISTS "Allow all users to modify products" ON public.products;
DROP POLICY IF EXISTS "Allow all to manage sales" ON public.sales;
DROP POLICY IF EXISTS "Allow all to manage sale_items" ON public.sale_items;

DROP POLICY IF EXISTS "Service can manage ad_clicks" ON public.ad_clicks;
DROP POLICY IF EXISTS "Service can manage ai_usage" ON public.ai_usage_logs;
DROP POLICY IF EXISTS "Service can read daily stats" ON public.analytics_daily_stats;
DROP POLICY IF EXISTS "Service can insert analytics" ON public.analytics_events;
DROP POLICY IF EXISTS "Service can read analytics" ON public.analytics_events;
DROP POLICY IF EXISTS "Public can view article_views" ON public.article_views;
DROP POLICY IF EXISTS "Public can view article_shares" ON public.article_shares;
DROP POLICY IF EXISTS "Allow public read access to route views" ON public.route_views;

DROP POLICY IF EXISTS "Analytics can be managed by service role" ON public.slide_analytics;
DROP POLICY IF EXISTS "Allow public insert for tracking" ON public.slide_analytics;
DROP POLICY IF EXISTS "Analytics can be inserted by everyone" ON public.slide_analytics;
DROP POLICY IF EXISTS analytics_insert ON public.slide_analytics;
DROP POLICY IF EXISTS analytics_read ON public.slide_analytics;
DROP POLICY IF EXISTS admin_read_analytics ON public.slide_analytics;  -- valait pour tout compte connecté

DROP POLICY IF EXISTS "System can insert alerts" ON public.admin_alerts;
DROP POLICY IF EXISTS service_role_insert_audit ON public.admin_audit_log;
DROP POLICY IF EXISTS admins_read_audit_log ON public.admin_audit_log;  -- valait pour les abonnés « enterprise »
CREATE POLICY admins_read_audit_log ON public.admin_audit_log FOR SELECT TO authenticated
  USING (public.current_user_is_admin());

-- ------------------------------------------------------------
-- 7. Stockage : le navigateur n'écrit que dans ses propres dossiers privés
-- ------------------------------------------------------------
-- Bannières, images de campagne et avatars sont envoyés par le serveur.
DROP POLICY IF EXISTS "Allow public uploads to feed-banners" ON storage.objects;
DROP POLICY IF EXISTS "Allow public delete from feed-banners" ON storage.objects;
DROP POLICY IF EXISTS "Allow public uploads to campaign-images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload avatars" ON storage.objects;
DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;

COMMIT;
