/**
 * Bot WhatsApp Gabon Insight — auto-formation par WhatsApp.
 * Menu : (1) me former, (2) progression/score, (3) question IA, (4) dossier.
 * Tout texte libre non reconnu => réponse IA (Mistral, repli OpenAI).
 */
const supabaseService = require('../supabase-config');
const supabase = supabaseService.supabase;
const whapi = require('./whapiService');
const mistral = require('./mistral-service');
const banker = require('./banker-service');
const reviewService = require('./review-service');

let openai = null;
try {
  openai = require('./ai-provider').createAiClient();
} catch { /* openai optionnel */ }

const FRONT = (process.env.FRONTEND_URL || 'https://gaboninsight.com').replace(/\/$/, '');
const TOTAL_MODULES = 15;

// ---------- Activation du bot de formation (toggle admin, table app_settings) ----------
const BOT_ENABLED_KEY = 'whatsapp_formation_bot_enabled';
let botEnabledCache = null;
let botEnabledTs = 0;
const BOT_CACHE_MS = 30000; // 30 s

async function getBotEnabled() {
  const now = Date.now();
  if (botEnabledCache !== null && (now - botEnabledTs) < BOT_CACHE_MS) return botEnabledCache;
  try {
    const { data } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', BOT_ENABLED_KEY)
      .maybeSingle();
    // Par défaut activé si la ligne n'existe pas encore
    botEnabledCache = data ? data.value !== 'false' : true;
  } catch {
    botEnabledCache = true; // ne jamais bloquer sur une erreur DB
  }
  botEnabledTs = now;
  return botEnabledCache;
}

