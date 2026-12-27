import type { CvData, CvTemplate } from './word-documents'

export interface CvDesign {
  name: string; about: string; head: 'band' | 'main' | 'center' | 'mono'; headHeight?: number; photo: 'round' | 'square'
  serif?: boolean; big?: boolean; rail?: boolean; labels?: number; dates?: number
  left: number; right: number; top: number; bottom: number
  side?: { at: 'left' | 'right'; w: number; gap: number; dark?: boolean }
}
export const DESIGNS: Record<CvTemplate, CvDesign>
export const TEMPLATES: CvTemplate[]
export function templateOf(value: string): CvTemplate
export function palette(color: string): Record<'c' | 'ink' | 'dark' | 'mid' | 'light' | 'pale' | 'on' | 'onDark', string>
export function artwork(template: CvTemplate, color: string, first?: boolean): string
export function nameSize(name: string, design: CvDesign): number
export function initials(name: string): string
export function joined(parts: (string | undefined)[], separator: string): string
export function period(item: { start: string; end: string }): string
export function contacts(d: CvData): string[]
export function lists(d: CvData): [string, string[]][]
