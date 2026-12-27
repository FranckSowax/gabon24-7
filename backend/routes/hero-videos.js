/**
 * 🎬 Hero Videos — section vidéos d'accueil (21:9, autoplay en boucle)
 * Upload mp4 + compression serveur (ffmpeg, qualité conservée) + CRUD admin.
 */
const express = require('express');
const multer = require('multer');
const os = require('os');
const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const supabaseService = require('../supabase-config');
const { requireAdmin } = require('../middleware/auth');
const {
  splitRecapVideos,
  isRecapVideo,
  buildRecapTitle,
  normalizeRecapHeadlines,
} = require('../services/recap-video');
const { markRecapReady } = require('../services/recap-notification');
const { requireRecapAgent, recapAgentLimiter } = require('../middleware/recap-agent');

if (ffmpegPath) ffmpeg.setFfmpegPath(ffmpegPath);

const router = express.Router();
const { supabase } = supabaseService;
const BUCKET = 'hero-videos';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
});

// Compresse une vidéo (H.264, qualité conservée, max 1920px de large, faststart, sans audio)
function compressVideo(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .outputOptions([
        '-c:v', 'libx264',
        '-crf', '24',
        '-preset', 'medium',
        '-vf', "scale='min(1920,iw)':-2",
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        '-c:a', 'aac', // audio conservé (lecture possible au clic son)
        '-b:a', '128k',
      ])
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .save(outputPath);
  });
}

// ---------- PUBLIC : vidéos actives ----------
const PUBLIC_COLUMNS = 'id, title, description, cta_label, cta_url, video_url, order_index, created_at';

async function loadActiveVideos() {
  const { data, error } = await supabase
    .from('hero_videos')
    .select(PUBLIC_COLUMNS)
    .eq('is_active', true)
    .order('order_index', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

// Section d'accueil : vidéos publicitaires et de présentation. Le récap
// d'actualité n'y figure plus (il a son module : voir /recap ci-dessous).
router.get('/active', async (req, res) => {
  try {
    const { heroVideos } = splitRecapVideos(await loadActiveVideos());
    res.json({ success: true, videos: heroVideos });
  } catch (error) {
    console.error('❌ hero-videos/active:', error);
    res.status(500).json({ success: false, error: 'Erreur serveur', videos: [] });
  }
});

// Récap vidéo de l'actualité : le plus récent, ou null s'il n'y en a pas ou
// s'il date de plus de trois jours (le module se masque alors).
router.get('/recap', async (req, res) => {
  try {
    const { recap } = splitRecapVideos(await loadActiveVideos());
    res.json({ success: true, video: recap });
  } catch (error) {
    console.error('❌ hero-videos/recap:', error);
    res.status(500).json({ success: false, error: 'Erreur serveur', video: null });
  }
});

// ---------- PUBLIC : tracking impressions / clics CTA ----------
router.post('/:id/view', async (req, res) => {
  try {
    await supabase.rpc('increment_hero_video_stat', { p_id: req.params.id, p_field: 'view' });
    res.json({ success: true });
  } catch { res.json({ success: false }); }
});

router.post('/:id/click', async (req, res) => {
  try {
    await supabase.rpc('increment_hero_video_stat', { p_id: req.params.id, p_field: 'click' });
    res.json({ success: true });
  } catch { res.json({ success: false }); }
});

// ---------- ADMIN : réordonner (drag & drop) ----------
router.put('/reorder', requireAdmin, async (req, res) => {
  try {
    const { ids } = req.body; // tableau d'ids dans le nouvel ordre
    if (!Array.isArray(ids)) {
      return res.status(400).json({ success: false, error: 'ids[] requis' });
    }
    await Promise.all(ids.map((id, i) =>
      supabase.from('hero_videos').update({ order_index: i, updated_at: new Date().toISOString() }).eq('id', id)
    ));
    res.json({ success: true });
  } catch (error) {
    console.error('❌ hero-videos reorder:', error);
    res.status(500).json({ success: false, error: 'Erreur réordonnancement' });
  }
});

// ---------- ADMIN : liste complète ----------
router.get('/', requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('hero_videos')
      .select('*')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    res.json({ success: true, videos: data || [] });
  } catch (error) {
    console.error('❌ hero-videos list:', error);
    res.status(500).json({ success: false, error: 'Erreur serveur' });
  }
});

