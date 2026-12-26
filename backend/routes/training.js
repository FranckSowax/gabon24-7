const express = require('express');
const router = express.Router();

// SECURITE: un :user_id d'URL doit être celui du jeton (sauf admin).
// L'authentification est imposée au montage dans server.js (requireOwnUser).
const { ownUserParam } = require('../middleware/auth');
router.param('user_id', ownUserParam);

const supabaseService = require('../supabase-config');
const geminiService = require('../services/gemini-service');
const { trackAIUsage } = require('../utils/track-ai-usage');
const aiConfigService = require('../services/ai-config-service');
const { validateBody } = require('../middleware/validation');
const { z } = require('zod');
const { projectParam, getProjectAccess } = require('../middleware/project-access');

router.param('project_id', projectParam);

// Une formation est lisible par son auteur et par les personnes du projet associé.
// Les identifiants « temp_ » n'existent pas en base : leur contenu vient du navigateur.
router.param('training_id', async (req, res, next, trainingId) => {
  if (String(trainingId).startsWith('temp_') || req.user?.isAdmin) return next();
  try {
    const { data: training } = await supabaseService.supabase
      .from('ai_trainings')
      .select('user_id, project_id')
      .eq('id', trainingId)
      .maybeSingle();
    // Autre table (`trainings`) ou identifiant inconnu : le gestionnaire répond lui-même
    if (!training) return next();
    if (training.user_id === req.user.id) return next();
    if (training.project_id && (await getProjectAccess(training.project_id, req.user.id)).role) return next();
    return res.status(403).json({ success: false, error: 'Accès refusé à cette formation' });
  } catch (error) {
    console.error('❌ Contrôle d\'accès formation:', error.message);
    return res.status(500).json({ success: false, error: 'Erreur de vérification d\'accès' });
  }
});

// ==================== SCHÉMAS DE VALIDATION (.passthrough) ====================
const generateTrainingSchema = z.object({
  userId: z.string().uuid().optional().nullable(),
  articleId: z.string().max(200).optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
}).passthrough();

const generateModuleSchema = z.object({
  moduleId: z.union([z.string().max(200), z.number()]).optional().nullable(),
}).passthrough();

const trainingProgressSchema = z.object({
  userId: z.string().uuid('userId invalide'),
  currentModuleIndex: z.coerce.number().int().nonnegative().optional(),
  projectId: z.string().uuid().optional().nullable(),
}).passthrough();

// Service Gemini 3 Pro centralisé
// Rapide et économique

