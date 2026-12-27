'use client'

import React, { useEffect, useRef, useState } from 'react'
import { artwork, contacts, DESIGNS, initials, joined, lists, nameSize, palette, period, templateOf, TEMPLATES } from '@/lib/cv-designs'
import type { CvData, CvTemplate } from '@/lib/word-documents'

const PAGE_HEIGHT = 1122.5 // A4 à 96 points par pouce
const MUTED = '#5b6472'
const HAIRLINE = '#d5dae1'
const mm = (value: number) => `${value}mm`
const FONTS = { serif: "Georgia, 'Times New Roman', serif", sans: "Calibri, Carlito, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif" }

/** Personne fictive, pour montrer les modèles. */
export const SAMPLE: CvData = {
  template: 'direction', color: '#1e3a5f', fullName: 'Prénom Nom', phone: '+241 00 00 00 00', email: 'prenom.nom@exemple.ga', city: 'Libreville', link: '',
  headline: 'Responsable comptable et financier',
  profile: "À l'aise avec la clôture mensuelle, le suivi de trésorerie et les déclarations fiscales. Habitude du travail avec les banques et les fournisseurs. Recherche un poste de responsable dans une entreprise en croissance.",
  skills: ['Clôture comptable', 'Suivi de trésorerie', 'Déclarations fiscales', 'Excel avancé', "Encadrement d'équipe"],
  languages: [{ name: 'Français', level: 'courant' }, { name: 'Anglais', level: 'professionnel' }],
  extras: ['Permis B', 'Bénévolat associatif'],
  experiences: [
    { role: 'Responsable comptable', company: 'Société Exemple', place: 'Libreville', start: '2022', end: "aujourd'hui", bullets: ['Pilote la clôture mensuelle et le rapprochement des comptes bancaires.', 'Prépare les déclarations fiscales et sociales.', 'Encadre deux assistants et répartit les dossiers.'] },
    { role: 'Comptable', company: 'Entreprise Modèle', place: 'Port-Gentil', start: '2018', end: '2022', bullets: ['Tient la comptabilité des fournisseurs et des clients.', 'Suit les règlements et relance les factures en retard.'] },
    { role: 'Assistant comptable, stage', company: 'Cabinet Exemple', place: 'Libreville', start: '2017', end: '2018', bullets: ['Classe et saisit les pièces comptables.'] },
  ],
  education: [{ degree: 'Master en comptabilité et finance', school: 'Université Exemple', place: 'Libreville', year: '2017' }, { degree: 'Licence en gestion', school: 'Institut Modèle', place: 'Libreville', year: '2015' }],
}

