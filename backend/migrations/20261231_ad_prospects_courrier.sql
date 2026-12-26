-- Courrier papier prêt à imprimer (onglet « Prospection » de l'admin).
-- Mêmes accès que la table : serveur seulement. Idempotent.

alter table public.ad_prospects
  add column if not exists courrier_destinataire text,  -- lignes de l'adresse, telles qu'imprimées
  add column if not exists courrier_source text,        -- page où l'adresse postale est publiée
  add column if not exists courrier_objet text,
  add column if not exists courrier_texte text;