// Fonction pour générer le prompt de formation
function generateTrainingPrompt(userAnalysis = {}, article = {}, sectorResults = {}) {
  const selProps = Array.isArray(sectorResults.selectedPropositions) && sectorResults.selectedPropositions.length > 0
    ? sectorResults.selectedPropositions
    : (sectorResults.propositions || []);

  const title = article?.title || "Projet";
  const offer = Array.isArray(selProps) && selProps.length ? selProps.join(', ') : (sectorResults.offer || sectorResults.title || sectorResults?.nom || "");
  const audience = sectorResults.targetAudience || sectorResults.client_cible || '';
  const revenueModel = sectorResults.revenueModel || sectorResults.modele_revenu || '';
  const localInsights = sectorResults.localInsights || '';

  const budget = userAnalysis.budget || userAnalysis.budget_principal || userAnalysis.budgetRange || '';
  const currentSkills = userAnalysis.currentSkills || userAnalysis.competences_actuelles || '';
  const launchDeadline = userAnalysis.launchDeadline || userAnalysis.delai_lancement || '';
  const weeklyAvailability = userAnalysis.weeklyAvailability || userAnalysis.disponibilite_apprenant_optionnelle || '';

  return `Act like un concepteur pédagogique et chef de projet go-to-market (focus Gabon), spécialisé en lancements rapides.

OBJECTIF
Générer un sommaire court et exhaustif des compétences à acquérir pour lancer une proposition de business donnée, avec des durées de formation directement dérivées de la variable délai_lancement fournie par l'utilisateur.

ENTRÉES
<PROPOSITION>
titre=${title}
offre=${offer}
client_cible=${audience}
modele_revenu=${revenueModel}
</PROPOSITION>

<CONTRAINTES_USER>
budget=${budget}
competences_actuelles=${currentSkills}
delai_lancement=${launchDeadline}
disponibilite_apprenant_optionnelle=${weeklyAvailability || 'Non spécifié'}
</CONTRAINTES_USER>

<CONTEXTE_GABON_OPTIONNEL>
points_locaux=${localInsights}
</CONTEXTE_GABON_OPTIONNEL>

ÉTAPES
1) Identifier le secteur et la complexité du projet.
2) Lister les compétences indispensables au lancement (8–12 max).
3) Croiser avec budget, compétences_actuelles et contexte gabonais.
4) Prioriser chaque compétence (Haute/Moyenne/Basse) + niveau requis (Débutant/Intermédiaire).
5) Calculer une durée indicative par compétence (heures/jours) proportionnelle à la priorité et à l'écart de compétence.
   • Contraintes: la somme des durées de formation doit entrer dans le delai_lancement et conserver une marge pour l'exécution.
6) Ajuster selon disponibilite_apprenant_optionnelle si fournie.
7) S'il manque des infos, formuler "Hypothèse: …".

FORMAT DE SORTIE (JSON strict)
{
  "title": "Sommaire des compétences — [Nom du projet]",
  "modules": [
    {
      "id": 1,
      "competence": "Nom compétence",
      "objective": "objectif opérationnel concret",
      "priority": "Haute|Moyenne|Basse",
      "level": "Débutant|Intermédiaire",
      "duration": "X heures" ou "X jours",
      "duration_numeric": nombre_heures
    }
  ],
  "total_formation": "X heures total",
  "execution_margin": "Y jours conservés pour exécution",
  "gabon_specifics": "Points spécifiques au contexte gabonais"
}

RÈGLES DE STYLE
• Français clair, pédagogique, friendly & pro.
• Couvre "jour 0–90".
• Priorisation et durées cohérentes avec delai_lancement, budget et compétences_actuelles.
• Ancrage Gabon explicite quand pertinent.

Take a deep breath and work on this problem step-by-step.`;
}

function extractJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try { return JSON.parse(match[0]); } catch (_) {}
    }
  }
  return null;
}

function calculatePricing(modules = []) {
  // 💰 PRICING FIXE - 150 crédits formation complète, 20 crédits par module
  const PRICING = {
    training_costs: {
      module_unit: 20,       // 20 crédits par module individuel
      full_training: 150     // 150 crédits pour la formation complète
    }
  };
  const moduleCount = Array.isArray(modules) ? modules.length : 0;
  const modulesIndividualPrice = moduleCount * PRICING.training_costs.module_unit;

  // Prix fixe de 150 crédits pour la formation complète (économie si achat complet)
  const fullPrice = PRICING.training_costs.full_training;
  const savings = modulesIndividualPrice - fullPrice;

  return {
    per_module: PRICING.training_costs.module_unit,        // 20 crédits/module
    total_modules: modulesIndividualPrice,                 // Prix si achat module par module
    full_training: fullPrice,                              // 150 crédits (prix fixe)
    savings: savings > 0 ? savings : 0                     // Économie possible
  };
}