/** Page du CV, aussi utilisée pour le PDF : styles en ligne uniquement. Le fichier Word suit les mêmes mesures. */
export function CvSheet({ d, image }: { d: CvData; image: string | null }) {
  const body = useRef<HTMLTableElement>(null)
  const [pages, setPages] = useState(1)
  useEffect(() => {
    if (body.current) setPages(Math.max(1, Math.ceil((body.current.offsetHeight - 2) / PAGE_HEIGHT)))
  }, [d, image])

  const template = templateOf(d.template)
  const design = DESIGNS[template]
  const p = palette(d.color)
  const side = design.side
  const band = design.head === 'band'
  const inMain = design.head === 'main' && !!side
  const centered = design.head === 'center'
  const photoInSide = !!image && design.photo === 'round' && !!side
  const contact = contacts(d)

  const photo = (size: number, round = false) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image as string} alt="" style={{ width: mm(size), height: mm(size), objectFit: 'cover', display: 'block', flexShrink: 0, borderRadius: round ? '50%' : 0 }} />
  )
  const heading = (label: string, first = false, onDark = false) => (
    <h2 style={{ fontSize: '10pt', lineHeight: 1.25, fontWeight: 700, letterSpacing: '1.2pt', textTransform: 'uppercase', textAlign: design.serif ? 'center' : 'left', color: onDark ? p.onDark : p.ink, borderBottom: `0.75pt solid ${onDark ? p.mid : HAIRLINE}`, margin: `${first ? 0 : '15pt'} 0 6pt`, paddingBottom: '3pt', breakAfter: 'avoid' }}>{label}</h2>
  )
  const entry = (key: string, title: string, date: string, place: string, bullets: string[], first: boolean) => {
    const content = (
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10pt', breakAfter: 'avoid' }}>
          <strong style={{ fontSize: '11pt', color: '#111827' }}>{title}</strong>
          {date && !design.dates && <span style={{ fontSize: '9pt', color: MUTED, whiteSpace: 'nowrap' }}>{date}</span>}
        </div>
        {place && <div style={{ color: p.ink, breakAfter: bullets.length ? 'avoid' : 'auto' }}>{place}</div>}
        {bullets.map((b, i) => <div key={i} style={{ display: 'flex', gap: '6pt', marginTop: '2pt' }}><span>•</span><span style={{ flex: 1, minWidth: 0 }}>{b}</span></div>)}
      </div>
    )
    const gap = first ? 0 : '9pt'
    return design.dates
      ? <div key={key} style={{ display: 'flex', marginTop: gap }}><div style={{ width: mm(design.dates), flexShrink: 0, paddingRight: '8pt', fontSize: '9pt', lineHeight: 1.6, color: MUTED }}>{date}</div>{content}</div>
      : <div key={key} style={design.rail ? { borderLeft: `1.5pt solid ${p.light}`, paddingLeft: '10pt', paddingTop: gap } : { marginTop: gap }}>{content}</div>
  }

  const experiences = d.experiences.filter((x) => x.role.trim())
  const education = d.education.filter((e) => e.degree.trim())
  const sections: [string, React.ReactNode][] = []
  if (d.profile.trim()) sections.push(['Profil', <p key="p" style={{ margin: 0, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{d.profile}</p>])
  if (experiences.length) sections.push(['Expérience professionnelle', experiences.map((x, i) => entry(`x${i}`, x.role, period(x), joined([x.company, x.place], ', '), x.bullets.filter((b) => b.trim()), i === 0))])
  if (education.length) sections.push(['Formation', education.map((e, i) => entry(`e${i}`, e.degree, e.year, joined([e.school, e.place], ', '), [], i === 0))])
  if (!side) for (const [label, values] of lists(d)) sections.push([label, <div key="l" style={{ lineHeight: 1.55, textAlign: design.serif ? 'center' : 'left' }}>{values.join('   ·   ')}</div>])

  const names = (
    <div style={{ flex: 1, minWidth: 0, textAlign: centered ? 'center' : 'left', color: band ? p.onDark : undefined }}>
      <h1 style={{ margin: 0, fontSize: `${nameSize(d.fullName, design)}pt`, lineHeight: 1.15, fontWeight: design.serif ? 400 : 700, letterSpacing: design.serif ? '2pt' : 0, textTransform: design.serif ? 'uppercase' : 'none', color: band ? p.onDark : design.big ? p.ink : '#111827' }}>{d.fullName}</h1>
      {d.headline && <div style={{ marginTop: '2pt', fontSize: '12.5pt', lineHeight: 1.3, color: band ? p.onDark : design.big ? '#374151' : p.ink }}>{d.headline}</div>}
      {(band || !side) && contact.length > 0 && <div style={{ marginTop: '7pt', fontSize: '9pt', color: band ? p.onDark : MUTED }}>{contact.join('   |   ')}</div>}
    </div>
  )
  const head = !inMain && (
    <div style={{ display: 'flex', alignItems: 'center', gap: mm(6), ...(band ? { height: mm((design.headHeight as number) - 13), marginBottom: mm(13), overflow: 'hidden' } : { marginBottom: '17pt' }) }}>
      {design.head === 'mono' && <div style={{ width: mm(22), height: mm(22), flexShrink: 0, background: p.c, color: p.on, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24pt', fontWeight: 700 }}>{initials(d.fullName)}</div>}
      {names}
      {image && !photoInSide && photo(band ? 30 : 26, design.photo === 'round')}
    </div>
  )

  let content: React.ReactNode
  if (side) {
    const sideLists: [string, string[]][] = [...(!band && contact.length ? [['Contact', contact] as [string, string[]]] : []), ...lists(d)]
    const aside = (
      <div key="side" style={{ width: mm(side.w), flexShrink: 0, fontSize: '9.5pt', color: side.dark ? p.onDark : undefined }}>
        {photoInSide && <div style={{ display: 'flex', justifyContent: 'center' }}>{photo(36, true)}</div>}
        {sideLists.map(([label, values], i) => <div key={label}>{heading(label, i === 0 && !photoInSide, side.dark)}{values.map((v, j) => <div key={j} style={{ marginBottom: '3.5pt' }}>{v}</div>)}</div>)}
      </div>
    )
    const main = <div key="main" style={{ flex: 1, minWidth: 0 }}>{inMain && names}{sections.map(([label, node], i) => <div key={label}>{heading(label, i === 0 && !inMain)}{node}</div>)}</div>
    content = <div style={{ display: 'flex', gap: mm(side.gap) }}>{side.at === 'left' ? [aside, main] : [main, aside]}</div>
  } else if (design.labels) {
    content = sections.map(([label, node]) => (
      <div key={label} style={{ display: 'flex', borderTop: `0.75pt solid ${HAIRLINE}`, padding: '7pt 0 14pt' }}>
        <h2 style={{ width: mm(design.labels as number), flexShrink: 0, margin: 0, paddingRight: '10pt', fontSize: '10.5pt', lineHeight: 1.35, fontWeight: 700, color: p.ink }}>{label}</h2>
        <div style={{ flex: 1, minWidth: 0 }}>{node}</div>
      </div>
    ))
  } else {
    content = sections.map(([label, node], i) => <div key={label}>{heading(label, i === 0)}{node}</div>)
  }

  // Le tableau répète les marges du haut et du bas sur chaque page imprimée.
  const spacer = (height: number) => <tr><td style={{ height: mm(height), padding: 0 }} /></tr>
  return (
    <div style={{ position: 'relative', width: '210mm', minHeight: `${pages * PAGE_HEIGHT}px`, background: '#fff', color: '#1f2937', font: `10pt/1.35 ${design.serif ? FONTS.serif : FONTS.sans}`, overflowWrap: 'anywhere', textAlign: 'left' }}>
      {Array.from({ length: pages }, (_, i) => (
        <div key={i} data-decor={i === 0 ? 'premiere' : 'suivante'} aria-hidden="true" style={{ position: 'absolute', left: 0, top: `${i * PAGE_HEIGHT}px`, width: '210mm', height: '297mm', background: '#fff' }} dangerouslySetInnerHTML={{ __html: artwork(template, d.color, i === 0) }} />
      ))}
      <table ref={body} style={{ position: 'relative', width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <thead>{spacer(design.top)}</thead>
        <tbody><tr><td style={{ padding: `0 ${mm(design.right)} 0 ${mm(design.left)}`, verticalAlign: 'top' }}>{head}{content}</td></tr></tbody>
        <tfoot>{spacer(design.bottom)}</tfoot>
      </table>
    </div>
  )
}

/** Document à imprimer : le décor des pages suivantes est répété par le navigateur. */
export function printableHtml(sheet: string, d: CvData): string {
  const next = artwork(templateOf(d.template), d.color, false)
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title></title><style>@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0}[data-decor=suivante]{display:none}body>div:last-child{background:transparent!important;min-height:0!important}[data-decor] svg,#suite svg{display:block}[data-decor=premiere]{height:296.8mm!important;overflow:hidden;background:#fff!important}#suite{position:fixed;left:0;top:0;width:210mm;height:297mm}</style></head><body><div id="suite">${next}</div>${sheet}</body></html>`
}

/** Réduit la page A4 à la largeur disponible. */
export function Fit({ children, innerRef, className = '' }: { children: React.ReactNode; innerRef?: React.RefObject<HTMLDivElement | null>; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const own = useRef<HTMLDivElement>(null)
  const page = innerRef || own
  const [size, setSize] = useState({ scale: 0.2, height: 0 })
  useEffect(() => {
    const update = () => {
      if (!box.current || !page.current) return
      const scale = Math.min(1, box.current.clientWidth / 794)
      setSize({ scale, height: page.current.offsetHeight * scale })
    }
    const observer = new ResizeObserver(update)
    if (box.current) observer.observe(box.current)
    if (page.current) observer.observe(page.current)
    return () => observer.disconnect()
  }, [page])
  return (
    <div ref={box} className={`w-full max-w-[794px] mx-auto overflow-hidden ${className}`} style={{ height: size.height || undefined, aspectRatio: size.height ? undefined : '210/297' }}>
      <div ref={page} style={{ width: 794, transform: `scale(${size.scale})`, transformOrigin: 'top left' }}>{children}</div>
    </div>
  )
}

/** Choix du modèle, avec un aperçu de chacun. */
export function TemplatePicker({ d = SAMPLE, image = null, value, color, onChange, className }: {
  d?: CvData; image?: string | null; value?: CvTemplate; color?: string; onChange: (template: CvTemplate) => void; className?: string
}) {
  return (
    <div className={`grid gap-4 ${className || 'grid-cols-2 sm:grid-cols-3'}`}>
      {TEMPLATES.map((template) => (
        <button key={template} type="button" aria-pressed={value === undefined ? undefined : value === template} onClick={() => onChange(template)} className="group text-left focus:outline-none">
          <div className={`aspect-[210/297] overflow-hidden rounded-md bg-white transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-slate-900 ${value === template ? 'ring-2 ring-slate-900 ring-offset-2' : 'ring-1 ring-slate-200 group-hover:shadow-lg'}`} aria-hidden="true">
            <Fit><CvSheet d={{ ...d, template, color: color || d.color }} image={image} /></Fit>
          </div>
          <span className="mt-2 block text-sm font-semibold text-slate-900">{DESIGNS[template].name}</span>
          <span className="block text-xs text-slate-600">{DESIGNS[template].about}</span>
        </button>
      ))}
    </div>
  )
}
