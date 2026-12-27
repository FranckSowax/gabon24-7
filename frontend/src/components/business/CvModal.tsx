'use client'

import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, Loader2, Plus, Printer, Save, Sparkles, Trash2 } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useServicePrices } from '@/lib/service-prices'
import { createWordDocument, CvAnswers, CvData, CvEducation, CvField, CvTemplate, downloadWordDocument, getWordDocument, improveCvText, saveWordDocument, WordDocument } from '@/lib/word-documents'
import { CvSheet, Fit, printableHtml, TemplatePicker } from './CvPreview'
import { Button, ColorPicker, Field, ImagePicker, Shell, useTask } from './WordDocumentShell'

const EMPTY: CvAnswers = {
  template: 'direction', color: '#1e3a5f', fullName: '', phone: '', email: '', city: '', link: '',
  target: '', offer: '', strengths: '', skills: '', experiences: [], education: [], languages: [{ name: 'Français', level: '' }], extras: [],
}
const JOB = { role: '', company: '', place: '', start: '', end: '' }
const STEPS = ['Vous', 'Poste visé', 'Expériences', 'Formation', 'Compétences', 'Style']
const lines = (value: string) => value.split('\n')
const clean = (values: string[]) => values.map((v) => v.trim()).filter(Boolean)

/** Liste d'éléments que l'on ajoute, modifie ou retire. */
function Items<T>({ label, items, empty, max = 10, onChange, render }: {
  label: string; items: T[]; empty: T; max?: number; onChange: (items: T[]) => void
  render: (item: T, set: (patch: Partial<T>) => void) => React.ReactNode
}) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">{label} {i + 1}</span>
            <button type="button" aria-label={`Retirer ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))} className="p-2 rounded-lg text-red-700 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button>
          </div>
          {render(item, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))))}
        </div>
      ))}
      {items.length < max && <Button secondary onClick={() => onChange([...items, { ...empty }])}><Plus className="w-4 h-4" />Ajouter : {label.toLowerCase()}</Button>}
    </div>
  )
}

const Two = ({ children }: { children: React.ReactNode }) => <div className="grid sm:grid-cols-2 gap-3">{children}</div>

type Common = Pick<CvAnswers, 'fullName' | 'phone' | 'email' | 'city' | 'link' | 'education' | 'languages' | 'template' | 'color'>
type Patch = (patch: Partial<Common>) => void

const Identity = ({ d, set }: { d: Common; set: Patch }) => (
  <Two>
    <Field label="Nom et prénom" required value={d.fullName} onChange={(fullName) => set({ fullName })} />
    <Field label="Téléphone" type="tel" max={60} value={d.phone} onChange={(phone) => set({ phone })} />
    <Field label="E-mail" type="email" max={120} value={d.email} onChange={(email) => set({ email })} />
    <Field label="Ville" value={d.city} onChange={(city) => set({ city })} />
    <Field label="Lien (LinkedIn, site)" max={150} value={d.link} onChange={(link) => set({ link })} />
  </Two>
)

const JobFields = ({ x, set }: { x: typeof JOB; set: (patch: Partial<typeof JOB>) => void }) => (
  <Two>
    <Field label="Poste occupé" required max={120} value={x.role} onChange={(role) => set({ role })} />
    <Field label="Entreprise" max={120} value={x.company} onChange={(company) => set({ company })} />
    <Field label="Début" placeholder="Ex : janvier 2022" max={40} value={x.start} onChange={(start) => set({ start })} />
    <Field label="Fin" placeholder="Ex : aujourd'hui" max={40} value={x.end} onChange={(end) => set({ end })} />
    <Field label="Lieu" value={x.place} onChange={(place) => set({ place })} />
  </Two>
)

const Education = ({ d, set }: { d: Common; set: Patch }) => (
  <Items<CvEducation> label="Formation" items={d.education} empty={{ degree: '', school: '', place: '', year: '' }} onChange={(education) => set({ education })}
    render={(e, up) => (
      <Two>
        <Field label="Diplôme ou formation" required max={150} value={e.degree} onChange={(degree) => up({ degree })} />
        <Field label="Établissement" max={150} value={e.school} onChange={(school) => up({ school })} />
        <Field label="Année" max={40} value={e.year} onChange={(year) => up({ year })} />
        <Field label="Lieu" value={e.place} onChange={(place) => up({ place })} />
      </Two>
    )} />
)

const Languages = ({ d, set }: { d: Common; set: Patch }) => (
  <Items label="Langue" items={d.languages} empty={{ name: '', level: '' }} onChange={(languages) => set({ languages })}
    render={(l, up) => (
      <Two>
        <Field label="Langue" required max={50} value={l.name} onChange={(name) => up({ name })} />
        <Field label="Niveau" placeholder="Ex : courant" max={60} value={l.level} onChange={(level) => up({ level })} />
      </Two>
    )} />
)

/** Champ avec une proposition de l'IA, que la personne accepte ou refuse. */
function AiField({ id, field, context, value, onChange, onError, ...props }: {
  id: string; field: CvField; context: string; label: string; value: string; rows?: number; max?: number
  onChange: (value: string) => void; onError: (message: string | null) => void
}) {
  const [state, setState] = useState<{ busy?: boolean; proposal?: string; source?: string }>({})
  const ask = async () => {
    setState({ busy: true })
    onError(null)
    try { setState({ proposal: await improveCvText(id, field, value, context), source: value }) } catch (e) { setState({}); onError(e instanceof Error ? e.message : 'La reformulation a échoué. Réessayez.') }
  }
  const small = 'px-3 py-1.5 rounded-lg text-sm font-semibold'
  return (
    <div>
      <Field {...props} value={value} onChange={onChange} />
      {state.proposal === undefined || state.source !== value
        ? <button type="button" disabled={state.busy || !value.trim()} onClick={ask} className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#4d553e] hover:underline disabled:opacity-50 disabled:no-underline">
            {state.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{state.busy ? 'Reformulation…' : "Reformuler avec l'IA"}
          </button>
        : <div role="status" className="mt-2 p-3 rounded-lg border border-[#697357] bg-[#f6f7f2]">
            <p className="text-xs font-semibold text-[#4d553e]">Proposition de l&apos;IA, à relire</p>
            <p className="mt-1 text-sm text-slate-900 whitespace-pre-line">{state.proposal}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => { onChange(state.proposal as string); setState({}) }} className={`${small} bg-[#4d553e] text-white hover:bg-[#3a4030]`}>Utiliser</button>
              <button type="button" onClick={() => setState({})} className={`${small} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>Garder mon texte</button>
            </div>
          </div>}
    </div>
  )
}

/** Réponses gardées dans l'onglet : quitter la page ne les efface plus. */
const readDraft = (key: string): CvAnswers | null => {
  try { const saved = JSON.parse(sessionStorage.getItem(key) || 'null'); return saved ? { ...EMPTY, ...saved } : null } catch { return null }
}

export default function CvModal({ projectId, documentId, template, color, onClose, onSaved }: {
  projectId?: string; documentId?: string | null; template?: CvTemplate; color?: string; onClose: () => void; onSaved: () => void
}) {
  const prices = useServicePrices()
  const price = prices.cv ?? 25
  const { busy, error, setError, run } = useTask()
  const [step, setStep] = useState(0)
  const { user } = useAuth()
  const draftKey = `cv-reponses-${user?.id}-${projectId || 'perso'}`
  const [a, setA] = useState<CvAnswers>(() => ({ ...((!documentId && readDraft(draftKey)) || EMPTY), ...(template && { template }), ...(color && { color }) }))
  const [doc, setDoc] = useState<WordDocument<CvData> | null>(null)
  const [cv, setCv] = useState<CvData | null>(null)
  const [image, setImage] = useState<string | null>(null)
  const page = useRef<HTMLDivElement>(null)
  const ask = (patch: Partial<CvAnswers>) => setA((prev) => ({ ...prev, ...patch }))
  const edit = (patch: Partial<CvData>) => setCv((prev) => (prev ? { ...prev, ...patch } : prev))

  const show = (next: WordDocument<CvData>) => { setDoc(next); setCv(next.data); setImage(next.image) }
  useEffect(() => {
    if (documentId) run('Ouverture…', async () => show(await getWordDocument<CvData>(documentId)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId])

  const dirty = !!doc && !!cv && (JSON.stringify(cv) !== JSON.stringify(doc.data) || image !== doc.image)
  useEffect(() => {
    if (documentId || doc) return
    try { sessionStorage.setItem(draftKey, JSON.stringify(a)) } catch { /* stockage plein ou refusé */ }
  }, [a, doc, documentId, draftKey])

  // Le bouton « retour » du navigateur ferme cette fenêtre au lieu de quitter la page.
  const leave = useRef<() => void>(() => {})
  const confirmed = useRef(false)
  const mayClose = () => !dirty || window.confirm('Fermer sans enregistrer vos modifications ?')
  const mark = () => window.history.pushState({ ...window.history.state, giDialog: true }, '')
  leave.current = () => {
    if (busy && !confirmed.current) { mark(); return }
    if (confirmed.current || mayClose()) onClose()
    else mark()
  }
  useEffect(() => {
    if (!window.history.state?.giDialog) mark()
    const onPop = () => { if (!window.history.state?.giDialog) leave.current() }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const close = () => {
    if (!mayClose()) return
    confirmed.current = true
    if (window.history.state?.giDialog) window.history.back()
    else onClose()
  }

  const generate = () => run('Rédaction de votre CV… cela peut prendre une minute.', async () => {
    show(await createWordDocument<CvData>('cv', {
      projectId, image,
      data: { ...a, languages: a.languages.filter((l) => l.name.trim()), education: a.education.filter((e) => e.degree.trim()), experiences: a.experiences.filter((x) => x.role.trim()), extras: clean(a.extras) },
    }))
    try { sessionStorage.removeItem(draftKey) } catch { /* sans effet */ }
    onSaved()
  })

  const persist = async () => {
    if (!doc || !cv) throw new Error('Aucun CV ouvert.')
    if (!dirty) return doc
    const data = {
      ...cv, skills: clean(cv.skills), extras: clean(cv.extras),
      languages: cv.languages.filter((l) => l.name.trim()), education: cv.education.filter((e) => e.degree.trim()),
      experiences: cv.experiences.filter((x) => x.role.trim()).map((x) => ({ ...x, bullets: clean(x.bullets) })),
    }
    const saved = await saveWordDocument<CvData>(doc.id, { data, image: image !== doc.image ? image : null, removeImage: !image })
    show(saved)
    onSaved()
    return saved
  }

  const print = () => {
    const html = page.current?.innerHTML
    const w = html && window.open('', '_blank')
    if (!w || !cv) { setError('Autorisez les fenêtres pop-up pour enregistrer le PDF.'); return }
    w.document.write(printableHtml(html, cv))
    w.document.title = doc?.title || 'CV'
    w.document.close()
    setTimeout(() => { w.focus(); w.print() }, 300)
  }

  if (doc && cv) {
    return (
      <Shell title="Votre CV" subtitle="Enregistré dans Mon profil, onglet Mes documents. Modifications gratuites." busy={busy} error={error} onClose={close}
        footer={<>
          <Button secondary onClick={() => run('Enregistrement…', async () => { await persist() })} disabled={!dirty || !cv.fullName.trim()}><Save className="w-4 h-4" />{dirty ? 'Enregistrer' : 'Enregistré'}</Button>
          <Button secondary onClick={print}><Printer className="w-4 h-4" />PDF</Button>
          <Button disabled={!cv.fullName.trim()} onClick={() => run('Préparation du fichier Word…', async () => { const d = await persist(); await downloadWordDocument(d.id, d.title) })}><Download className="w-4 h-4" />Word</Button>
        </>}>
        <div className="grid grid-cols-1 lg:grid-cols-2">
          <div className="p-4 sm:p-6 space-y-5 order-2 lg:order-1">
            <details open className="group">
              <summary className="cursor-pointer text-sm font-medium text-slate-700 mb-3">Modèle</summary>
              <TemplatePicker d={cv} image={image} value={cv.template} onChange={(next) => edit({ template: next })} className="grid-cols-3" />
            </details>
            <ColorPicker value={cv.color} onChange={(color) => edit({ color })} />
            <ImagePicker label="Photo (facultative)" image={image} onChange={setImage} onError={setError} />
            <Identity d={cv} set={edit} />
            <AiField id={doc.id} field="headline" context={cv.headline} onError={setError} label="Titre du CV" max={150} value={cv.headline} onChange={(headline) => edit({ headline })} />
            <AiField id={doc.id} field="profile" context={cv.headline} onError={setError} label="Profil" rows={4} max={1500} value={cv.profile} onChange={(profile) => edit({ profile })} />
            <Items label="Expérience" items={cv.experiences} empty={{ ...JOB, bullets: [] as string[] }} onChange={(experiences) => edit({ experiences })}
              render={(x, up) => <>
                <JobFields x={x} set={up} />
                <AiField id={doc.id} field="bullets" context={x.role} onError={setError} label="Missions (une par ligne)" rows={4} max={3000} value={x.bullets.join('\n')} onChange={(v) => up({ bullets: lines(v).slice(0, 10) })} />
              </>} />
            <Education d={cv} set={edit} />
            <AiField id={doc.id} field="skills" context={cv.headline} onError={setError} label="Compétences (une par ligne)" rows={5} max={1500} value={cv.skills.join('\n')} onChange={(v) => edit({ skills: lines(v).slice(0, 20) })} />
            <Languages d={cv} set={edit} />
            <Field label="Autres informations (une par ligne)" rows={3} max={1000} value={cv.extras.join('\n')} onChange={(v) => edit({ extras: lines(v).slice(0, 10) })} />
          </div>
          <div className="bg-slate-200 p-3 sm:p-6 order-1 lg:order-2"><Fit innerRef={page} className="shadow-lg lg:sticky lg:top-6"><CvSheet d={cv} image={image} /></Fit></div>
        </div>
      </Shell>
    )
  }

  const missing = [!a.fullName.trim(), !a.target.trim()][step] || false
  return (
    <Shell title="Créer un CV moderne" subtitle={`Étape ${step + 1} sur ${STEPS.length} : ${STEPS[step]}`} busy={busy} error={error} onClose={close}
      footer={<>
        <span className="mr-auto text-xs text-slate-600">{price} crédits, débités à la création. Modifications gratuites.</span>
        {step > 0 && <Button secondary onClick={() => setStep(step - 1)}><ArrowLeft className="w-4 h-4" />Retour</Button>}
        {step < STEPS.length - 1
          ? <Button disabled={missing || !!documentId} onClick={() => setStep(step + 1)}>Continuer<ArrowRight className="w-4 h-4" /></Button>
          : <Button onClick={generate}><Sparkles className="w-4 h-4" />Créer mon CV ({price} crédits)</Button>}
      </>}>
      <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="flex gap-1" aria-hidden="true">{STEPS.map((s, i) => <div key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-[#4d553e]' : 'bg-slate-200'}`} />)}</div>
        {step === 0 && <><Identity d={a} set={ask} /><ImagePicker label="Photo (facultative)" image={image} onChange={setImage} onError={setError} /></>}
        {step === 1 && <>
          <Field label="Quel poste recherchez-vous ?" required max={120} placeholder="Ex : assistante comptable" value={a.target} onChange={(target) => ask({ target })} />
          <Field label="Avez-vous une offre d'emploi ? Collez-la ici" rows={5} max={3000} value={a.offer} onChange={(offer) => ask({ offer })} />
          <Field label="Quels sont vos points forts pour ce poste ?" rows={3} max={1000} value={a.strengths} onChange={(strengths) => ask({ strengths })} />
        </>}
        {step === 2 && <>
          <p className="text-sm text-slate-600">Commencez par la plus récente. Stages et petits travaux comptent aussi. Sans expérience, passez à l&apos;étape suivante.</p>
          <Items label="Expérience" items={a.experiences} empty={{ ...JOB, tasks: '' }} onChange={(experiences) => ask({ experiences })}
            render={(x, up) => <>
              <JobFields x={x} set={up} />
              <Field label="Que faisiez-vous ? Quels résultats ?" rows={4} max={1500} placeholder="Avec vos mots : l'IA mettra en forme, sans rien inventer." value={x.tasks} onChange={(tasks) => up({ tasks })} />
            </>} />
        </>}
        {step === 3 && <Education d={a} set={ask} />}
        {step === 4 && <>
          <Field label="Vos compétences et outils" rows={3} max={1000} placeholder="Ex : Excel, caisse, accueil des clients" value={a.skills} onChange={(skills) => ask({ skills })} />
          <Languages d={a} set={ask} />
          <Field label="Autres informations (une par ligne)" rows={3} max={1000} placeholder={'Permis B\nBénévolat'} value={a.extras.join('\n')} onChange={(v) => ask({ extras: lines(v).slice(0, 10) })} />
        </>}
        {step === 5 && <>
          <TemplatePicker value={a.template} color={a.color} onChange={(next) => ask({ template: next })} />
          <ColorPicker value={a.color} onChange={(color) => ask({ color })} />
          <p className="text-sm text-slate-600">Vous pourrez tout changer ensuite, y compris le modèle et la couleur, et demander à l&apos;IA de reformuler chaque texte. Votre nom et vos coordonnées ne sont pas envoyés à l&apos;IA.</p>
        </>}
      </div>
    </Shell>
  )
}
