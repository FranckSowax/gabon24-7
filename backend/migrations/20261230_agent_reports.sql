-- Rapports et veilles des agents (onglet « Veille des agents » de l'admin).
-- Contenu interne : aucune règle d'accès n'est créée. Avec RLS activée, seul le
-- serveur (clé service) lit et écrit cette table : lecture et suivi pour un
-- administrateur (routes/admin-agent-reports.js), dépôt pour les agents (routes/agent-suivi.js).
-- Idempotent : peut être rejouée sans effet.

create table if not exists public.agent_reports (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,             -- identifiant stable : un nouveau dépôt met la fiche à jour
  agent text not null,
  type text not null check (type in (
    'surveillance', 'marché', 'prospection', 'actualité', 'chiffres', 'contrôle', 'autre'
  )),
  titre text not null,
  resume text,
  contenu text not null,                      -- texte Markdown
  date_rapport date not null,
  statut text not null default 'à lire' check (statut in ('à lire', 'à traiter', 'traité', 'sans suite')),
  note text,                                  -- note de l'administrateur, jamais modifiée par un agent
  historique jsonb not null default '[]'::jsonb,   -- changements de statut : [{ date, de, vers }]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists agent_reports_date_idx on public.agent_reports (date_rapport desc, created_at desc);

alter table public.agent_reports enable row level security;
revoke all on public.agent_reports from anon, authenticated;
grant select, insert, update on public.agent_reports to service_role;
