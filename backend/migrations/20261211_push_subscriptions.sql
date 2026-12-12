-- Notifications push (application installable).
-- push_subscriptions : un navigateur ou une app installée abonné aux actualités.
-- push_state         : curseur du dernier article annoncé (évite les doublons).
-- Idempotent : peut être rejouée sans effet.
--
-- Accès : aucune règle d'accès n'est créée. Avec RLS activée, seuls le serveur
-- (clé service) lit et écrit ces tables ; le navigateur n'y a jamais accès.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_created_at on public.push_subscriptions (created_at);

create table if not exists public.push_state (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
alter table public.push_state enable row level security;

revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.push_state from anon, authenticated;
