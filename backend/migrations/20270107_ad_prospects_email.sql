-- Adresse e-mail à laquelle écrire à l'entreprise (onglet « Prospection » de l'admin).
-- Mêmes accès que la table : serveur seulement. Idempotent.
-- Retour en arrière : alter table public.ad_prospects drop column if exists email_adresse;
-- (contact_professionnel reste intact ; seules les adresses saisies ensuite seraient perdues)

alter table public.ad_prospects
  add column if not exists email_adresse text;

-- Reprend la première adresse du contact déjà noté, sans toucher aux fiches déjà remplies.
-- Même format que EMAIL_PATTERN dans services/prospects.js.
with trouvees as (
  select id, substring(contact_professionnel from
    '(?<![\w.%+-])[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}') as adresse
  from public.ad_prospects
  where email_adresse is null
)
update public.ad_prospects p
set email_adresse = t.adresse
from trouvees t
where p.id = t.id and p.email_adresse is null and length(t.adresse) <= 254;
