-- Un CV peut exister sans projet : page /cv ouverte à tous les inscrits.
-- Les accès ne changent pas (RLS : chacun ses propres documents). Idempotent.

ALTER TABLE public.project_documents ALTER COLUMN project_id DROP NOT NULL;

-- L'historique d'un projet ne concerne que les documents rattachés à un projet.
DROP TRIGGER IF EXISTS trigger_document_timeline ON public.project_documents;
CREATE TRIGGER trigger_document_timeline AFTER INSERT ON public.project_documents
  FOR EACH ROW WHEN (NEW.project_id IS NOT NULL) EXECUTE FUNCTION public.add_to_timeline();