// POST /api/training/generate - Générer une formation sur mesure avec Replicate nano-gpt
router.post('/generate', validateBody(generateTrainingSchema), async (req, res) => {
  try {
    const { userAnalysis = {}, article = {}, sectorResults = {}, userId = null, articleId = null, projectId = null } = req.body || {};

    console.log('🎓 Génération formation pour:', sectorResults?.selectedPropositions?.[0] || article?.title);

    // ⚠️ CREDITS DÉSACTIVÉS PENDANT LE DÉVELOPPEMENT
    const CREDITS_ENABLED = false;

    const prompt = generateTrainingPrompt(userAnalysis, article, sectorResults);

    console.log('📡 Appel Gemini 3 Pro...');

    // Modèle configurable via ai-config-service (custom_training)
    const trainingModel = (await aiConfigService.getModel('custom_training')) || 'gemini-3-pro';
    let parsed;
    try {
      // Mode JSON strict
      parsed = await geminiService.generateJSON(prompt, {
        systemPrompt: 'Tu es un expert en ingénierie pédagogique. Réponds UNIQUEMENT avec le JSON demandé, sans texte avant ni après.',
        temperature: 0.7,
        model: trainingModel,
      });

      console.log(`✅ Formation générée (${trainingModel})`);
    } catch (geminiError) {
      console.error('❌ Erreur Gemini:', geminiError);
      return res.status(502).json({ 
        success: false,
        error: 'Erreur Gemini API',
        message: geminiError.message
      });
    }

    if (!parsed || !parsed.modules) {
      console.error('❌ Format de réponse AI invalide');
      return res.status(502).json({ 
        success: false,
        error: 'Format de réponse AI invalide', 
        raw: JSON.stringify(parsed)
      });
    }

    const pricing = calculatePricing(parsed.modules);
    const moduleCount = Array.isArray(parsed.modules) ? parsed.modules.length : 0;
    const baseTitle = (Array.isArray(sectorResults?.selectedPropositions) && sectorResults.selectedPropositions[0])
      || article?.title
      || 'Projet';

    const deadlineRaw = userAnalysis?.launchDeadline || userAnalysis?.delai_lancement || '';
    const prettyDeadline = ({
      '1_mois': '1 mois',
      '3_mois': '3 mois',
      '6_mois': '6 mois',
      '1_an': '1 an'
    })[deadlineRaw] || (deadlineRaw || '').replace(/_/g, ' ');
    const titleSuffix = prettyDeadline ? ` (${moduleCount} modules • délai ${prettyDeadline})` : ` (${moduleCount} modules)`;
    const finalTitle = `Sommaire de la formation — ${baseTitle}${titleSuffix}`;

    const payload = {
      success: true,
      training: {
        title: finalTitle,
        modules: parsed.modules,
        total_duration: parsed.total_formation || null,
        execution_margin: parsed.execution_margin || null,
        gabon_specifics: parsed.gabon_specifics || null,
        pricing
      }
    };

    console.log('✅ Formation générée:', moduleCount, 'modules');

    // Track AI usage
    await trackAIUsage({
      userId: userId || null,
      serviceName: 'training-generate',
      description: `Formation: ${baseTitle} (${moduleCount} modules)`,
      creditsUsed: 150,
      model: trainingModel,
      metadata: { moduleCount, articleId, projectId }
    });

    // Persister dans Supabase
    let savedTrainingId = null;
    
    try {
      const insertBody = {
        user_id: userId || null,
        project_id: projectId || null,  // 🔗 Lien direct au projet
        article_id: articleId || null,
        user_analysis: userAnalysis || {},
        article_context: {
          title: article?.title || null,
          summary: article?.summary || null,
          source: article?.source || null,
          url: article?.url || null
        },
        sector_results: sectorResults || {},
        training_title: payload.training.title,
        modules: payload.training.modules,
        total_duration: payload.training.total_duration,
        execution_margin: payload.training.execution_margin,
        price_per_module: payload.training.pricing?.per_module ?? null,
        price_total: payload.training.pricing?.full_training ?? null,
        status: 'generated'
      };
      
      console.log('💾 Sauvegarde formation dans Supabase...');
      
      const { data: row, error: insErr } = await supabaseService.supabase
        .from('ai_trainings')
        .insert(insertBody)
        .select('id')
        .single();
      
      if (insErr) {
        console.error('❌ Erreur sauvegarde Supabase:', insErr.message);
      } else if (row?.id) {
        savedTrainingId = row.id;
        console.log('✅ Formation sauvegardée, ID:', savedTrainingId);
        
        // 🔔 NOTIFICATION EN TEMPS RÉEL
        try {
          const notificationHelper = require('../utils/notificationHelper');
          await notificationHelper.notifyTrainingGenerated(
            userId,
            projectId,
            savedTrainingId,
            finalTitle
          );
          console.log('✅ Notification formation envoyée');
        } catch (notifError) {
          console.warn('⚠️ Erreur notification:', notifError.message);
        }
      }
    } catch (persistErr) {
      console.error('❌ Exception sauvegarde formation:', persistErr);
    }
    
    // TOUJOURS retourner un trainingId (soit depuis DB, soit généré temporairement)
    if (savedTrainingId) {
      payload.trainingId = savedTrainingId;
    } else {
      // Si la sauvegarde échoue, générer un ID temporaire unique
      const tempId = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      payload.trainingId = tempId;
      console.warn('⚠️ Utilisation ID temporaire:', tempId);
    }

    res.json(payload);

  } catch (error) {
    console.error('❌ Erreur generate training:', error);
    res.status(500).json({ 
      success: false,
      error: 'Erreur interne du serveur',
      message: error.message
    });
  }
});

