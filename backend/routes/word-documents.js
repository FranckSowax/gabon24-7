/**
 * Papier à en-tête et CV : création facturée une fois, puis modifications et
 * téléchargements libres. Les données vivent dans project_documents.metadata.
 */
const express = require('express');
const sharp = require('sharp');
const { z } = require('zod');
const { supabase } = require('../supabase-config');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validation');
const { assertProjectAccess } = require('../middleware/project-access');
const { bill } = require('../middleware/bill');
const { setAiService } = require('../services/ai-usage-log');
const { LAYOUTS } = require('../services/letterhead-designs');
const { TEMPLATES, templateOf } = require('../services/cv-designs');
const { buildFile, writeCv, improveText, IMPROVE, summary } = require('../services/word-documents');

const router = express.Router();
router.use(requireAuth);

const BUCKET = 'due-diligence';
const TYPES = ['letterhead', 'cv'];

// Les caractères de contrôle rendraient le fichier Word illisible.
const str = (max) => z.string().max(max).transform((v) => v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim());
const opt = (max) => str(max).optional().default('');
const need = (max) => str(max).refine(Boolean, 'Champ obligatoire');
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const letterheadSchema = z.object({
  company: need(100), tagline: opt(150), legalForm: opt(120), rccm: opt(60), nif: opt(60),
  address: opt(200), phone: opt(60), email: opt(120), website: opt(120), footerNote: opt(200),
  color, layout: z.enum(LAYOUTS),
});

const identity = {
  template: z.preprocess(templateOf, z.enum(TEMPLATES)), color,
  fullName: need(100), phone: opt(60), email: opt(120), city: opt(100), link: opt(150),
  education: z.array(z.object({ degree: need(150), school: opt(150), place: opt(100), year: opt(40) })).max(10),
  languages: z.array(z.object({ name: need(50), level: opt(60) })).max(10),
  extras: z.array(need(120)).max(10),
};
const job = { role: need(120), company: opt(120), place: opt(100), start: opt(40), end: opt(40) };
const answersSchema = z.object({
  ...identity, target: need(120), offer: opt(3000), strengths: opt(1000), skills: opt(1000),
  experiences: z.array(z.object({ ...job, tasks: opt(1500) })).max(10),
});
const cvSchema = z.object({
  ...identity, headline: opt(150), profile: opt(1500), skills: z.array(need(100)).max(20),
  experiences: z.array(z.object({ ...job, bullets: z.array(need(400)).max(10) })).max(10),
});

const image = z.string().max(9_000_000).optional().nullable(); // data:image/…;base64
const createSchema = (data, projectId = z.string().uuid()) => z.object({ projectId, data, image, logoDocumentId: z.string().uuid().optional().nullable() });

const improveSchema = z.object({ field: z.enum(Object.keys(IMPROVE)), text: need(3000), context: opt(300) });
const MAX_IMPROVEMENTS = 40; // reformulations comprises dans le prix d'un CV

const fail = (status, message) => Object.assign(new Error(message), { status });
const handle = (fn) => (req, res, next) => fn(req, res, next).catch((error) => {
  if (!error.status) console.error('❌ Document Word :', error.message);
  res.status(error.status || 500).json({ success: false, error: error.status ? error.message : "Le document n'a pas pu être préparé. Réessayez." });
});

