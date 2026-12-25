import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { COMPANY, CONTACT_EMAIL, LEGAL_LAST_UPDATE } from '@/lib/company'

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto px-4 py-10 sm:py-16">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 mb-8">
          <ArrowLeft className="w-4 h-4" />
          Retour
        </Link>
        <h1 className="text-3xl font-bold text-gray-900 mb-2">{title}</h1>
        <p className="text-sm text-gray-500 mb-10">Dernière mise à jour : {LEGAL_LAST_UPDATE}</p>
        <div className="max-w-none space-y-8">{children}</div>
      </div>
    </div>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 text-gray-700 leading-relaxed [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1">
      <h2 className="text-xl font-semibold text-gray-900">{title}</h2>
      {children}
    </section>
  )
}

/** Information de l'éditeur, ou repère bien visible tant qu'elle manque. */
export function Info({ field, label }: { field: keyof typeof COMPANY; label: string }) {
  const value = COMPANY[field]
  if (value) return <>{value}</>
  return <mark className="bg-yellow-200 text-gray-900 px-1 rounded">[à compléter : {label}]</mark>
}

export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="text-orange-600 hover:underline">{children}</Link>
}

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`} className="text-orange-600 hover:underline">{CONTACT_EMAIL}</a>
}