// GET /api/training/:training_id - Récupérer le sommaire d'une formation
router.get('/:training_id', async (req, res) => {
  try {
    const { training_id } = req.params;

    console.log('📖 Récupération formation ID:', training_id);

    // Récupérer la formation depuis Supabase
    const { data: training, error } = await supabaseService.supabase
      .from('ai_trainings')
      .select('*')
      .eq('id', training_id)
      .single();

    if (error || !training) {
      console.error('❌ Formation non trouvée:', error?.message);
      return res.status(404).json({
        success: false,
        error: 'Formation non trouvée'
      });
    }

    console.log('✅ Formation trouvée:', training.training_title);

    // Retourner uniquement le sommaire (pas le contenu détaillé)
    const response = {
      success: true,
      training: {
        id: training.id,
        title: training.training_title,
        modules: training.modules || [],
        total_duration: training.total_duration,
        execution_margin: training.execution_margin,
        gabon_specifics: training.gabon_specifics,
        pricing: {
          per_module: training.price_per_module,
          full_training: training.price_total
        },
        user_analysis: training.user_analysis,
        article_context: training.article_context,
        sector_results: training.sector_results
      }
    };

    res.json(response);

  } catch (error) {
    console.error('❌ Erreur get training:', error);
    res.status(500).json({
      success: false,
      error: 'Erreur interne du serveur',
      message: error.message
    });
  }
});