async function setBotEnabled(enabled) {
  const val = enabled ? 'true' : 'false';
  await supabase
    .from('app_settings')
    .upsert({ key: BOT_ENABLED_KEY, value: val, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  botEnabledCache = !!enabled;
  botEnabledTs = Date.now();
  return !!enabled;
}

const TIPS = [
  'Vendez la solution à un problème, pas juste un produit.',
  'Séparez toujours l\'argent perso de l\'argent de l\'entreprise.',
  'Un bon prix couvre les coûts + une marge + la valeur perçue.',
  'Testez votre idée avec 10 vrais clients avant d\'investir.',
  'Notez chaque entrée et sortie d\'argent, même 500 FCFA.',
];

function menuText() {
  return `👋 *Gabon Insight* — votre coach entrepreneur.

Répondez par un chiffre :
1️⃣ Me former (mini-cours)
2️⃣ Ma progression / Score Financement
3️⃣ Poser une question à l'IA
4️⃣ Déposer un dossier de financement
5️⃣ 🏦 Simuler un entretien banquier
6️⃣ 🧠 Réviser mes questions du jour

Ou posez directement votre question 👇`;
}

// ---------- Simulateur banquier (sessions en mémoire, TTL 30 min) ----------
const bankerSessions = new Map(); // phone -> { history: [{role, content}], t }
const BANKER_TTL_MS = 30 * 60 * 1000;

function cleanBankerSessions() {
  const now = Date.now();
  for (const [k, s] of bankerSessions) if (now - s.t > BANKER_TTL_MS) bankerSessions.delete(k);
}

function startBankerSession(phone) {
  cleanBankerSessions();
  bankerSessions.set(phone, { history: [], t: Date.now() });
  return `🏦 *Simulation d'entretien de financement*
Je suis M. Ndong, chargé d'affaires. Je vais challenger votre projet comme lors d'un vrai entretien de financement — entraînez-vous sans risque.

Pour commencer : présentez-moi votre projet en quelques phrases (activité, clients visés, montant recherché).

_(À tout moment : *bilan* pour votre évaluation, *stop* pour quitter.)_`;
}

async function bankerTurn(phone, text) {
  cleanBankerSessions();
  const s = bankerSessions.get(phone);
  if (!s) return null;
  s.t = Date.now();

  const t = String(text || '').trim().toLowerCase();
  if (['stop', 'menu', 'quitter', 'fin'].includes(t)) {
    bankerSessions.delete(phone);
    return `Entretien interrompu.\n\n${menuText()}`;
  }
  if (['bilan', 'evaluation', 'évaluation', 'terminer', 'conclure'].includes(t)) {
    if (s.history.filter((m) => m.role === 'user').length < 3) {
      return `Répondez d'abord à quelques questions (au moins 3) avant de demander votre *bilan*.`;
    }
    const ev = await banker.bankerEvaluate({ history: s.history });
    bankerSessions.delete(phone);
    const grid = (ev.grid || []).map((g) => `• ${g.critere} : *${g.note}/20*`).join('\n');
    const recos = (ev.recommandations || []).slice(0, 4).map((r) => `→ ${r}`).join('\n');
    const decision = ev.decision === 'favorable' ? '✅ avis favorable'
      : ev.decision === 'favorable_avec_reserves' ? '🟡 favorable avec réserves' : '🔴 à retravailler';
    return `🏦 *Bilan de votre entretien de financement*
Note globale : *${ev.global_score}/100* — ${decision}

${grid}

*À travailler avant de déposer votre dossier :*
${recos}

Déposez votre dossier ici : ${FRONT}/business/mes-projets
(Tapez *menu* pour les options.)`;
  }

  s.history.push({ role: 'user', content: String(text).slice(0, 1200) });
  const reply = await banker.bankerReply({ history: s.history });
  s.history.push({ role: 'assistant', content: reply });
  const nUser = s.history.filter((m) => m.role === 'user').length;
  const hint = nUser >= 4 ? '\n\n_(Tapez *bilan* pour votre évaluation, ou *stop* pour arrêter.)_' : '';
  return `🏦 ${reply}${hint}`;
}

async function aiAnswer(question) {
  const system = `Tu es un formateur en entrepreneuriat, expert du Gabon (FCFA, OHADA, financement).
Réponds sur WhatsApp : court (5-7 phrases max), concret, encourageant, avec un exemple gabonais si utile. Pas de markdown lourd.`;
  const user = `Question d'un entrepreneur : ${question}`;
  if (mistral.isConfigured()) return await mistral.chat({ system, user, temperature: 0.5, maxTokens: 500 });
  if (openai) {
    const c = await openai.chat.completions.create({
      model: 'gpt-4.1-mini',
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      temperature: 0.5, max_tokens: 500,
    });
    return c.choices?.[0]?.message?.content?.trim() || '';
  }
  return "L'assistant IA est momentanément indisponible. Réessayez plus tard.";
}

// Candidat (user_id + nom) à partir du numéro de téléphone
async function candidateByPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  const tail = digits.slice(-8); // 8 derniers chiffres (Gabon)
  if (!tail) return null;
  try {
    const { data: cands } = await supabase
      .from('formation_candidates')
      .select('user_id, full_name, phone')
      .not('phone', 'is', null)
      .limit(1000);
    return (cands || []).find(c => String(c.phone || '').replace(/\D/g, '').endsWith(tail)) || null;
  } catch (e) {
    console.warn('⚠️ candidateByPhone:', e.message);
    return null;
  }
}

// Progression formation à partir du numéro de téléphone
async function progressByPhone(phone) {
  const match = await candidateByPhone(phone);
  if (!match?.user_id) return { name: match?.full_name || null, passed: 0, found: !!match };
  try {
    const { data: rows } = await supabase
      .from('formation_progress')
      .select('id')
      .eq('user_id', match.user_id)
      .eq('passed', true);
    return { name: match.full_name || null, passed: (rows || []).length, found: true };
  } catch (e) {
    console.warn('⚠️ progressByPhone:', e.message);
    return null;
  }
}

// ---------- Révisions espacées sur WhatsApp (sessions en mémoire, TTL 15 min) ----------
const reviewSessions = new Map(); // phone -> { userId, queue, idx, good, t }
const REVIEW_TTL_MS = 15 * 60 * 1000;

function cleanReviewSessions() {
  const now = Date.now();
  for (const [k, s] of reviewSessions) if (now - s.t > REVIEW_TTL_MS) reviewSessions.delete(k);
}

function formatReviewQ(item, pos, total) {
  const opts = (item.options || []).map((o, i) => `${i + 1}. ${o}`).join('\n');
  return `🧠 *Révision ${pos}/${total}*
${item.question}

${opts}

_Répondez par le numéro (1-${(item.options || []).length}). *stop* pour quitter._`;
}

async function startReviewSession(phone) {
  cleanReviewSessions();
  const cand = await candidateByPhone(phone);
  if (!cand?.user_id) {
    return `🧠 Je ne trouve pas encore votre profil.
Créez votre compte et candidatez : ${FRONT}/formations
Vos questions ratées aux QCM reviendront ici en révision (J+1, J+3, J+7, J+21).`;
  }
  const queue = await reviewService.getDue(cand.user_id, 5);
  if (!queue.length) {
    return `🎉 Rien à réviser aujourd'hui — tout est à jour !
Continuez un module pour garder votre série : ${FRONT}/formations`;
  }
  reviewSessions.set(phone, { userId: cand.user_id, queue, idx: 0, good: 0, t: Date.now() });
  return formatReviewQ(queue[0], 1, queue.length);
}

async function reviewTurn(phone, text) {
  cleanReviewSessions();
  const s = reviewSessions.get(phone);
  if (!s) return null;
  s.t = Date.now();

  const t = String(text || '').trim().toLowerCase();
  if (['stop', 'menu', 'quitter', 'fin'].includes(t)) {
    reviewSessions.delete(phone);
    return `Révision interrompue.\n\n${menuText()}`;
  }

  const item = s.queue[s.idx];
  const n = parseInt(t, 10);
  if (!item || !Number.isInteger(n) || n < 1 || n > (item.options || []).length) {
    return `Répondez par le numéro de votre choix (1-${(item?.options || []).length || 4}), ou *stop* pour quitter.`;
  }

  const r = await reviewService.answerReview(s.userId, item.id, n - 1);
  let fb = r?.correct
    ? `✅ Correct !${r.mastered ? ' 🏆 Question maîtrisée.' : ` Prochaine révision dans ${r.nextInDays} j.`}`
    : `❌ La bonne réponse était : *${(item.options || [])[r?.correctIndex] || '—'}*. Elle reviendra demain.`;
  if (r?.explanation) fb += `\n💡 ${r.explanation}`;
  if (r?.correct) s.good += 1;

  s.idx += 1;
  if (s.idx >= s.queue.length) {
    const score = `${s.good}/${s.queue.length}`;
    reviewSessions.delete(phone);
    return `${fb}

🏁 *Révision terminée : ${score}* — votre série 🔥 continue !
(Tapez *6* pour une nouvelle série s'il en reste, ou *menu*.)`;
  }
  return `${fb}

${formatReviewQ(s.queue[s.idx], s.idx + 1, s.queue.length)}`;
}

// ---------- Micro-modules : se former entièrement sur WhatsApp ----------
const learnSessions = new Map(); // phone -> { stage, level, modules, moduleIdx, chunks, chunkIdx, quiz, qIdx, good, answers, userId, t }
const LEARN_TTL_MS = 30 * 60 * 1000;

function cleanLearnSessions() {
  const now = Date.now();
  for (const [k, s] of learnSessions) if (now - s.t > LEARN_TTL_MS) learnSessions.delete(k);
}

// Markdown des cours → mise en forme WhatsApp
function mdToWhatsApp(text) {
  return String(text || '')
    .replace(/^#{1,3}\s*(.+)$/gm, '*$1*')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/^>\s?/gm, '💡 ')
    .replace(/^- /gm, '• ')
    .replace(/`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function chunkText(text, size = 1300) {
  const paras = String(text || '').split(/\n\n+/);
  const chunks = [];
  let cur = '';
  for (const p of paras) {
    if (cur && (cur.length + p.length + 2) > size) { chunks.push(cur); cur = p; }
    else cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function formatLearnQ(q, pos, total) {
  const opts = (q.options || []).map((o, i) => `${i + 1}. ${o}`).join('\n');
  return `❓ *Question ${pos}/${total}*
${q.question}

${opts}

_Répondez par le numéro._`;
}

function moduleListText(s) {
  const list = s.modules.map((m, i) => `${i + 1}. ${m.title}`).join('\n');
  return `📚 *Niveau ${s.level} — choisissez un module :*
${list}

_Répondez par le numéro du module. *stop* pour quitter._`;
}

async function startLearnSession(phone) {
  cleanLearnSessions();
  bankerSessions.delete(phone); reviewSessions.delete(phone);
  learnSessions.set(phone, { stage: 'level', t: Date.now() });
  const tip = TIPS[Math.floor((Date.now() / 86400000)) % TIPS.length];
  return `🎓 *Formation Entrepreneur — sur WhatsApp*
Quel niveau voulez-vous suivre ?
1️⃣ Fondamentaux → financement jusqu'à 1 000 000 FCFA
2️⃣ Développement → jusqu'à 5 000 000 FCFA
3️⃣ Croissance → au-delà

💡 Astuce du jour : ${tip}

_Répondez 1, 2 ou 3. *stop* pour quitter._`;
}

async function learnTurn(phone, text) {
  cleanLearnSessions();
  const s = learnSessions.get(phone);
  if (!s) return null;
  s.t = Date.now();
  const t = String(text || '').trim().toLowerCase();

  if (['stop', 'menu', 'quitter', 'fin'].includes(t)) {
    learnSessions.delete(phone);
    return `Formation mise en pause — reprenez quand vous voulez (tapez *1*).\n\n${menuText()}`;
  }

  // 1) Choix du niveau
  if (s.stage === 'level') {
    const lvl = parseInt(t, 10);
    if (![1, 2, 3].includes(lvl)) return 'Répondez 1, 2 ou 3 (ou *stop*).';
    try {
      const { data } = await supabase
        .from('formation_courses')
        .select('id, title, summary, content, quiz, order_index')
        .eq('level', lvl)
        .eq('is_published', true)
        .order('order_index');
      if (!data || !data.length) {
        learnSessions.delete(phone);
        return `Le contenu du niveau ${lvl} arrive bientôt sur WhatsApp. En attendant :
👉 ${FRONT}/formations/niveau-${lvl}`;
      }
      s.level = lvl; s.modules = data; s.stage = 'module';
      return moduleListText(s);
    } catch {
      learnSessions.delete(phone);
      return `Petit souci technique — suivez la formation ici : ${FRONT}/formations/niveau-${lvl}`;
    }
  }

  // 2) Choix du module
  if (s.stage === 'module') {
    const n = parseInt(t, 10);
    if (!Number.isInteger(n) || n < 1 || n > s.modules.length) {
      return `Répondez par un numéro entre 1 et ${s.modules.length} (ou *stop*).`;
    }
    s.moduleIdx = n - 1;
    const m = s.modules[s.moduleIdx];
    s.chunks = chunkText(mdToWhatsApp(m.content));
    s.chunkIdx = Math.min(2, s.chunks.length);
    s.stage = 'reading';
    const out = [`📖 *${m.title}*`, ...s.chunks.slice(0, 2)];
    out.push(s.chunkIdx < s.chunks.length
      ? `_Tapez *suite* pour continuer (${s.chunks.length - s.chunkIdx} partie(s) restante(s)), ou *quiz* pour valider._`
      : `_Lecture terminée ! Tapez *quiz* pour valider ce module._`);
    return out;
  }

  // 3) Lecture par blocs
  if (s.stage === 'reading') {
    if (t === 'suite') {
      if (s.chunkIdx >= s.chunks.length) return `_Lecture déjà terminée ! Tapez *quiz* pour valider, ou *modules* pour la liste._`;
      const out = s.chunks.slice(s.chunkIdx, s.chunkIdx + 2);
      s.chunkIdx += out.length;
      out.push(s.chunkIdx < s.chunks.length
        ? `_*suite* pour continuer (${s.chunks.length - s.chunkIdx} restante(s)), ou *quiz* pour valider._`
        : `_Lecture terminée ! Tapez *quiz* pour valider ce module._`);
      return out;
    }
    if (t === 'modules') { s.stage = 'module'; return moduleListText(s); }
    if (t === 'quiz') {
      const m = s.modules[s.moduleIdx];
      const qs = m.quiz?.questions || [];
      if (!qs.length) return `Pas encore de QCM pour ce module. Tapez *modules* pour en choisir un autre.`;
      s.quiz = qs; s.qIdx = 0; s.good = 0; s.answers = [];
      s.userId = (await candidateByPhone(phone))?.user_id || null;
      s.stage = 'quiz';
      return formatLearnQ(qs[0], 1, qs.length);
    }
    return `Tapez *suite* (lecture), *quiz* (valider), *modules* (liste) ou *stop*.`;
  }

  // 4) QCM question par question
  if (s.stage === 'quiz') {
    const q = s.quiz[s.qIdx];
    const n = parseInt(t, 10);
    if (!Number.isInteger(n) || n < 1 || n > (q.options || []).length) {
      return `Répondez par le numéro (1-${(q.options || []).length}).`;
    }
    const correct = (n - 1) === q.correctIndex;
    if (correct) s.good += 1;
    s.answers.push(n - 1);
    let fb = correct ? '✅ Correct !' : `❌ La bonne réponse : *${q.options[q.correctIndex]}*`;
    if (q.explanation) fb += `\n💡 ${q.explanation}`;

    s.qIdx += 1;
    if (s.qIdx < s.quiz.length) return [fb, formatLearnQ(s.quiz[s.qIdx], s.qIdx + 1, s.quiz.length)];

    // Fin du QCM
    const m = s.modules[s.moduleIdx];
    const score = Math.round((s.good / s.quiz.length) * 100);
    const passScore = m.quiz?.passScore || 70;
    const passed = score >= passScore;
    let extra = '';
    if (s.userId) {
      try {
        // Les questions ratées partent en révision espacée (J+1, J+3, J+7, J+21)
        await reviewService.recordFailedQuestions(s.userId, m.id, s.level, s.quiz, s.answers);
        await reviewService.recordActivity(s.userId);
        if (passed) {
          await supabase.from('formation_progress').upsert({
            user_id: s.userId, module_id: m.id, level: s.level,
            passed: true, score, completed_at: new Date().toISOString(),
          }, { onConflict: 'user_id,module_id' });
          extra = '\n📈 Progression enregistrée sur votre compte — série 🔥 maintenue !';
        }
      } catch { /* best-effort */ }
    } else if (passed) {
      extra = `\n💡 Créez votre compte pour cumuler vos XP et préparer votre dossier de financement : ${FRONT}/formations`;
    }
    s.stage = 'module';
    return [
      `🏁 *QCM terminé : ${score} %* ${passed ? '— module validé ✅' : `— il faut ≥ ${passScore} %. Relisez le module et retentez !`}${extra}`,
      moduleListText(s),
    ];
  }
  return null;
}

async function replyFor(text, phone) {
  const t = String(text || '').trim().toLowerCase();

  // Entretien banquier en cours : tout message alimente la simulation
  if (bankerSessions.has(phone)) {
    const r = await bankerTurn(phone, text);
    if (r) return r;
  }

  // Session de révision en cours : les réponses numériques alimentent le quiz
  if (reviewSessions.has(phone)) {
    const r = await reviewTurn(phone, text);
    if (r) return r;
  }

  // Formation en cours : niveau → module → lecture → QCM
  if (learnSessions.has(phone)) {
    const r = await learnTurn(phone, text);
    if (r) return r;
  }

  if (t === '5' || t.includes('banquier') || t.includes('entretien') || t.includes('simul')) {
    return startBankerSession(phone);
  }

  if (t === '6' || t.startsWith('revis') || t.startsWith('révis')) {
    return await startReviewSession(phone);
  }

  if (['menu', 'bonjour', 'bonsoir', 'salut', 'start', 'aide', 'hello', 'hi', '0'].includes(t)) {
    return menuText();
  }

  if (t === '1' || t.startsWith('form')) {
    return await startLearnSession(phone);
  }

  if (t === '2' || t.includes('score') || t.includes('progress')) {
    const p = await progressByPhone(phone);
    if (!p || !p.found) {
      return `📊 Je ne trouve pas encore votre profil.
Créez votre compte et candidatez : ${FRONT}/formations
Puis revenez ici pour suivre votre progression.`;
    }
    const bonjour = p.name ? `Bonjour ${p.name.split(' ')[0]},` : 'Bonjour,';
    return `📊 ${bonjour}
Progression formation : *${p.passed}/${TOTAL_MODULES}* modules validés.
${p.passed >= TOTAL_MODULES ? '🏆 Parcours complet !' : "Continuez pour débloquer votre palier d'accompagnement."}
Votre Score Financement complet : ${FRONT}/business/mes-projets`;
  }

  if (t === '3' || t === 'question') {
    return `💬 Posez votre question directement (ex : "comment fixer le prix de mon plat ?") et je vous réponds.`;
  }

  if (t === '4' || t.includes('dossier') || t.includes('financ')) {
    return `📝 *Préparer un dossier de financement*
Générez votre business plan, votre plan d'action et votre dossier complet :
👉 ${FRONT}/business/mes-projets
(Tapez *menu* pour les options.)`;
  }

  // Sinon : réponse IA
  const answer = await aiAnswer(text);
  return `${answer}\n\n_(Tapez *menu* pour les options.)_`;
}

// Parse le payload WHAPI et répond à chaque message texte entrant
async function handleIncoming(payload) {
  // Bot de formation désactivé par l'admin → on n'envoie aucune réponse
  if (!(await getBotEnabled())) return;
  const messages = Array.isArray(payload?.messages) ? payload.messages : [];
  for (const m of messages) {
    try {
      if (m.from_me) continue;
      if (m.type && m.type !== 'text') {
        await whapi.sendWhatsAppMessage(m.from, menuText());
        continue;
      }
      const body = m.text?.body || m.body || '';
      const from = m.from || (m.chat_id ? String(m.chat_id).split('@')[0] : null);
      if (!from || !body) continue;
      const reply = await replyFor(body, from);
      // Une réponse peut être multi-messages (lecture de module par blocs)
      if (Array.isArray(reply)) {
        for (const part of reply) if (part) await whapi.sendWhatsAppMessage(from, part);
      } else if (reply) {
        await whapi.sendWhatsAppMessage(from, reply);
      }
    } catch (e) {
      console.error('❌ whatsapp-bot message:', e.message);
    }
  }
}

// Nomme les appels d'IA du bot dans le relevé des coûts.
const { withAiService } = require('./ai-usage-log');
module.exports = { handleIncoming: (...args) => withAiService('bot_whatsapp', () => handleIncoming(...args)), replyFor, getBotEnabled, setBotEnabled };
