/** GET /api/youtube — dernières vidéos de Gabon 24 (voir services/tv-journal.js). */
const express = require('express');
const { supabase } = require('../../supabase-config');
const { getLatestVideos } = require('../../services/tv-journal');

const router = express.Router();
const TTL_MS = 15 * 60 * 1000;
let memory = { at: 0, videos: null };
let inFlight = null;

// La base garde la dernière vidéo pour les pannes. Une vidéo plus récente que la
// dernière disponible a été retirée de YouTube : elle ne doit plus être proposée.
async function remember(latest) {
  const { error } = await supabase.from('youtube_cache').upsert({
    video_id: latest.id,
    title: latest.title,
    thumbnail: latest.thumbnail,
    url: latest.url,
    published_at: latest.publishedAt,
    duration: 'N/A',
    channel_name: 'Gabon 24',
    is_active: true,
  }, { onConflict: 'video_id' });
  if (error) throw error;
  const { error: staleError } = await supabase.from('youtube_cache')
    .update({ is_active: false }).gt('published_at', latest.publishedAt).eq('is_active', true);
  if (staleError) throw staleError;
}

async function refresh() {
  const videos = await getLatestVideos();
  memory = { at: Date.now(), videos };
  await remember(videos[0]).catch((error) => console.error('❌ Journal TV, enregistrement :', error.message));
  return videos;
}

router.get('/youtube', async (req, res) => {
  try {
    if (memory.videos && Date.now() - memory.at < TTL_MS) return res.json(memory.videos);
    inFlight = inFlight || refresh().finally(() => { inFlight = null; });
    return res.json(await inFlight);
  } catch (error) {
    console.error('❌ Journal TV :', error.message);
    if (memory.videos) return res.json(memory.videos);
    const { data } = await supabase.from('youtube_cache')
      .select('video_id, title, thumbnail, url, published_at')
      .eq('is_active', true).order('published_at', { ascending: false }).limit(1).maybeSingle();
    if (!data) return res.status(503).json({ success: false, error: 'Journal TV momentanément indisponible' });
    return res.json([{ id: data.video_id, title: data.title, thumbnail: data.thumbnail, url: data.url, publishedAt: data.published_at }]);
  }
});

module.exports = router;
