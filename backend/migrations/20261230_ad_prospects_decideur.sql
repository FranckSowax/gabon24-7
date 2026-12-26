-- Personne à contacter dans l'entreprise (onglet « Prospection » de l'admin).
-- Mêmes accès que la table : serveur seulement. Idempotent.

alter table public.ad_prospects
  add column if not exists decideur_nom text,
  add column if not exists decideur_poste text,
  add column if not exists decideur_linkedin text,
  add column if not exists decideur_note text;
