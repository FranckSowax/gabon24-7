'use client'

import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download, Plus, Printer, Save, Sparkles, Trash2 } from 'lucide-react'
import { useServicePrices } from '@/lib/service-prices'
import { createWordDocument, CvAnswers, CvData, CvEducation, downloadWordDocument, getWordDocument, saveWordDocument, WordDocument } from '@/lib/word-documents'
import { Button, Choice, ColorPicker, Field, ImagePicker, Shell, useTask } from './WordDocumentShell'

const EMPTY: CvAnswers = {
  template: 'moderne', color: '#1e3a5f', fullName: '', phone: '', email: '', city: '', link: '',
  target: '', offer: '', strengths: '', skills: '', experiences: [], education: [], languages: [{ name: 'Français', level: '' }], extras: [],
}
const JOB = { role: '', company: '', place: '', start: '', end: '' }
const STEPS = ['Vous', 'Poste visé', 'Expériences', 'Formation', 'Compétences', 'Style']
const TEMPLATES: { value: CvData['template']; label: string }[] = [{ value: 'moderne', label: 'Moderne (colonne colorée)' }, { value: 'epure', label: 'Épuré (une colonne)' }]
const lines = (value: string) => value.split('\n')
const clean = (values: string[]) => values.map((v) => v.trim()).filter(Boolean)
const years = (x: { start: string; end: string }) => [x.start, x.end].filter(Boolean).join(' – ')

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

