-- Une seule grille : le prix affiché est le prix débité.
INSERT INTO public.pricing_config (feature_key, feature_name, feature_description, credits_cost, ai_model, category, is_active) VALUES
  ('business_plan', 'Business Plan', 'Business plan en 10 sections, débitées une par une', 80, 'z-ai/glm-5.3-flash', 'business', true),
  ('action_plan', 'Plan d''Action', 'Feuille de route complète, aide à la rédaction incluse', 25, 'z-ai/glm-5.3-flash', 'business', true),
  ('skill_test', 'Test de Compétences', 'Questionnaire adapté au projet', 30, 'z-ai/glm-5.3-flash', 'training', true),
  ('custom_training', 'Formation Personnalisée', 'Formation complète, tous modules inclus', 50, 'z-ai/glm-5.3-flash', 'training', true),
  ('motivation_letter', 'Courrier professionnel', 'Courrier adapté au destinataire', 15, 'z-ai/glm-5.3-flash', 'business', true),
  ('generate_document', 'Document', 'Document ou nouvelle version d''un document', 5, 'z-ai/glm-5.3-flash', 'business', true),
  ('illustration_logo', 'Logo', 'Logo du projet', 25, 'meta/muse-image', 'business', true),
  ('illustration_flyer', 'Flyer', 'Flyer de présentation', 30, 'meta/muse-image', 'business', true),
  ('illustration_infographic', 'Infographie', 'Le projet en une image', 40, 'meta/muse-image', 'business', true),
  ('actu_resume', 'Résumé journalistique', 'Actu++', 20, 'z-ai/glm-5.3-flash', 'content', true),
  ('actu_synthese', 'Synthèse de recherche', 'Actu++', 30, 'z-ai/glm-5.3-flash', 'content', true),
  ('actu_fiche', 'Fiche d''actualités', 'Actu++', 30, 'z-ai/glm-5.3-flash', 'content', true)
ON CONFLICT (feature_key) DO UPDATE SET
  feature_name = EXCLUDED.feature_name,
  feature_description = EXCLUDED.feature_description,
  credits_cost = EXCLUDED.credits_cost,
  ai_model = EXCLUDED.ai_model,
  updated_at = now();
