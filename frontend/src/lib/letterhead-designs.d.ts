import type { LetterheadData, LetterheadLayout } from './word-documents'

interface Design {
  name: string; align: 'split' | 'left' | 'center'; on?: boolean; caps?: boolean; serif?: boolean
  side?: number; gap?: number; header: number; footer: number; left: number; right: number; top: number; bottom: number
}
export const DESIGNS: Record<LetterheadLayout, Design>
export const LAYOUTS: LetterheadLayout[]
export function palette(color: string): Record<'c' | 'ink' | 'dark' | 'mid' | 'light' | 'pale' | 'on' | 'onDark', string>
export function artwork(layout: LetterheadLayout, color: string): string
export function nameSize(company: string, design: Design): number
export function sideWidth(d: LetterheadData): number
export function headerContacts(d: LetterheadData): string[]
export function footerLines(d: LetterheadData): string[]