/** Aperçu du CV, aussi utilisé pour l'impression : styles en ligne uniquement. */
function Preview({ d, image }: { d: CvData; image: string | null }) {
  const modern = d.template === 'moderne'
  const h = (label: string, light = false) => (
    <h2 style={{ fontSize: 14, fontWeight: 700, textTransform: 'uppercase', color: light ? '#fff' : d.color, borderBottom: `1px solid ${light ? '#fff' : d.color}`, margin: '18px 0 7px', paddingBottom: 3 }}>{label}</h2>
  )
  const contact = clean([d.phone, d.email, d.city, d.link])
  const languages = d.languages.map((l) => [l.name, l.level].filter(Boolean).join(' : ')).filter(Boolean)
  const skills = clean(d.skills)
  const extras = clean(d.extras)
  // eslint-disable-next-line @next/next/no-img-element
  const photo = image && <img src={image} alt="" style={{ width: 120, height: 120, objectFit: 'cover', display: 'block', margin: modern ? '0 auto 10px' : 0 }} />
  const aside = (label: string, values: string[]) => values.length > 0 && <>{h(label, true)}{values.map((v, i) => <div key={i} style={{ marginBottom: 4 }}>{v}</div>)}</>
  const row = (label: string, values: string[]) => values.length > 0 && <>{h(label)}<div>{values.join('  •  ')}</div></>
  return (
    <div style={{ width: 794, minHeight: 1120, background: '#fff', color: '#1f2937', font: '13px/1.45 Calibri, Carlito, Arial, sans-serif', display: 'flex', overflowWrap: 'anywhere' }}>
      {modern && (
        <div style={{ width: 230, flexShrink: 0, background: d.color, color: '#fff', padding: 20 }}>
          {photo}{aside('Contact', contact)}{aside('Compétences', skills)}{aside('Langues', languages)}{aside('À savoir', extras)}
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0, padding: modern ? '20px 28px' : '44px 52px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <h1 style={{ fontSize: 31, fontWeight: 700, color: d.color, margin: 0, lineHeight: 1.15 }}>{d.fullName}</h1>
            <div style={{ fontSize: 17, color: '#555' }}>{d.headline}</div>
            {!modern && <div style={{ color: '#555' }}>{contact.join('  •  ')}</div>}
          </div>
          {!modern && photo}
        </div>
        {d.profile && <>{h('Profil')}<p style={{ margin: 0 }}>{d.profile}</p></>}
        {d.experiences.length > 0 && h('Expérience professionnelle')}
        {d.experiences.map((x, i) => (
          <div key={i} style={{ marginBottom: 9, breakInside: 'avoid' }}>
            <div><strong>{x.role}</strong> <span style={{ color: '#666', fontSize: 12 }}>{years(x)}</span></div>
            <div style={{ color: d.color, fontStyle: 'italic' }}>{[x.company, x.place].filter(Boolean).join(', ')}</div>
            <ul style={{ margin: '3px 0 0', paddingLeft: 20, listStyle: 'disc' }}>{clean(x.bullets).map((b, j) => <li key={j}>{b}</li>)}</ul>
          </div>
        ))}
        {d.education.length > 0 && h('Formation')}
        {d.education.map((e, i) => (
          <div key={i} style={{ marginBottom: 6, breakInside: 'avoid' }}>
            <div><strong>{e.degree}</strong> <span style={{ color: '#666', fontSize: 12 }}>{e.year}</span></div>
            <div style={{ color: '#555' }}>{[e.school, e.place].filter(Boolean).join(', ')}</div>
          </div>
        ))}
        {!modern && <>{row('Compétences', skills)}{row('Langues', languages)}{row('Informations complémentaires', extras)}</>}
      </div>
    </div>
  )
}

/** Réduit la page A4 à la largeur disponible. */
function Fit({ children, innerRef }: { children: React.ReactNode; innerRef: React.RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ scale: 0.5, height: 560 })
  useEffect(() => {
    const update = () => {
      if (!box.current || !innerRef.current) return
      const scale = Math.min(1, box.current.clientWidth / 794)
      setSize({ scale, height: innerRef.current.offsetHeight * scale })
    }
    const observer = new ResizeObserver(update)
    if (box.current) observer.observe(box.current)
    if (innerRef.current) observer.observe(innerRef.current)
    return () => observer.disconnect()
  }, [innerRef])
  return (
    <div ref={box} className="w-full max-w-[794px] mx-auto overflow-hidden shadow-lg" style={{ height: size.height }}>
      <div ref={innerRef} style={{ width: 794, transform: `scale(${size.scale})`, transformOrigin: 'top left' }}>{children}</div>
    </div>
  )
}

export default function CvModal({ projectId, documentId, onClose, onSaved }: {
  projectId?: string; documentId?: string | null; onClose: () => void; onSaved: () => void
}) {
  const prices = useServicePrices()
  const price = prices.cv ?? 25
  const { busy, error, setError, run } = useTask()
  const [step, setStep] = useState(0)
  const [a, setA] = useState<CvAnswers>(EMPTY)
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
  const started = !doc && JSON.stringify(a) !== JSON.stringify(EMPTY)
  const close = () => {
    const warning = dirty ? 'Fermer sans enregistrer vos modifications ?' : started ? 'Fermer et perdre vos réponses ?' : ''
    if (!warning || window.confirm(warning)) onClose()
  }

  const generate = () => run('Rédaction de votre CV… cela peut prendre une minute.', async () => {
    show(await createWordDocument<CvData>('cv', {
      projectId, image,
      data: { ...a, languages: a.languages.filter((l) => l.name.trim()), education: a.education.filter((e) => e.degree.trim()), experiences: a.experiences.filter((x) => x.role.trim()), extras: clean(a.extras) },
    }))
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
    if (!w) { setError('Autorisez les fenêtres pop-up pour enregistrer le PDF.'); return }
    w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title></title><style>@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0}</style></head><body>${html}</body></html>`)
    w.document.title = doc?.title || 'CV'
    w.document.close()
    setTimeout(() => { w.focus(); w.print() }, 300)
  }

  if (doc && cv) {
    return (
      <Shell title="Votre CV" subtitle="Relisez et modifiez tout ce que vous voulez : c'est gratuit." busy={busy} error={error} onClose={close}
        footer={<>
          <Button secondary onClick={() => run('Enregistrement…', async () => { await persist() })} disabled={!dirty || !cv.fullName.trim()}><Save className="w-4 h-4" />{dirty ? 'Enregistrer' : 'Enregistré'}</Button>
          <Button secondary onClick={print}><Printer className="w-4 h-4" />PDF</Button>
          <Button disabled={!cv.fullName.trim()} onClick={() => run('Préparation du fichier Word…', async () => { const d = await persist(); await downloadWordDocument(d.id, d.title) })}><Download className="w-4 h-4" />Word</Button>
        </>}>
        <div className="grid grid-cols-1 lg:grid-cols-2">
          <div className="p-4 sm:p-6 space-y-5 order-2 lg:order-1">
            <Choice label="Modèle" value={cv.template} options={TEMPLATES} onChange={(template) => edit({ template })} />
            <ColorPicker value={cv.color} onChange={(color) => edit({ color })} />
            <ImagePicker label="Photo (facultative)" image={image} onChange={setImage} onError={setError} />
            <Identity d={cv} set={edit} />
            <Field label="Titre du CV" max={150} value={cv.headline} onChange={(headline) => edit({ headline })} />
            <Field label="Profil" rows={4} max={1500} value={cv.profile} onChange={(profile) => edit({ profile })} />
            <Items label="Expérience" items={cv.experiences} empty={{ ...JOB, bullets: [] as string[] }} onChange={(experiences) => edit({ experiences })}
              render={(x, up) => <>
                <JobFields x={x} set={up} />
                <Field label="Missions (une par ligne)" rows={4} max={3000} value={x.bullets.join('\n')} onChange={(v) => up({ bullets: lines(v).slice(0, 10) })} />
              </>} />
            <Education d={cv} set={edit} />
            <Field label="Compétences (une par ligne)" rows={5} max={1500} value={cv.skills.join('\n')} onChange={(v) => edit({ skills: lines(v).slice(0, 20) })} />
            <Languages d={cv} set={edit} />
            <Field label="Autres informations (une par ligne)" rows={3} max={1000} value={cv.extras.join('\n')} onChange={(v) => edit({ extras: lines(v).slice(0, 10) })} />
          </div>
          <div className="bg-slate-200 p-3 sm:p-6 order-1 lg:order-2"><Fit innerRef={page}><Preview d={cv} image={image} /></Fit></div>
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
          <Choice label="Modèle" value={a.template} options={TEMPLATES} onChange={(template) => ask({ template })} />
          <ColorPicker value={a.color} onChange={(color) => ask({ color })} />
          <p className="text-sm text-slate-600">Vous pourrez tout changer ensuite, y compris le modèle et la couleur. Votre nom et vos coordonnées ne sont pas envoyés à l&apos;IA.</p>
        </>}
      </div>
    </Shell>
  )
}
