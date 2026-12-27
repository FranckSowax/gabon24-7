/**
 * SERVICE DE PAIEMENT MOBILE MONEY
 *
 * Crédits, abonnements, quiz, campagnes, veille. Airtel Money et Moov Money, en XAF.
 *
 * Deux chemins, même processus (PAYMENT_PROVIDER) :
 * - « futursowax » (défaut) : portail futursowax.com/paiement, sans identifiants
 * - « ebilling » : API E-Billing directe, avec les identifiants du marchand
 *
 * 1. Le paiement est enregistré « pending » en base, montant calculé par le serveur
 * 2. La facture est créée (sur futursowax : init.php puis portal.php)
 * 3. Le client passe par GET /api/payments/portail/:reference, qui l'envoie sur E-Billing
 * 4. Le serveur relit le statut auprès du fournisseur qui a créé la facture
 * 5. On ne livre que si le montant payé suffit
 * 6. La fonction SQL deliver_ebilling_payment livre et marque « servi » dans la même
 *    transaction (migration 20261226)
 * 7. Une tâche planifiée reprend les paiements en attente ou non livrés : rien
 *    ne doit dépendre du retour du client sur le site
 */

const { supabase } = require('../config/supabase');
const axios = require('axios');
const crypto = require('crypto');
const whapiService = require('./whapiService');
const { computeCampaignPrice } = require('./campaign-pricing');

const PROVIDER = process.env.PAYMENT_PROVIDER === 'ebilling' ? 'ebilling' : 'futursowax';

// Hôtes de production d'après la documentation E-Billing, malgré leur nom.
const EBILLING_API_URL = process.env.EBILLING_API_URL || 'https://stg.billing-easy.com/api/v1/merchant/e_bills';
const EBILLING_PORTAL_URL = process.env.EBILLING_PORTAL_URL || 'https://staging.billing-easy.net';
const EBILLING_SCOPE = 'ebilling-api/invoice:create ebilling-api/invoice:read';

// États documentés d'une facture E-Billing (champ `state`). Les autres
// (created, ready, unpaid, partially_paid…) sont encore en attente.
const EBILLING_STATES = {
  paid: 'completed', processed: 'completed', failed: 'failed', expired: 'expired', cancelled: 'cancelled',
};

const PORTAL_URL = (process.env.PAYMENT_PORTAL_URL || 'https://futursowax.com/paiement').replace(/\/+$/, '');
const SITE_URL = (process.env.PAYMENT_SITE_URL || 'https://gaboninsight.com').replace(/\/+$/, '');
const API_URL = (process.env.RAILWAY_PUBLIC_URL || process.env.API_URL || 'https://gabon24-7-production.up.railway.app').replace(/\/+$/, '');

// Le portail range les ventes par boutique d'après le texte avant le premier « _ ».
const REFERENCE_PREFIX = process.env.PAYMENT_REFERENCE_PREFIX || 'GABINSIGHT';

// Numéro fixe : le client saisit le sien sur la page E-Billing.
const PAYER_PHONE = '074000000';
const PAYER_MSISDN = '24174000000';

// En-têtes demandés par le portail sur chaque appel.
const PORTAL_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36',
  Origin: SITE_URL,
  Referer: `${SITE_URL}/`,
  Accept: 'application/json',
};

const MIN_AMOUNT = 100;
const MAX_AMOUNT = 500000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const INVOICE_VALIDITY_MIN = 60;
const EXPIRE_AFTER = (INVOICE_VALIDITY_MIN + 30) * MINUTE;
const REUSE_WINDOW = 5 * MINUTE;

const FINAL_STATUSES = ['completed', 'failed', 'cancelled'];
// « expired » et « review » (montant insuffisant) restent revérifiables :
// le fournisseur peut confirmer, ou corriger le montant, avec retard.
const OPEN_STATUSES = ['pending', 'expired', 'review'];
const PAYMENT_UNAVAILABLE = 'Paiement Mobile Money momentanément indisponible. Réessayez dans un instant.';

/** La page de paiement doit être chez E-Billing, quoi que réponde le portail. */
function isEBillingUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)billing-easy\.(net|com)$/.test(url.hostname);
  } catch {
    return false;
  }
}

class EBillingPaymentService {
  constructor() {
    this.supabase = supabase;
    this.token = null; // { value, expiresAt }
    this.tokenRequest = null;
    this.reconciling = false;
    this.health = null; // { at, result }
    this.lastChecks = new Map(); // référence → dernière interrogation par la page d'attente
  }

