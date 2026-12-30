-- Dossier de financement mis au format de chaque financeur.
-- À appliquer AVANT la mise en ligne du code. Idempotent.

-- Ce que le financeur veut voir : rubriques, paramètres, pièces, apport et durée acceptés.
ALTER TABLE public.financing_partners
  ADD COLUMN IF NOT EXISTS dossier_format jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Format appliqué au moment de l'envoi, et accord du porteur pour ses pièces personnelles.
ALTER TABLE public.financing_referrals
  ADD COLUMN IF NOT EXISTS dossier_format jsonb,
  ADD COLUMN IF NOT EXISTS share_identity boolean NOT NULL DEFAULT false;

-- Réponses du porteur aux paramètres demandés, réutilisées d'un financeur à l'autre.
-- Table avec user_id : la suppression de compte l'efface sans autre réglage.
CREATE TABLE IF NOT EXISTS public.financing_answers (
  project_id uuid PRIMARY KEY REFERENCES public.saved_projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.financing_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financing_answers FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.financing_answers TO service_role;

-- Un financeur peut demander d'autres pièces que les sept d'origine.
ALTER TABLE public.due_diligence_documents DROP CONSTRAINT IF EXISTS due_diligence_documents_doc_type_check;
ALTER TABLE public.due_diligence_documents ADD CONSTRAINT due_diligence_documents_doc_type_check
  CHECK (doc_type ~ '^[a-z0-9_]{2,40}$');

NOTIFY pgrst, 'reload schema';