async function toImage(buffer, type) {
  try {
    const source = sharp(buffer, { limitInputPixels: 60_000_000 });
    if (!['png', 'jpeg', 'webp'].includes((await source.metadata()).format)) throw new Error('format');
    const upright = source.rotate();
    return type === 'cv'
      ? await upright.resize(480, 480, { fit: 'cover', position: 'attention' }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer()
      : await upright.resize(700, 400, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw fail(400, 'Image illisible. Utilisez un fichier PNG, JPG ou WebP.');
  }
}

/** Image envoyée, ou logo déjà créé dans le même projet. */
async function readImage({ image: dataUrl, logoDocumentId, projectId }, type) {
  if (dataUrl) {
    const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) throw fail(400, 'Image illisible. Utilisez un fichier PNG, JPG ou WebP.');
    return toImage(Buffer.from(match[1], 'base64'), type);
  }
  if (!logoDocumentId || type !== 'letterhead') return null;
  const { data: logo } = await supabase.from('project_documents').select('user_id, project_id, metadata').eq('id', logoDocumentId).maybeSingle();
  const path = logo?.metadata?.storage_path;
  // metadata est modifiable par le client : seul un visuel généré de ce projet est accepté.
  if (!logo || logo.project_id !== projectId || !/^illustration-logo-\d+\.png$/.test(String(path).slice(logo.user_id.length + 1)) || !String(path).startsWith(`${logo.user_id}/`)) {
    throw fail(404, 'Logo introuvable');
  }
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) throw fail(404, 'Logo introuvable');
  return toImage(Buffer.from(await data.arrayBuffer()), type);
}