// POST /api/training/:training_id/generate-module - Générer le contenu détaillé d'un module
router.post('/:training_id/generate-module', validateBody(generateModuleSchema), async (req, res) => {
  // Timeout de sécurité pour éviter les 502 Railway
  const timeoutMs = 55000; // 55 secondes (Railway timeout = 60s)
  let timeoutReached = false;

  const timeout = setTimeout(() => {
    timeoutReached = true;
    if (!res.headersSent) {
      console.error('⏱️ Timeout génération module atteint (55s)');
      return res.status(504).json({
        success: false,
        error: 'Timeout de génération',
        message: 'La génération a pris trop de temps. Veuillez réessayer.'
      });
    }
  }, timeoutMs);

  try {
    const { training_id } = req.params;
    const { moduleId, trainingData } = req.body;

    console.log(`🎓 Génération module ${moduleId} pour formation ${training_id}`);

    let training = null;

    // Si l'ID est temporaire, utiliser les données fournies dans le body
    if (training_id.startsWith('temp_') && trainingData) {
      console.log('💾 Utilisation données formation depuis body (ID temporaire)');
      training = {
        training_title: trainingData.title,
        modules: trainingData.modules,
        article_context: {},
        user_analysis: {},
        sector_results: {}
      };
    } else {
      // Sinon, récupérer depuis la DB
      const { data, error } = await supabaseService.supabase
        .from('ai_trainings')
        .select('*')
        .eq('id', training_id)
        .single();

      if (error || !data) {
        clearTimeout(timeout);
        return res.status(404).json({
          success: false,
          error: 'Formation non trouvée'
        });
      }
      training = data;
    }

    // Trouver le module dans le sommaire
    const module = training.modules?.find(m => m.id === moduleId);
    if (!module) {
      clearTimeout(timeout);
      return res.status(404).json({
        success: false,
        error: 'Module non trouvé'
      });
    }

    // Construire le prompt pour générer le contenu détaillé du module
    const prompt = `Tu es un expert en formation professionnelle et pédagogie.

CONTEXTE DE LA FORMATION
Titre: ${training.training_title}
Projet: ${training.article_context?.title || 'Non spécifié'}
Public cible: ${training.sector_results?.targetAudience || training.sector_results?.client_cible || 'Entrepreneurs'}
Budget: ${training.user_analysis?.budget || 'Non spécifié'}
Délai: ${training.user_analysis?.launchDeadline || training.user_analysis?.delai_lancement || 'Non spécifié'}

MODULE À DÉVELOPPER
Compétence: ${module.competence}
Objectif: ${module.objective}
Priorité: ${module.priority}
Niveau: ${module.level}
Durée: ${module.duration}

MISSION
Génère un contenu de formation COMPLET et ACTIONNABLE pour ce module, adapté au contexte gabonais.

STRUCTURE ATTENDUE (JSON strict):
{
  "module_title": "${module.competence}",
  "introduction": "Paragraphe d'introduction engageant (2-3 phrases)",
  "learning_objectives": [
    "Objectif 1 mesurable",
    "Objectif 2 mesurable",
    "Objectif 3 mesurable"
  ],
  "content_sections": [
    {
      "section_title": "Titre de section",
      "content": "Contenu détaillé avec explications, exemples concrets adaptés au Gabon",
      "key_points": ["Point clé 1", "Point clé 2", "Point clé 3"]
    }
  ],
  "practical_exercises": [
    {
      "title": "Titre exercice",
      "description": "Description détaillée",
      "duration": "X minutes",
      "deliverable": "Ce que l'apprenant doit produire"
    }
  ],
  "resources": [
    {
      "type": "article|video|tool|template",
      "title": "Titre ressource",
      "description": "Description courte",
      "url": "URL si disponible (sinon null)"
    }
  ],
  "gabon_context": "Adaptations et spécificités pour le contexte gabonais",
  "success_criteria": [
    "Critère de réussite 1",
    "Critère de réussite 2"
  ],
  "next_steps": "Ce que l'apprenant doit faire après ce module"
}

RÈGLES
• Contenu en français, clair et actionnable
• Exemples concrets adaptés au Gabon (marchés locaux, réglementations, culture)
• Exercices pratiques réalisables immédiatement
• Ressources accessibles et pertinentes
• Ton professionnel mais friendly
• Focus sur l'application pratique

Take a deep breath and work on this problem step-by-step.`;

    // Modèle configurable via ai-config-service (custom_training)
    let parsed;
    const modelUsed = (await aiConfigService.getModel('custom_training')) || 'gemini-3-pro';

    try {
      console.log(`📡 Génération module (${modelUsed})...`);

      parsed = await geminiService.generateJSON(prompt, {
        systemPrompt: 'Tu es un expert en formation professionnelle. Génère un contenu pédagogique structuré en JSON valide.',
        temperature: 0.7,
        model: modelUsed,
      });

      console.log('✅ Module: génération réussie');
      
    } catch (geminiError) {
      clearTimeout(timeout);
      console.error('❌ Erreur Gemini:', geminiError.message);
      return res.status(502).json({
        success: false,
        error: 'Erreur Gemini API',
        details: geminiError.message
      });
    }

    if (!parsed || !parsed.content_sections) {
      clearTimeout(timeout);
      console.error('❌ Format de réponse AI invalide');
      console.error('🔧 Objet parsé:', JSON.stringify(parsed, null, 2));

      return res.status(502).json({
        success: false,
        error: 'Format de réponse AI invalide',
        message: 'Le modèle AI n\'a pas retourné le format JSON attendu',
        debug: {
          parsed: parsed
        }
      });
    }

    console.log('✅ Module généré:', parsed.module_title);

    // Track AI usage
    await trackAIUsage({
      userId: req.body?.userId || null,
      serviceName: 'training-generate-module',
      description: `Module formation: ${module.competence}`,
      creditsUsed: 20,
      model: modelUsed,
      metadata: { trainingId: training_id, moduleId }
    });

    // Clear le timeout
    clearTimeout(timeout);

    if (timeoutReached) return; // Ne pas répondre si timeout déjà atteint

    res.json({
      success: true,
      module: {
        id: moduleId,
        ...module,
        detailed_content: parsed
      }
    });

  } catch (error) {
    clearTimeout(timeout);

    if (timeoutReached) return; // Ne pas répondre si timeout déjà atteint

    console.error('❌ Erreur generate module:', error);
    res.status(500).json({
      success: false,
      error: 'Erreur interne du serveur',
      message: error.message
    });
  }
});

