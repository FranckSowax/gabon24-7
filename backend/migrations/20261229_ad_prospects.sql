-- Suivi de la prospection publicitaire (onglet « Prospection » de l'admin).
-- Contient des contacts professionnels : aucune règle d'accès n'est créée.
-- Avec RLS activée, seul le serveur (clé service) lit et écrit cette table, après
-- avoir vérifié que l'appelant est administrateur (routes/admin-prospects.js).
-- Idempotent : peut être rejouée sans effet.

create table if not exists public.ad_prospects (
  id uuid primary key default gen_random_uuid(),
  entreprise text not null,
  entreprise_cle text not null unique,        -- nom normalisé : évite les doublons à l'import
  secteur text,
  ville text,
  offre text,
  signal text,
  lien_signal text,
  date_signal date,
  contact_professionnel text,
  lien_contact text,
  note_sur_10 numeric(3,1) check (note_sur_10 between 0 and 10),
  statut text not null default 'à valider' check (statut in (
    'à valider', 'validé', 'e-mail prêt', 'contacté', 'relancé',
    'en discussion', 'gagné', 'perdu', 'ne pas contacter'
  )),
  dernier_contact date,
  prochaine_action text,
  date_action date,
  remarque text,
  site_web text,
  medias_vus text,
  emplacement text,
  email_objet text,
  email_texte text,
  historique jsonb not null default '[]'::jsonb,   -- changements de statut : [{ date, de, vers }]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ad_prospects enable row level security;
revoke all on public.ad_prospects from anon, authenticated;
grant select, insert, update on public.ad_prospects to service_role;