// Compresse le fichier reçu puis le dépose dans l'espace de stockage.
// Renvoie son adresse publique. `tmpFiles` reçoit les fichiers temporaires à
// supprimer par l'appelant, que le traitement réussisse ou non.
async function compressAndStore(file, tmpFiles) {
  const stamp = Date.now();
  const inputPath = path.join(os.tmpdir(), `hero-in-${stamp}.mp4`);
  const outputPath = path.join(os.tmpdir(), `hero-out-${stamp}.mp4`);
  tmpFiles.push(inputPath, outputPath);

  fs.writeFileSync(inputPath, file.buffer);

  // Compression (qualité conservée)
  console.log(`🎬 Compression vidéo hero (${(file.size / 1024 / 1024).toFixed(1)} Mo)…`);
  await compressVideo(inputPath, outputPath);
  const compressed = fs.readFileSync(outputPath);
  console.log(`✅ Compressé → ${(compressed.length / 1024 / 1024).toFixed(1)} Mo`);

  const fileName = `hero-${stamp}.mp4`;
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(fileName, compressed, { contentType: 'video/mp4', upsert: false });
  if (upErr) throw new Error(`Upload échoué: ${upErr.message}`);

  const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(fileName);
  return urlData.publicUrl;
}

// ---------- AGENT : dépôt du récap vidéo quotidien ----------
// Route réservée à l'agent (en-tête X-Agent-Key = RECAP_AGENT_KEY). La clé est
// vérifiée AVANT la réception du fichier : sans elle, rien n'est chargé en mémoire.
// Le serveur fixe lui-même le titre, le lien et l'ordre, puis désactive les
// récaps précédents : l'agent n'envoie que la vidéo et les titres du jour.
// Champ facultatif `approuvee=oui` : édition approuvée par la direction, à
// annoncer par notification (voir services/recap-notification.js).
const RECAP_CTA_LABEL = 'Lire l\'actualité';
const RECAP_CTA_URL = 'https://gaboninsight.com/';

router.post('/recap', recapAgentLimiter, requireRecapAgent, upload.single('video'), async (req, res) => {
  const tmpFiles = [];
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Fichier vidéo manquant (champ « video »)' });
    }
    if (!/^video\/(mp4|quicktime)$/i.test(req.file.mimetype || '')) {
      return res.status(400).json({ success: false, error: 'Format non pris en charge : un fichier .mp4 est attendu' });
    }

    const description = normalizeRecapHeadlines(req.body.headlines !== undefined ? req.body.headlines : req.body.description);
    if (!description) {
      return res.status(400).json({ success: false, error: 'Titres du jour manquants (champ « headlines »)' });
    }

    const videoUrl = await compressAndStore(req.file, tmpFiles);

    const { data: row, error: insErr } = await supabase
      .from('hero_videos')
      .insert({
        title: buildRecapTitle(),
        description,
        cta_label: RECAP_CTA_LABEL,
        cta_url: RECAP_CTA_URL,
        video_url: videoUrl,
        order_index: 0,
        is_active: true,
      })
      .select()
      .single();
    if (insErr) throw insErr;

    // Un seul récap actif : les précédents sont désactivés (jamais supprimés,
    // et jamais une vidéo publicitaire). Un échec ici n'annule pas le dépôt.
    let replaced = 0;
    try {
      const previous = (await loadActiveVideos()).filter((video) => isRecapVideo(video) && video.id !== row.id);
      if (previous.length > 0) {
        const { error: offErr } = await supabase
          .from('hero_videos')
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .in('id', previous.map((video) => video.id));
        if (offErr) throw offErr;
        replaced = previous.length;
      }
    } catch (cleanupError) {
      console.error('⚠️ hero-videos/recap : anciens récaps non désactivés :', cleanupError.message);
    }

    // Un échec ici n'annule pas le dépôt : la vidéo est en ligne, sans notification.
    let announce = false;
    if (req.body.approuvee === 'oui') {
      try {
        await markRecapReady({ supabase, videoId: row.id });
        announce = true;
      } catch (markError) {
        console.error('⚠️ hero-videos/recap : notification non préparée :', markError.message);
      }
    }

    console.log(`🎬 Récap déposé par l'agent : ${row.title} (${replaced} ancien(s) désactivé(s))`);
    res.status(201).json({
      success: true,
      video: { id: row.id, title: row.title, description: row.description, video_url: row.video_url },
      replaced,
      announce,
    });
  } catch (error) {
    console.error('❌ hero-videos/recap (dépôt) :', error.message);
    res.status(500).json({ success: false, error: 'Dépôt du récap impossible' });
  } finally {
    tmpFiles.forEach((f) => { try { fs.unlinkSync(f); } catch {} });
  }
});