// ==================== ROUTES DE PROGRESSION ====================

// POST /api/training/:training_id/progress - Sauvegarder la progression
router.post('/:training_id/progress', validateBody(trainingProgressSchema), async (req, res) => {
  try {
    const { training_id } = req.params;
    const {
      userId,
      currentModuleIndex,
      completedModules = [],
      generatedModules = {},
      projectId = null
    } = req.body;

    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId requis' });
    }

    console.log(`💾 Sauvegarde progression formation ${training_id} pour user ${userId}`);

    // Calculer le pourcentage de progression
    const totalModules = Object.keys(generatedModules).length || completedModules.length || 1;
    const progress = Math.round((completedModules.length / totalModules) * 100);

    // Vérifier si une entrée existe déjà
    const { data: existing, error: existingError } = await supabaseService.supabase
      .from('training_progress')
      .select('id')
      .eq('training_id', training_id)
      .eq('user_id', userId)
      .single();

    // Gérer le cas où la table n'existe pas
    if (existingError && (existingError.code === '42P01' || existingError.message?.includes('does not exist'))) {
      console.warn('⚠️ Table training_progress non trouvée - migration nécessaire');
      return res.json({
        success: true,
        progress: null,
        message: 'Table training_progress non disponible'
      });
    }

    const progressData = {
      training_id,
      user_id: userId,
      project_id: projectId,
      current_module_index: currentModuleIndex,
      completed_modules: completedModules,
      generated_modules: generatedModules,
      progress_percentage: progress,
      last_accessed_at: new Date().toISOString()
    };

    let result;
    if (existing) {
      // Mettre à jour
      const { data, error } = await supabaseService.supabase
        .from('training_progress')
        .update(progressData)
        .eq('id', existing.id)
        .select()
        .single();

      if (error) throw error;
      result = data;
    } else {
      // Créer
      const { data, error } = await supabaseService.supabase
        .from('training_progress')
        .insert(progressData)
        .select()
        .single();

      if (error) throw error;
      result = data;
    }

    console.log(`✅ Progression sauvegardée: ${progress}% (module ${currentModuleIndex + 1})`);

    res.json({
      success: true,
      progress: result
    });

  } catch (error) {
    console.error('❌ Erreur sauvegarde progression:', error);
    // Retourner succès avec null pour ne pas bloquer le frontend
    res.json({
      success: true,
      progress: null,
      error: error.message
    });
  }
});

// GET /api/training/:training_id/progress/:user_id - Récupérer la progression
router.get('/:training_id/progress/:user_id', async (req, res) => {
  try {
    const { training_id, user_id } = req.params;

    console.log(`📖 Récupération progression formation ${training_id} pour user ${user_id}`);

    const { data, error } = await supabaseService.supabase
      .from('training_progress')
      .select('*')
      .eq('training_id', training_id)
      .eq('user_id', user_id)
      .single();

    // Gérer le cas où la table n'existe pas
    if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
      console.warn('⚠️ Table training_progress non trouvée');
      return res.json({
        success: true,
        progress: null,
        message: 'Table training_progress non disponible'
      });
    }

    if (error && error.code !== 'PGRST116') {
      throw error;
    }

    if (!data) {
      return res.json({
        success: true,
        progress: null,
        message: 'Aucune progression trouvée'
      });
    }

    console.log(`✅ Progression trouvée: ${data.progress_percentage}%`);

    res.json({
      success: true,
      progress: data
    });

  } catch (error) {
    console.error('❌ Erreur récupération progression:', error);
    // Retourner succès avec null pour ne pas bloquer le frontend
    res.json({
      success: true,
      progress: null,
      error: error.message
    });
  }
});