  /** Référence unique et imprévisible : GABINSIGHT_{horodatage}_{12 caractères} */
  generateReference() {
    return `${REFERENCE_PREFIX}_${Date.now()}_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  }

  returnUrl(reference) {
    return `${SITE_URL}/paiement/attente?ref=${encodeURIComponent(reference)}`;
  }

  // =====================================================
  // PORTAIL FUTURSOWAX
  // =====================================================

  /** Appel au portail. Lève une erreur si la réponse n'est pas du JSON (page anti-robot). */
  async callPortal(path, form) {
    const response = await axios.request({
      url: `${PORTAL_URL}/${path}`,
      method: form ? 'post' : 'get',
      data: form ? new URLSearchParams(form).toString() : undefined,
      headers: { ...PORTAL_HEADERS, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      timeout: 20000,
      validateStatus: () => true,
    });
    const body = response.data;
    if (!body || typeof body !== 'object') {
      throw new Error(`Réponse du portail illisible (HTTP ${response.status}) — serveur peut-être bloqué par l'anti-robot`);
    }
    return { ok: response.status >= 200 && response.status < 300, body };
  }

  /**
   * Le serveur peut-il joindre le portail ? Interroge une référence qui n'existe pas :
   * rien n'est créé. Résultat gardé une minute.
   */
  async checkHealth() {
    if (PROVIDER !== 'futursowax') return { provider: PROVIDER };
    if (!this.health || Date.now() - this.health.at > MINUTE) {
      let portal = 'ok';
      try {
        const { body } = await this.callPortal(`check_status.php?external_reference=${REFERENCE_PREFIX}_0_SANTE`);
        if (!body.data?.status) throw new Error('Réponse du portail inattendue');
      } catch (err) {
        console.error('❌ Portail de paiement injoignable:', err.message);
        portal = 'indisponible';
      }
      this.health = { at: Date.now(), result: { provider: PROVIDER, portal } };
    }
    return this.health.result;
  }

  /** Inscrit la référence sur le portail puis crée la facture. */
  async createFutursowaxInvoice({ amount, label, reference, payerName, payerEmail }) {
    const init = await this.callPortal('init.php', {
      external_reference: reference, amount, phone_number: PAYER_PHONE, description: label,
    });
    if (!init.ok || !init.body.success) {
      throw new Error(`Inscription refusée: ${init.body.details || init.body.error || 'sans motif'}`);
    }

    const { ok, body } = await this.callPortal('portal.php?format=json', {
      amount,
      short_description: label,
      reference,
      email: payerEmail,
      msisdn: PAYER_MSISDN,
      name: payerName,
      callback_url: this.returnUrl(reference),
      expiry_period: INVOICE_VALIDITY_MIN,
      format: 'json',
    });
    if (!ok || body.success === false) throw new Error(`Facture non créée: ${body.error || 'sans motif'}`);
    return { billId: body.data?.bill_id, postUrl: body.data?.post_url, data: body.data };
  }

  /** Statut d'une référence d'après check_status.php. */
  async readFutursowaxStatus({ reference }) {
    const { body } = await this.callPortal(`check_status.php?external_reference=${encodeURIComponent(reference)}`);
    const data = body.data || {};
    const raw = String(data.status || body.status || '').toLowerCase();

    if (data.is_completed === true) {
      return { status: 'completed', reference: data.external_reference, amount: Number(data.amount), data };
    }
    if (data.is_failed === true) {
      return { status: ['cancelled', 'expired'].includes(raw) ? raw : 'failed', reference: data.external_reference, data };
    }
    // Une réponse inattendue ne doit pas passer pour « toujours en attente » et faire expirer
    if (!['pending', 'not_found'].includes(raw)) throw new Error(`Statut inconnu « ${raw.slice(0, 40)} »`);
    return { status: 'pending', data };
  }

  // =====================================================
  // E-BILLING DIRECT
  // =====================================================

  /**
   * En-tête d'authentification E-Billing. Avec EBILLING_CLIENT_ID / EBILLING_CLIENT_SECRET :
   * jeton OAuth2 (1 h, partagé entre appels). Sinon, anciens identifiants EBILLING_USERNAME /
   * EBILLING_API_KEY, que la documentation E-Billing annonce refusés depuis le 31/08/2026.
   */
  async getEBillingAuth() {
    const { EBILLING_CLIENT_ID: id, EBILLING_CLIENT_SECRET: secret, EBILLING_USERNAME: user, EBILLING_API_KEY: key } = process.env;
    if (!id || !secret) {
      if (!user || !key) throw new Error('Identifiants E-Billing non configurés');
      return `Basic ${Buffer.from(`${user}:${key}`).toString('base64')}`;
    }
    if (this.token?.expiresAt > Date.now()) return `Bearer ${this.token.value}`;

    this.tokenRequest ||= axios.post(
      process.env.EBILLING_TOKEN_URL || `${new URL(EBILLING_API_URL).origin}/oauth/token`,
      new URLSearchParams({ grant_type: 'client_credentials', scope: EBILLING_SCOPE }).toString(),
      {
        auth: { username: id, password: secret },
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        timeout: 15000,
      },
    ).then(({ data }) => {
      if (!data?.access_token) throw new Error('Jeton E-Billing absent de la réponse');
      this.token = { value: data.access_token, expiresAt: Date.now() + ((Number(data.expires_in) || 3600) - 60) * 1000 };
    }).finally(() => { this.tokenRequest = null; });
    await this.tokenRequest;
    return `Bearer ${this.token.value}`;
  }

  /** Appel à l'API E-Billing. Un jeton refusé (401) est renouvelé une fois. */
  async callEBilling(config, retried = false) {
    const Authorization = await this.getEBillingAuth();
    try {
      const { data } = await axios.request({ timeout: 20000, ...config, headers: { Accept: 'application/json', Authorization } });
      const bill = data?.e_bill || data;
      if (!bill || typeof bill !== 'object') throw new Error('Réponse E-Billing illisible');
      return bill;
    } catch (err) {
      if (err.response?.status !== 401) throw err;
      if (this.token && !retried) {
        this.token = null;
        return this.callEBilling(config, true);
      }
      throw new Error('Identifiants E-Billing refusés (401) — voir portail marchand : Profile → API credentials');
    }
  }

  async createEBillingInvoice({ amount, label, reference, payerName, payerEmail }) {
    const bill = await this.callEBilling({
      method: 'post',
      url: EBILLING_API_URL,
      data: {
        amount,
        payer_msisdn: PAYER_MSISDN,
        payer_email: payerEmail,
        payer_name: payerName,
        short_description: label,
        external_reference: reference,
        expiry_period: INVOICE_VALIDITY_MIN,
      },
    });
    return { billId: bill.bill_id, postUrl: EBILLING_PORTAL_URL, data: bill };
  }

  async readEBillingStatus({ bill_id: billId }) {
    if (!billId) return { status: 'pending' }; // aucune facture : rien n'a pu être payé
    const bill = await this.callEBilling({ method: 'get', url: `${EBILLING_API_URL}/${encodeURIComponent(billId)}` });
    if (!bill.state) throw new Error('État de facture absent');
    return {
      status: EBILLING_STATES[String(bill.state).toLowerCase()] || 'pending',
      reference: bill.external_reference,
      amount: Number(bill.amount),
      data: bill,
    };
  }

  // =====================================================
  // FOURNISSEUR DE PAIEMENT
  // =====================================================

  async createInvoice({ amount, description, reference, payerName, payerEmail }) {
    try {
      const request = {
        amount,
        reference,
        label: (description || 'Paiement Gabon Insight').slice(0, 100),
        payerEmail: payerEmail || 'client@gaboninsight.com',
        payerName: (payerName || 'Client Gabon Insight').slice(0, 60),
      };
      const { billId, postUrl, data } = PROVIDER === 'futursowax'
        ? await this.createFutursowaxInvoice(request)
        : await this.createEBillingInvoice(request);
      if (!billId) throw new Error('Numéro de facture absent');
      if (!isEBillingUrl(postUrl)) throw new Error('Adresse de paiement inattendue');
      return { success: true, bill_id: String(billId), post_url: postUrl, data };
    } catch (err) {
      console.error(`❌ Facture ${reference} (${PROVIDER}):`, err.message);
      return { success: false, error: PAYMENT_UNAVAILABLE, http_code: 503 };
    }
  }

  /**
   * Statut réel d'un paiement, lu chez le fournisseur qui a créé sa facture.
   * @returns {Promise<{success: boolean, status?: string, amount?: number, data?: object}>}
   *   success=false si le fournisseur ne répond pas : ne jamais en conclure un échec.
   */
  async checkRemoteStatus(payment) {
    try {
      const remote = payment.metadata?.provider === 'futursowax'
        ? await this.readFutursowaxStatus(payment)
        : await this.readEBillingStatus(payment);
      if (remote.status !== 'pending' && String(remote.reference || '') !== payment.reference) {
        throw new Error('Référence différente dans la réponse');
      }
      return { success: true, ...remote };
    } catch (err) {
      console.error(`❌ Vérification ${payment.reference}:`, err.message);
      return { success: false };
    }
  }

  // =====================================================
  // INITIATION DES PAIEMENTS
  // =====================================================

  async initiateCreditPurchase({ userId, packageId, userEmail, userName }) {
    try {
      const { data: pkg, error: pkgError } = await this.supabase
        .from('credit_packages')
        .select('*')
        .eq('id', packageId)
        .eq('is_active', true)
        .single();

      if (pkgError || !pkg) {
        return { success: false, error: 'Package de crédits non trouvé' };
      }

      const reference = this.generateReference();

      return await this.initiatePayment({
        userId,
        amount: pkg.price_xaf,
        reference,
        type: 'credits',
        packageId: pkg.id,
        credits: pkg.credits,
        bonusCredits: pkg.bonus_credits,
        description: `Gabon Insight - ${pkg.name} (${pkg.credits + (pkg.bonus_credits || 0)} crédits)`,
        userEmail,
        userName,
      });

    } catch (err) {
      console.error('❌ Erreur initiation achat crédits:', err);
      return { success: false, error: err.message };
    }
  }

  async initiateSubscriptionPayment({ userId, planSlug, duration = 1, userEmail, userName }) {
    try {
      const { data: plan, error: planError } = await this.supabase
        .from('subscription_plans')
        .select('*')
        .eq('slug', planSlug)
        .single();

      if (planError || !plan) {
        return { success: false, error: 'Plan d\'abonnement non trouvé' };
      }

      // Protection double-paiement: vérifier si l'utilisateur a déjà un abo actif du même plan
      const { data: activeSub } = await this.supabase
        .from('subscriptions')
        .select('id, current_period_end')
        .eq('user_id', userId)
        .eq('status', 'active')
        .gt('current_period_end', new Date().toISOString())
        .limit(1)
        .single();

      if (activeSub) {
        const endDate = new Date(activeSub.current_period_end).toLocaleDateString('fr-FR');
        return {
          success: false,
          error: `Vous avez déjà un abonnement actif jusqu'au ${endDate}. Attendez son expiration ou contactez le support pour un changement de plan.`,
          existing_subscription: { id: activeSub.id, expires: activeSub.current_period_end },
        };
      }

      const amount = duration === 12 && plan.price_yearly
        ? plan.price_yearly
        : plan.price_monthly * duration;

      const reference = this.generateReference();

      return await this.initiatePayment({
        userId,
        amount,
        reference,
        type: 'subscription',
        planSlug: plan.slug,
        planName: plan.name,
        planDuration: duration,
        description: `Gabon Insight - Abonnement ${plan.name} (${duration} mois)`,
        userEmail,
        userName,
      });

    } catch (err) {
      console.error('❌ Erreur initiation abonnement:', err);
      return { success: false, error: err.message };
    }
  }

  async initiateQuizPayment({ userId, quizId, userEmail, userName }) {
    try {
      let gameSession = null;

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (uuidRegex.test(quizId)) {
        const { data } = await this.supabase
          .from('game_sessions').select('*').eq('id', quizId).single();
        gameSession = data;
      }

      if (!gameSession) {
        const { data } = await this.supabase
          .from('game_sessions').select('*')
          .eq('session_type', quizId).eq('status', 'waiting')
          .order('created_at', { ascending: false }).limit(1).single();
        if (data) gameSession = data;
      }

      if (!gameSession) {
        const { data } = await this.supabase
          .from('game_sessions').select('*')
          .ilike('name', `%${quizId}%`).eq('status', 'waiting')
          .order('created_at', { ascending: false }).limit(1).single();
        if (data) gameSession = data;
      }

      if (!gameSession) return { success: false, error: 'Session de jeu non trouvée' };
      if (!gameSession.entry_fee || gameSession.entry_fee <= 0) return { success: false, error: 'Cette session est gratuite' };

      // Une place par compte et par session : un second paiement ne pourrait pas être livré
      const { data: places, error: placeError } = await this.supabase
        .from('quiz_participants').select('id').eq('quiz_id', gameSession.id).eq('user_id', userId).limit(1);
      if (placeError) throw new Error(placeError.message);
      if (places?.length) return { success: false, error: 'Vous avez déjà payé votre place pour cette session' };

      const reference = this.generateReference();

      return await this.initiatePayment({
        userId,
        amount: gameSession.entry_fee,
        reference,
        type: 'quiz',
        quizId: gameSession.id,
        quizName: gameSession.name,
        description: `Gabon Insight - Quiz ${gameSession.name}`,
        userEmail,
        userName,
      });

    } catch (err) {
      console.error('❌ Erreur initiation quiz:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Paiement de campagnes publicitaires.
   * SECURITE: le montant n'est jamais pris du client. Il est recalculé à partir
   * des campagnes en base (grille serveur ou total_amount). `expectedAmount` (montant
   * affiché côté client) sert uniquement à détecter un panier désynchronisé.
   */
  async initiateCampaignPayment({ userId, campaignIds, expectedAmount, userEmail, userName }) {
    try {
      const uniqueIds = [...new Set(campaignIds || [])];
      if (uniqueIds.length === 0) {
        return { success: false, error: 'Au moins une campagne requise' };
      }

      const { data: campaigns, error: campaignsError } = await this.supabase
        .from('campaigns')
        .select('*')
        .in('id', uniqueIds);

      if (campaignsError) {
        console.error('❌ Erreur lecture campagnes:', campaignsError);
        return { success: false, error: 'Impossible de vérifier les campagnes' };
      }
      if (!campaigns || campaigns.length !== uniqueIds.length) {
        return { success: false, error: 'Campagne introuvable' };
      }

      let amount = 0;
      for (const campaign of campaigns) {
        // Une campagne rattachée à un compte ne peut être payée que par ce compte
        if (campaign.user_id && campaign.user_id !== userId) {
          return { success: false, error: 'Campagne introuvable' };
        }
        if (['completed', 'paid'].includes(campaign.payment_status)) {
          return { success: false, error: 'Cette campagne est déjà payée' };
        }
        // Deux générations de campagnes coexistent :
        //  - avec `campaign_type` : le prix est celui de la grille serveur
        //    (campaign-pricing.js). Le `budget` enregistré n'est PAS cru : il a
        //    pu être fourni par le navigateur.
        //  - par forfait (sans type) : `total_amount`, fixé par le serveur à la
        //    création depuis ad_packages.price_fcfa.
        let price;
        if (campaign.campaign_type) {
          const pricing = computeCampaignPrice(campaign);
          if (!pricing.ok) {
            return { success: false, error: 'Tarif introuvable pour cette campagne' };
          }
          price = pricing.price;
        } else {
          price = Number(campaign.total_amount);
        }
        if (!Number.isFinite(price) || price <= 0) {
          return { success: false, error: 'Montant de campagne invalide' };
        }
        amount += price;
      }
      amount = Math.round(amount);

      if (expectedAmount != null && Math.round(Number(expectedAmount)) !== amount) {
        return {
          success: false,
          error: 'Le montant ne correspond pas aux campagnes sélectionnées. Actualisez votre panier.',
          expected_amount: amount,
        };
      }

      const reference = this.generateReference();

      return await this.initiatePayment({
        userId,
        amount,
        reference,
        type: 'campaign',
        campaignIds: uniqueIds,
        description: `Gabon Insight - Campagne publicitaire`,
        userEmail,
        userName,
      });

    } catch (err) {
      console.error('❌ Erreur initiation campagne:', err);
      return { success: false, error: err.message };
    }
  }

  async initiatePayment(params) {
    const {
      userId, amount, reference, type, description,
      packageId, credits, bonusCredits,
      planSlug, planName, planDuration,
      quizId, quizName, campaignIds,
      veillePlanSlug, veilleAlert,
      userEmail, userName,
    } = params;

    try {
      if (!userId || !amount || !reference || !type) {
        return { success: false, error: 'Paramètres manquants' };
      }
      if (!Number.isInteger(Number(amount)) || amount < MIN_AMOUNT) {
        return { success: false, error: `Montant invalide (minimum ${MIN_AMOUNT} FCFA)` };
      }
      if (amount > MAX_AMOUNT) {
        return {
          success: false,
          error: `Le paiement en ligne est limité à ${MAX_AMOUNT.toLocaleString('fr-FR')} FCFA. Contactez-nous pour régler ce montant.`,
        };
      }

      const purchase = {
        package_id: packageId || null,
        plan_slug: planSlug || null,
        plan_duration: planDuration || null,
        quiz_id: quizId || null,
        campaign_ids: campaignIds || null,
        veille_plan_slug: veillePlanSlug || null,
      };

      // Double clic : on rouvre la facture du même achat au lieu d'en créer une seconde
      const recent = await this.findRecentPending({ userId, type, amount, purchase });
      if (recent) {
        // Le client a pu changer ce qu'il veut suivre entre les deux clics
        if (veilleAlert) {
          const { error } = await this.supabase.from('ebilling_payments')
            .update({ metadata: { ...recent.metadata, veille_alert: veilleAlert } }).eq('id', recent.id);
          if (error) throw new Error(error.message);
        }
        return this.describeInvoice(recent, recent.bill_id);
      }

      // 1. Enregistrer le paiement AVANT de créer la facture : une facture payable
      //    sans paiement enregistré serait encaissée sans pouvoir être livrée.
      const { data: payment, error: insertError } = await this.supabase
        .from('ebilling_payments')
        .insert({
          ...purchase,
          user_id: userId,
          reference,
          amount,
          description,
          status: 'pending',
          payment_type: type,
          credits_to_add: credits || 0,
          bonus_credits: bonusCredits || 0,
          metadata: {
            provider: PROVIDER, type, plan_name: planName, quiz_name: quizName,
            user_email: userEmail, user_name: userName,
            ...(veilleAlert ? { veille_alert: veilleAlert } : {}),
          },
        })
        .select('id, reference, amount')
        .single();

      if (insertError || !payment) {
        console.error('❌ Erreur enregistrement paiement:', insertError);
        return { success: false, error: 'Erreur lors de l\'enregistrement du paiement' };
      }

      // 2. Créer la facture
      const invoice = await this.createInvoice({
        amount: Number(amount), description, reference, payerName: userName, payerEmail: userEmail,
      });
      if (!invoice.success) {
        // Le client n'a reçu aucun lien : rien n'a pu être payé
        await this.supabase.from('ebilling_payments').update({ status: 'failed' }).eq('id', payment.id);
        return invoice;
      }

      // 3. Rattacher la facture : la page de redirection la relit en base
      const { error: linkError } = await this.supabase
        .from('ebilling_payments')
        .update({ bill_id: invoice.bill_id, ebilling_response: { ...invoice.data, post_url: invoice.post_url } })
        .eq('id', payment.id);
      if (linkError) {
        console.error(`❌ Facture non rattachée au paiement ${reference}:`, linkError);
        return { success: false, error: 'Erreur lors de l\'enregistrement du paiement' };
      }

      console.log(`✅ Paiement initié: ${reference} (${type})`);
      return this.describeInvoice(payment, invoice.bill_id);

    } catch (err) {
      console.error('❌ Erreur initiation paiement:', err);
      return { success: false, error: PAYMENT_UNAVAILABLE, http_code: 503 };
    }
  }

  describeInvoice(payment, billId) {
    return {
      success: true,
      reference: payment.reference,
      bill_id: billId,
      payment_url: `${API_URL}/api/payments/portail/${encodeURIComponent(payment.reference)}`,
      amount: Number(payment.amount),
    };
  }

  /** Paiement identique (même achat, même montant) lancé il y a moins de 5 minutes. */
  async findRecentPending({ userId, type, amount, purchase }) {
    const { data } = await this.supabase
      .from('ebilling_payments').select('*')
      .eq('user_id', userId).eq('payment_type', type).eq('status', 'pending').eq('amount', amount)
      .gte('created_at', new Date(Date.now() - REUSE_WINDOW).toISOString())
      .order('created_at', { ascending: false })
      .limit(10);
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    return (data || []).find((p) => p.bill_id && isEBillingUrl(p.ebilling_response?.post_url)
      && Object.entries(purchase).every(([key, value]) => same(p[key], value))) || null;
  }

  /** Facture à présenter au client, ou null s'il n'y a plus rien à payer. */
  async getPayableInvoice(reference) {
    const { data: payment } = await this.supabase
      .from('ebilling_payments').select('reference, bill_id, status, ebilling_response')
      .eq('reference', reference).single();
    const postUrl = payment?.ebilling_response?.post_url;
    if (payment?.status !== 'pending' || !payment.bill_id || !isEBillingUrl(postUrl)) return null;
    return { billId: payment.bill_id, postUrl, returnUrl: this.returnUrl(payment.reference) };
  }

  // =====================================================
  // VÉRIFICATION DE STATUT & LIVRAISON
  // =====================================================

  /** Nouveau statut d'un paiement d'après la réponse du fournisseur. */
  nextStatus(payment, remote) {
    if (!remote.success) return payment.status; // fournisseur muet : on ne conclut rien
    if (remote.status === 'completed') {
      // Seule protection contre une facture moins chère créée avec la même référence
      return remote.amount >= Number(payment.amount) ? 'completed' : 'review';
    }
    if (remote.status !== 'pending') return remote.status;
    const age = Date.now() - new Date(payment.created_at).getTime();
    return payment.status === 'pending' && age > EXPIRE_AFTER ? 'expired' : payment.status;
  }

  /**
   * Fait avancer un paiement jusqu'au bout : relit son statut, l'enregistre, puis livre.
   * Appelée par la page d'attente, le profil et la tâche planifiée, même en même temps.
   * @returns {Promise<{status: string, delivered: boolean}>}
   */
  async settlePayment(payment) {
    let { status } = payment;

    if (!FINAL_STATUSES.includes(status)) {
      const remote = await this.checkRemoteStatus(payment);
      status = this.nextStatus(payment, remote);

      if (status !== payment.status) {
        const now = new Date().toISOString();
        const { data: changed, error } = await this.supabase
          .from('ebilling_payments')
          .update({
            status,
            ebilling_status_data: remote.data,
            updated_at: now,
            ...(status === 'completed' ? { completed_at: now } : {}),
          })
          .eq('id', payment.id)
          .eq('status', payment.status) // ne jamais écraser le résultat d'une autre vérification
          .select('id');
        if (error) throw new Error(`Statut non enregistré: ${error.message}`);
        if (status === 'review' && changed?.length) await this.alertAdmins(payment, remote.amount);
      }
    }

    if (status !== 'completed') return { status, delivered: false };
    if (payment.credits_granted === true) return { status, delivered: true };
    return { status, delivered: await this.deliverPayment(payment) };
  }

  /** Montant payé insuffisant : rien n'est livré, un admin doit contrôler. */
  async alertAdmins(payment, paidAmount) {
    console.error(`🚨 Paiement ${payment.reference} à vérifier: ${paidAmount} FCFA payés pour ${payment.amount} attendus`);
    try {
      const { data: admins } = await this.supabase.from('users').select('id').eq('is_admin', true);
      if (!admins?.length) return;
      const { error } = await this.supabase.from('notifications').insert(admins.map(({ id }) => ({
        user_id: id,
        type: 'payment',
        category: 'admin',
        priority: 'high',
        title: 'Paiement à vérifier',
        message: `${payment.reference} : ${paidAmount} FCFA payés pour ${Number(payment.amount)} attendus. Rien n'a été livré. Contrôlez chez le fournisseur de paiement.`,
      })));
      if (error) throw new Error(error.message);
    } catch (err) {
      console.error('❌ Alerte admin non envoyée:', err.message);
    }
  }

  /**
   * Livre un paiement confirmé. L'atomicité et l'absence de doublon sont garanties
   * par la fonction SQL ; un échec laisse le paiement « à livrer » pour un nouvel essai.
   * @returns {Promise<boolean>} true si l'achat est livré (maintenant ou auparavant)
   */
  async deliverPayment(payment) {
    const { data, error } = await this.supabase.rpc('deliver_ebilling_payment', { p_payment_id: payment.id });
    if (error || !data?.success) {
      console.error(`🚨 Paiement ${payment.reference} encaissé mais NON livré, nouvel essai prévu:`, error?.message || data?.error);
      return false;
    }
    if (!data.already) {
      console.log(`✅ Paiement ${payment.reference} (${payment.payment_type}) livré`);
      // Sans attendre : la confirmation ne doit ni bloquer ni faire échouer la livraison
      this.notifyDelivery(payment, data).catch((err) => console.warn('⚠️ Confirmation non envoyée:', err.message));
    }
    return true;
  }

  async notifyDelivery(payment, details) {
    const until = details.ends_at ? new Date(details.ends_at).toLocaleDateString('fr-FR') : null;

    if (payment.payment_type === 'veille_subscription') {
      const { error } = await this.supabase.from('notifications').insert({
        user_id: payment.user_id, type: 'payment', category: 'veille', priority: 'normal',
        title: `Votre veille ${details.plan} est active`,
        message: `Valable jusqu'au ${until}. Activez les notifications sur votre téléphone pour être prévenu dès la parution d'un article.`,
        action_url: '/veille', action_label: 'Ouvrir ma veille',
      });
      if (error) throw new Error(error.message);
      return;
    }
    if (!['credits', 'subscription'].includes(payment.payment_type)) return;

    const { data: user } = await this.supabase
      .from('users').select('phone_number').eq('id', payment.user_id).single();
    if (!user?.phone_number) return;

    const message = payment.payment_type === 'credits'
      ? `✅ *Crédits ajoutés avec succès !*\n\n${details.credits} crédits ont été ajoutés à votre compte Gabon 24/7.\n\n`
        + `💰 Montant payé : ${parseInt(payment.amount).toLocaleString('fr-FR')} FCFA\n📱 Réf : ${payment.reference}\n\nMerci pour votre achat !`
      : `🎉 *Abonnement ${details.plan} activé !*\n\nVotre abonnement est actif jusqu'au *${until}*.\n\n`
        + (details.credits > 0 ? `💰 ${details.credits} crédits ajoutés à votre compte.\n` : '')
        + `📱 Réf : ${payment.reference}\n\nProfitez de tous vos avantages sur Gabon 24/7 !`;
    await whapiService.sendWhatsAppMessage(user.phone_number, message);
  }

  /**
   * @param {string} reference
   * @param {string} [userId] si fourni, le paiement doit appartenir à cet utilisateur
   */
  async checkPaymentStatus(reference, userId) {
    try {
      const { data: payment, error } = await this.supabase
        .from('ebilling_payments').select('*').eq('reference', reference).single();

      // Même réponse dans les deux cas pour ne pas révéler l'existence d'une référence
      if (error || !payment || (userId && payment.user_id !== userId)) {
        return { success: false, error: 'Paiement non trouvé' };
      }

      // La page d'attente interroge souvent : au plus un appel au fournisseur toutes les 3 s
      const recentlyChecked = Date.now() - (this.lastChecks.get(reference) || 0) < 3000;
      let outcome = { status: payment.status, delivered: payment.credits_granted === true };
      if (!recentlyChecked) {
        if (this.lastChecks.size > 1000) this.lastChecks.clear();
        this.lastChecks.set(reference, Date.now());
        outcome = await this.settlePayment(payment);
      }
      const { status, delivered } = outcome;
      return {
        success: true,
        payment: {
          reference: payment.reference, status, delivered,
          amount: payment.amount, type: payment.payment_type,
          completed_at: status === 'completed' ? payment.completed_at || new Date().toISOString() : null,
        },
      };

    } catch (err) {
      console.error('❌ Erreur vérification statut:', err);
      return { success: false, error: 'Vérification momentanément impossible' };
    }
  }

  // =====================================================
  // UTILITAIRES
  // =====================================================

  async getUserPaymentHistory(userId, limit = 20) {
    try {
      const { data, error } = await this.supabase
        .from('ebilling_payments').select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return { success: true, payments: data || [] };
    } catch (err) {
      console.error('❌ Erreur historique paiements:', err);
      return { success: false, error: err.message };
    }
  }

  /** Derniers paiements, pour l'admin. */
  async listPayments({ status, limit = 100 } = {}) {
    let query = this.supabase.from('ebilling_payments')
      .select('reference, bill_id, user_id, amount, status, payment_type, description, credits_granted, delivery_error, created_at, completed_at, metadata')
      .order('created_at', { ascending: false }).limit(limit);
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data.map(({ metadata, user_id: userId, ...payment }) => ({
      ...payment,
      customer: metadata?.user_email || metadata?.user_name || (userId ? 'Client' : 'Compte supprimé'),
      provider: metadata?.provider || null,
    }));
  }

  /** Reprend une liste de paiements ; l'échec de l'un n'arrête pas les autres. */
  async settleAll(payments) {
    const results = [];
    for (const payment of payments) {
      try {
        results.push({ reference: payment.reference, amount: payment.amount, ...await this.settlePayment(payment) });
      } catch (err) {
        console.error(`❌ Réconciliation ${payment.reference}:`, err.message);
        results.push({ reference: payment.reference, amount: payment.amount, status: 'error', delivered: false });
      }
    }
    return results;
  }

  /** Paiements à reprendre : encaissés mais non livrés, puis ceux à revérifier. */
  async findUnsettledPayments({ userId, statuses, openSince }) {
    const base = () => {
      const query = this.supabase.from('ebilling_payments').select('*');
      return userId ? query.eq('user_id', userId) : query;
    };
    const weekAgo = new Date(Date.now() - 7 * 24 * HOUR).toISOString();
    const [undelivered, open] = await Promise.all([
      base().eq('status', 'completed').eq('credits_granted', false)
        .gte('created_at', weekAgo).order('created_at', { ascending: true }).limit(100),
      base().in('status', statuses)
        .gte('created_at', new Date(openSince).toISOString()).order('created_at', { ascending: false }).limit(100),
    ]);
    if (undelivered.error) throw undelivered.error;
    if (open.error) throw open.error;
    return [...undelivered.data, ...open.data];
  }

  /** Réconcilie les paiements récents d'un utilisateur (à sa demande ou à l'ouverture du profil). */
  async reconcileUserPayments(userId) {
    try {
      const payments = await this.findUnsettledPayments({
        userId, statuses: OPEN_STATUSES, openSince: Date.now() - 7 * 24 * HOUR,
      });
      const results = await this.settleAll(payments);
      const reconciled = results.filter((r) => r.delivered).length;
      return {
        success: true,
        reconciled,
        total_checked: payments.length,
        results,
        message: reconciled > 0 ? `${reconciled} paiement(s) livré(s)` : 'Aucun paiement à reprendre',
      };
    } catch (err) {
      console.error('❌ Erreur réconciliation:', err);
      return { success: false, error: 'Réconciliation momentanément impossible' };
    }
  }

  /**
   * Tâche planifiée : aucun client ne doit dépendre de son retour sur le site pour être servi.
   * @param {{full?: boolean}} options full = revérifier aussi les expirés et « à vérifier » de 3 jours (sinon « pending » de moins de 2 h)
   *   et verser les crédits mensuels des abonnements de plusieurs mois.
   */
  async reconcileRecentPayments({ full = false } = {}) {
    if (this.reconciling) return { skipped: true };
    this.reconciling = true;
    try {
      const payments = await this.findUnsettledPayments(full
        ? { statuses: OPEN_STATUSES, openSince: Date.now() - 72 * HOUR }
        : { statuses: ['pending'], openSince: Date.now() - 2 * HOUR });
      const results = await this.settleAll(payments);

      if (full) {
        const { data: granted, error } = await this.supabase.rpc('grant_due_subscription_credits');
        if (error) console.error('❌ Crédits mensuels non versés:', error.message);
        else if (granted > 0) console.log(`✅ Crédits mensuels versés pour ${granted} abonnement(s)`);
      }

      const delivered = results.filter((r) => r.delivered).length;
      const undelivered = results.filter((r) => r.status === 'completed' && !r.delivered).length;
      if (delivered || undelivered) {
        console.log(`🔄 Réconciliation paiements: ${delivered} livré(s), ${undelivered} encaissé(s) non livré(s)`);
      }
      return { checked: results.length, delivered, undelivered };
    } finally {
      this.reconciling = false;
    }
  }
}

// Singleton
const ebillingPaymentService = new EBillingPaymentService();

module.exports = ebillingPaymentService;
module.exports.EBillingPaymentService = EBillingPaymentService;
