/** GET /api/weather/:city — météo actuelle et prévisions sur cinq jours (voir services/weather.js). */
const express = require('express');
const { getWeather } = require('../../services/weather');

const router = express.Router();

router.get(['/', '/:city'], async (req, res) => {
  try {
    const data = await getWeather(req.params.city || 'Libreville');
    if (!data) return res.status(404).json({ success: false, error: 'Ville non suivie' });
    return res.json({ success: true, data });
  } catch {
    res.set('Cache-Control', 'no-store');
    return res.status(503).json({ success: false, error: 'Météo momentanément indisponible' });
  }
});

module.exports = router;
