-- Veille : l'agent peut écarter un article hors sujet. La ligne reste, pour que la
-- recherche automatique ne l'annonce pas une seconde fois.
ALTER TABLE public.alert_matches ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
NOTIFY pgrst, 'reload schema';