// ---------- ADMIN : upload + compression ----------
router.post('/', requireAdmin, upload.single('video'), async (req, res) => {
  const tmpFiles = [];
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Fichier vidéo manquant' });
    }
    const { title, description, cta_label, cta_url, order_index } = req.body;

    const videoUrl = await compressAndStore(req.file, tmpFiles);

    const { data: row, error: insErr } = await supabase
      .from('hero_videos')
      .insert({
        title: title || null,
        description: description || null,
        cta_label: cta_label || null,
        cta_url: cta_url || null,
        video_url: videoUrl,
        order_index: order_index ? parseInt(order_index, 10) : 0,
        is_active: true,
      })
      .select()
      .single();
    if (insErr) throw insErr;

    res.json({ success: true, video: row });
  } catch (error) {
    console.error('❌ hero-videos upload:', error);
    res.status(500).json({ success: false, error: error.message || 'Erreur upload' });
  } finally {
    tmpFiles.forEach((f) => { try { fs.unlinkSync(f); } catch {} });
  }
});

// ---------- ADMIN : mise à jour (titre, texte, CTA, ordre, actif) ----------
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, cta_label, cta_url, order_index, is_active } = req.body;
    const patch = { updated_at: new Date().toISOString() };
    if (title !== undefined) patch.title = title;
    if (description !== undefined) patch.description = description;
    if (cta_label !== undefined) patch.cta_label = cta_label;
    if (cta_url !== undefined) patch.cta_url = cta_url;
    if (order_index !== undefined) patch.order_index = parseInt(order_index, 10) || 0;
    if (is_active !== undefined) patch.is_active = !!is_active;

    const { data, error } = await supabase
      .from('hero_videos')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    res.json({ success: true, video: data });
  } catch (error) {
    console.error('❌ hero-videos update:', error);
    res.status(500).json({ success: false, error: 'Erreur mise à jour' });
  }
});

// ---------- ADMIN : suppression (ligne + fichier storage) ----------
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: row } = await supabase.from('hero_videos').select('video_url').eq('id', id).single();

    const { error } = await supabase.from('hero_videos').delete().eq('id', id);
    if (error) throw error;

    // Nettoyer le fichier du bucket (best-effort)
    if (row?.video_url) {
      const fileName = row.video_url.split(`/${BUCKET}/`).pop();
      if (fileName) { try { await supabase.storage.from(BUCKET).remove([fileName]); } catch {} }
    }
    res.json({ success: true });
  } catch (error) {
    console.error('❌ hero-videos delete:', error);
    res.status(500).json({ success: false, error: 'Erreur suppression' });
  }
});

// Fichier refusé par multer (trop lourd, champ inattendu) : réponse claire.
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({
      success: false,
      error: tooLarge ? 'Vidéo trop volumineuse (200 Mo maximum)' : 'Envoi de fichier invalide',
      code: err.code,
    });
  }
  return next(err);
});

module.exports = router;
