/**
 * Grille tarifaire des campagnes : le prix est calculé par le serveur.
 * Prix à la semaine validés le 2026-12-26, sans remise de durée.
 */

const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const {
  CAMPAIGN_PRICING,
  computeCampaignPrice,
  normalizeCampaignType,
  CAMPAIGN_TYPES,
  CAMPAIGN_DURATIONS,
} = require('../../services/campaign-pricing');

describe('computeCampaignPrice', () => {
  it.each([
    ['banner-home', 7, 150000], ['banner-home', 14, 300000], ['banner-home', 21, 450000], ['banner-home', 30, 600000],
    ['banner-feed', 7, 80000], ['banner-feed', 14, 160000], ['banner-feed', 21, 240000], ['banner-feed', 30, 320000],
    ['video-home', 7, 400000], ['video-home', 14, 800000], ['video-home', 21, 1200000], ['video-home', 30, 1600000],
    ['article-trending', 7, 300000], ['article-trending', 14, 600000], ['article-trending', 21, 900000], ['article-trending', 30, 1200000],
  ])('%s sur %i jours = %i FCFA', (campaign_type, duration_days, price) => {
    expect(computeCampaignPrice({ campaign_type, duration_days })).toEqual({ ok: true, price, base: price, creation: 0 });
  });

  it.each([
    ['banner-home', 50000],
    ['banner-feed', 0],
    ['video-home', 300000],
    ['article-trending', 150000],
  ])('option de création pour %s : +%i FCFA', (campaign_type, creation) => {
    const without = computeCampaignPrice({ campaign_type, duration_days: 7 });
    const withCreation = computeCampaignPrice({ campaign_type, duration_days: 7, design_request: true });

    expect(withCreation.price - without.price).toBe(creation);
  });

  it('n\'applique l\'option de création que sur un vrai booléen', () => {
    const base = computeCampaignPrice({ campaign_type: 'video-home', duration_days: 7 }).price;

    for (const value of ['true', 1, 'false', null, undefined]) {
      expect(computeCampaignPrice({ campaign_type: 'video-home', duration_days: 7, design_request: value }).price).toBe(base);
    }
  });

  it('accepte l\'ancienne écriture avec soulignés et une durée en texte', () => {
    expect(computeCampaignPrice({ campaign_type: 'banner_home', duration_days: '14' }).price).toBe(300000);
    expect(normalizeCampaignType('Video_Home')).toBe('video-home');
  });

  it.each([
    ['type inconnu', { campaign_type: 'gratuit', duration_days: 7 }],
    ['type hérité d\'Object', { campaign_type: 'constructor', duration_days: 7 }],
    ['type absent', { duration_days: 7 }],
    ['durée hors grille', { campaign_type: 'banner-home', duration_days: 1 }],
    ['durée nulle', { campaign_type: 'banner-home', duration_days: 0 }],
    ['durée négative', { campaign_type: 'banner-home', duration_days: -7 }],
    ['durée non numérique', { campaign_type: 'banner-home', duration_days: 'toString' }],
    ['durée absente', { campaign_type: 'banner-home' }],
    ['campagne absente', undefined],
  ])('refuse : %s', (label, campaign) => {
    const result = computeCampaignPrice(campaign);

    expect(result.ok).toBe(false);
    expect(result.price).toBeUndefined();
  });

  it('la copie de l\'interface a exactement les mêmes prix', () => {
    const file = path.join(__dirname, '../../../frontend/src/lib/campaign-pricing.ts');
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    });
    const copy = { exports: {} };
    new Function('module', 'exports', outputText)(copy, copy.exports);

    expect(copy.exports.CAMPAIGN_PRICING).toEqual(CAMPAIGN_PRICING);
  });

  it('expose les types et durées proposés', () => {
    expect(CAMPAIGN_TYPES).toEqual(['banner-home', 'banner-feed', 'video-home', 'article-trending']);
    expect(CAMPAIGN_DURATIONS).toEqual([7, 14, 21, 30]);
  });
});