// GET /api/training/user/:user_id/all - Récupérer toutes les formations d'un utilisateur
router.get('/user/:user_id/all', async (req, res) => {
  try {
    const { user_id } = req.params;

    console.log(`📚 Récupération formations pour user ${user_id}`);

    // Récupérer les formations depuis ai_trainings avec leur progression
    const { data: trainings, error: trainingsError } = await supabaseService.supabase
      .from('ai_trainings')
      .select('*')
      .eq('user_id', user_id)
      .order('created_at', { ascending: false });

    if (trainingsError) throw trainingsError;

    // Récupérer la progression pour chaque formation
    const { data: progressData, error: progressError } = await supabaseService.supabase
      .from('training_progress')
      .select('*')
      .eq('user_id', user_id);

    if (progressError && progressError.code !== 'PGRST116') {
      console.warn('⚠️ Erreur récupération progression:', progressError);
    }

    // Combiner les données
    const trainingsWithProgress = (trainings || []).map(training => {
      const progress = (progressData || []).find(p => p.training_id === training.id);
      return {
        ...training,
        progress: progress || null
      };
    });

    console.log(`✅ ${trainingsWithProgress.length} formations trouvées`);

    res.json({
      success: true,
      trainings: trainingsWithProgress
    });

  } catch (error) {
    console.error('❌ Erreur récupération formations:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// GET /api/training/project/:project_id - Récupérer les formations liées à un projet
router.get('/project/:project_id', async (req, res) => {
  try {
    const { project_id } = req.params;

    console.log(`📚 Récupération formations pour projet ${project_id}`);

    // 1. Chercher directement dans ai_trainings par project_id
    const { data: directTrainings, error: directError } = await supabaseService.supabase
      .from('ai_trainings')
      .select('*')
      .eq('project_id', project_id)
      .order('created_at', { ascending: false });

    if (directError && directError.code !== 'PGRST116') {
      console.warn('⚠️ Erreur recherche directe ai_trainings:', directError.message);
    }

    // 2. Chercher aussi dans training_progress par project_id (pour les progressions)
    const { data: progressData, error: progressError } = await supabaseService.supabase
      .from('training_progress')
      .select('*')
      .eq('project_id', project_id)
      .order('last_accessed_at', { ascending: false });

    if (progressError && progressError.code !== 'PGRST116') {
      console.warn('⚠️ Erreur recherche training_progress:', progressError.message);
    }

    // 3. Combiner les résultats (éviter les doublons)
    const trainingsMap = new Map();

    // Ajouter les formations directes
    for (const training of (directTrainings || [])) {
      // Trouver la progression correspondante
      const progress = (progressData || []).find(p => p.training_id === training.id);
      trainingsMap.set(training.id, {
        ...training,
        progress: progress || null
      });
    }

    // Ajouter les formations depuis training_progress (si pas déjà présentes)
    for (const progress of (progressData || [])) {
      if (!trainingsMap.has(progress.training_id)) {
        // Récupérer les détails de la formation
        const { data: training } = await supabaseService.supabase
          .from('ai_trainings')
          .select('*')
          .eq('id', progress.training_id)
          .single();

        if (training) {
          trainingsMap.set(training.id, {
            ...training,
            progress
          });
        }
      }
    }

    const trainingsWithProgress = Array.from(trainingsMap.values());
    console.log(`✅ ${trainingsWithProgress.length} formations trouvées pour le projet`);

    res.json({
      success: true,
      trainings: trainingsWithProgress
    });

  } catch (error) {
    console.error('❌ Erreur récupération formations projet:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
