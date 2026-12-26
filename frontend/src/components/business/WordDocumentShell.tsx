'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Loader2, Upload, X } from 'lucide-react'
import { readImageFile } from '@/lib/word-documents'

/** Cadre commun aux ateliers « Papier à en-tête » et « CV ». */
export function Shell({ title, subtitle, busy, error, onClose, footer, children }: {
  title: string; subtitle: string; busy: string | null; error: string | null
  onClose: () => void; footer: React.ReactNode; children: React.ReactNode
}) {
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="relative w-full sm:max-w-6xl h-[96dvh] sm:h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <header className="px-4 sm:px-6 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-0">
            <h3 className="text-lg font-bold text-slate-900 truncate">{title}</h3>
            <p className="text-xs sm:text-sm text-slate-600">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} disabled={!!busy} aria-label="Fermer" className="shrink-0 p-2 rounded-lg hover:bg-slate-100 text-slate-600 disabled:opacity-40">
            <X className="w-5 h-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">{children}</div>
        {error && <p role="alert" className="px-4 sm:px-6 py-2 text-sm text-red-700 bg-red-50 border-t border-red-200">{error}{error.startsWith('Crédits insuffisants') && <> <a href="/credits" target="_blank" rel="noopener" className="font-semibold underline">Recharger dans un nouvel onglet</a>, puis réessayez ici.</>}</p>}
        <footer className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">{footer}</footer>
        {busy && (
          <div className="absolute inset-0 z-10 bg-white/85 flex flex-col items-center justify-center gap-3 text-slate-800" role="status">
            <Loader2 className="w-8 h-8 animate-spin text-[#4d553e]" />
            <p className="font-medium text-center px-6">{busy}</p>
          </div>
        )}
      </div>
    </div>
  )
}

const inputClass = 'w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-base sm:text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#697357]'

export function Field({ label, value, onChange, placeholder, required, rows, max, type = 'text' }: {
  label: string; value: string; onChange: (value: string) => void
  placeholder?: string; required?: boolean; rows?: number; max?: number; type?: string
}) {
  const props = { value, placeholder, maxLength: max ?? 100, className: inputClass, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value) }
  return (
    <label className="block">
      <span className="block text-sm font-medium text-slate-700 mb-1">{label}{required && <span className="text-red-600"> *</span>}</span>
      {rows ? <textarea rows={rows} {...props} /> : <input type={type} {...props} />}
    </label>
  )
}

export function Button({ secondary, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${secondary
        ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
        : 'bg-[#4d553e] text-white hover:bg-[#3a4030]'}`}
    />
  )
}

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700 mb-1">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
            className={`px-3 py-2 rounded-lg border text-sm ${value === o.value ? 'border-[#4d553e] bg-[#4d553e] text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

const COLORS = ['#4d553e', '#166534', '#1e3a5f', '#7c2d12', '#6b21a8', '#1f2937']

export function ColorPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700 mb-1">Couleur</legend>
      <div className="flex flex-wrap items-center gap-2">
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={`Couleur ${c}`} aria-pressed={value === c} onClick={() => onChange(c)}
            style={{ backgroundColor: c }} className={`w-9 h-9 rounded-full border-2 ${value === c ? 'border-slate-900 ring-2 ring-slate-300' : 'border-white'}`} />
        ))}
        <input type="color" aria-label="Autre couleur" value={value} onChange={(e) => onChange(e.target.value)} className="w-10 h-9 rounded border border-slate-300 bg-white" />
      </div>
    </fieldset>
  )
}

export function ImagePicker({ label, image, onChange, onError }: {
  label: string; image: string | null; onChange: (image: string | null) => void; onError: (message: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const pick = async (file?: File) => {
    if (!file) return
    try { onChange(await readImageFile(file)) } catch (e) { onError(e instanceof Error ? e.message : 'Image illisible.') }
    if (input.current) input.current.value = ''
  }
  return (
    <div>
      <span className="block text-sm font-medium text-slate-700 mb-1">{label}</span>
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {image && <img src={image} alt="" className="h-16 max-w-32 object-contain rounded border border-slate-200 bg-white" />}
        <Button secondary onClick={() => input.current?.click()}><Upload className="w-4 h-4" />{image ? 'Changer' : 'Choisir une image'}</Button>
        {image && <Button secondary onClick={() => onChange(null)}>Retirer</Button>}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" aria-label={label} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
    </div>
  )
}

/** Exécute une action en affichant l'attente et l'erreur. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (message: string, task: () => Promise<void>) => {
    setBusy(message)
    setError(null)
    try { await task() } catch (e) { setError(e instanceof Error ? e.message : 'Une erreur est survenue. Réessayez.') } finally { setBusy(null) }
  }
  return { busy, error, setError, run }
}