async function storeImage(buffer, userId, type) {
  if (!buffer) return null;
  const path = `${userId}/word-image-${Date.now()}.${type === 'cv' ? 'jpg' : 'png'}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, buffer, { contentType: type === 'cv' ? 'image/jpeg' : 'image/png' });
  if (error) throw new Error(`image : ${error.message}`);
  return path;
}

const ownImage = (doc) => {
  const path = String(doc.metadata?.word_image || '');
  return path.startsWith(`${doc.user_id}/`) && /^word-image-\d+\.(png|jpg)$/.test(path.slice(doc.user_id.length + 1)) ? path : null;
};

async function loadImage(doc) {
  const path = ownImage(doc);
  if (!path) return null;
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) { console.warn('⚠️ Image du document Word absente :', error.message); return null; }
  const buffer = Buffer.from(await data.arrayBuffer());
  const { width, height } = await sharp(buffer).metadata();
  return { data: buffer, width, height, type: path.endsWith('.jpg') ? 'jpg' : 'png' };
}

async function view(doc) {
  const picture = await loadImage(doc);
  return {
    id: doc.id, type: doc.document_type, title: doc.title, data: doc.metadata.data,
    image: picture ? `data:image/${picture.type === 'jpg' ? 'jpeg' : 'png'};base64,${picture.data.toString('base64')}` : null,
  };
}

/** Un CV peut être créé sans projet : il n'appartient alors qu'à son auteur. */
async function canAccess(req, res, doc) {
  if (doc.project_id) return assertProjectAccess(req, res, doc.project_id);
  if (doc.user_id !== req.user.id) throw fail(404, 'Document introuvable');
  return true;
}

/** Accès au projet et image vérifiés avant tout débit. */
const prepare = (type) => handle(async (req, res, next) => {
  if (req.body.projectId && !(await assertProjectAccess(req, res, req.body.projectId))) return;
  req.picture = await readImage(req.body, type);
  next();
});

const titleOf = (type, data) => (type === 'cv' ? `CV – ${data.fullName}` : `Papier à en-tête – ${data.company}`);

const create = (type) => handle(async (req, res) => {
  const { projectId } = req.body;
  const data = type === 'cv' ? cvSchema.parse(await writeCv(req.body.data)) : req.body.data;
  const path = await storeImage(req.picture, req.user.id, type);
  const { data: doc, error } = await supabase.from('project_documents').insert({
    project_id: projectId || null, user_id: req.user.id, document_type: type,
    title: titleOf(type, data), content: summary(type, data), metadata: { data, word_image: path },
  }).select('*').single();
  if (error) throw new Error(error.message);
  res.json({ success: true, document: await view(doc) });
});

router.post('/letterhead', validateBody(createSchema(letterheadSchema)), prepare('letterhead'), bill('letterhead'), create('letterhead'));
router.post('/cv', validateBody(createSchema(answersSchema, z.string().uuid().optional().nullable())), prepare('cv'), bill('cv'), create('cv'));

/** Tous les CV de la personne, rattachés ou non à un projet. */
router.get('/mine/cv', handle(async (req, res) => {
  const { data, error } = await supabase.from('project_documents').select('id, title, project_id, created_at, updated_at')
    .eq('user_id', req.user.id).eq('document_type', 'cv').order('updated_at', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  res.json({ success: true, documents: data });
}));

router.param('id', (req, res, next, id) => handle(async () => {
  if (!z.string().uuid().safeParse(id).success) throw fail(404, 'Document introuvable');
  const { data: doc, error } = await supabase.from('project_documents').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!doc || !TYPES.includes(doc.document_type)) throw fail(404, 'Document introuvable');
  if (!(await canAccess(req, res, doc))) return;
  // Relu à chaque accès : metadata est aussi modifiable par la route générique des documents.
  const parsed = (doc.document_type === 'cv' ? cvSchema : letterheadSchema).safeParse(doc.metadata?.data);
  if (!parsed.success) throw fail(422, 'Ce document est endommagé.');
  req.doc = { ...doc, metadata: { ...doc.metadata, data: parsed.data } };
  next();
})(req, res, next));

router.get('/:id', handle(async (req, res) => res.json({ success: true, document: await view(req.doc) })));

/** Reformulation d'un champ, comprise dans le prix du CV. Rien n'est enregistré : la personne choisit. */
router.post('/cv/:id/improve', validateBody(improveSchema), handle(async (req, res) => {
  const { doc } = req;
  if (doc.document_type !== 'cv') throw fail(404, 'Document introuvable');
  const used = Number(doc.metadata.improvements) || 0;
  if (used >= MAX_IMPROVEMENTS) throw fail(429, `Vous avez utilisé les ${MAX_IMPROVEMENTS} reformulations comprises avec ce CV.`);
  setAiService('cv_reformulation');
  const text = await improveText(req.body.field, req.body.text, req.body.context);
  const { error } = await supabase.from('project_documents').update({ metadata: { ...doc.metadata, improvements: used + 1 } }).eq('id', doc.id).select('id').single();
  if (error) throw new Error(error.message);
  res.json({ success: true, text, left: MAX_IMPROVEMENTS - used - 1 });
}));

router.put('/:id', handle(async (req, res) => {
  const { doc } = req;
  const type = doc.document_type;
  const parsed = z.object({ data: type === 'cv' ? cvSchema : letterheadSchema, image, removeImage: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) throw fail(400, 'Vérifiez les champs : une valeur manque ou est trop longue.');
  const { data, removeImage } = parsed.data;
  const buffer = await readImage({ image: parsed.data.image }, type);
  const previous = ownImage(doc);
  const path = buffer ? await storeImage(buffer, doc.user_id, type) : (removeImage ? null : previous);
  const { data: saved, error } = await supabase.from('project_documents').update({
    title: titleOf(type, data), content: summary(type, data),
    metadata: { ...doc.metadata, data, word_image: path }, updated_at: new Date().toISOString(),
  }).eq('id', doc.id).select('*').single();
  if (error) throw new Error(error.message);
  if (previous && previous !== path) await supabase.storage.from(BUCKET).remove([previous]);
  res.json({ success: true, document: await view(saved) });
}));

router.delete('/:id', handle(async (req, res) => {
  const { doc } = req;
  if (doc.user_id !== req.user.id) throw fail(403, 'Seul son auteur peut supprimer ce document.');
  const { error } = await supabase.from('project_documents').delete().eq('id', doc.id);
  if (error) throw new Error(error.message);
  const path = ownImage(doc);
  if (path) await supabase.storage.from(BUCKET).remove([path]);
  res.json({ success: true });
}));

router.get('/:id/file', handle(async (req, res) => {
  const buffer = await buildFile(req.doc.document_type, req.doc.metadata.data, await loadImage(req.doc));
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Disposition': 'attachment; filename="document.docx"',
    'Cache-Control': 'private, no-store',
  }).send(buffer);
}));

module.exports = router;
