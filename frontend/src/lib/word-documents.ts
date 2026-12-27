import { API_URL } from '@/lib/api-config'

export type LetterheadLayout = 'horizon' | 'vague' | 'diagonale' | 'colonne' | 'minimal' | 'cercles' | 'prestige' | 'mosaique'
export interface LetterheadData {
  company: string; tagline: string; legalForm: string; rccm: string; nif: string
  address: string; phone: string; email: string; website: string; footerNote: string
  color: string; layout: LetterheadLayout
}

export interface CvJob { role: string; company: string; place: string; start: string; end: string }
export interface CvEducation { degree: string; school: string; place: string; year: string }
export type CvTemplate = 'direction' | 'cabinet' | 'suisse' | 'colonne' | 'parcours' | 'monogramme'
interface CvIdentity {
  template: CvTemplate; color: string
  fullName: string; phone: string; email: string; city: string; link: string
  education: CvEducation[]
  languages: { name: string; level: string }[]
  extras: string[]
}
/** Réponses au questionnaire, avant rédaction. */
export interface CvAnswers extends CvIdentity {
  target: string; offer: string; strengths: string; skills: string
  experiences: (CvJob & { tasks: string })[]
}
/** CV rédigé, modifiable librement. */
export interface CvData extends CvIdentity {
  headline: string; profile: string; skills: string[]
  experiences: (CvJob & { bullets: string[] })[]
}

export interface WordDocument<T> { id: string; type: 'letterhead' | 'cv'; title: string; data: T; image: string | null }

async function request(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${API_URL}/api/word-documents${path}`, {
    method,
    ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.success) throw new Error(json?.error || 'Le service ne répond pas. Réessayez.')
  return json
}

const call = async <T,>(path: string, method?: string, body?: unknown): Promise<WordDocument<T>> => (await request(path, method, body)).document

export interface CvSummary { id: string; title: string; project_id: string | null; created_at: string; updated_at: string | null }
export const listMyCvs = async (): Promise<CvSummary[]> => (await request('/mine/cv')).documents
export const deleteWordDocument = async (id: string): Promise<void> => { await request(`/${id}`, 'DELETE') }

export const getWordDocument = <T,>(id: string) => call<T>(`/${id}`)
export const createWordDocument = <T,>(type: 'letterhead' | 'cv', body: unknown) => call<T>(`/${type}`, 'POST', body)
export const saveWordDocument = <T,>(id: string, body: unknown) => call<T>(`/${id}`, 'PUT', body)

export type CvField = 'headline' | 'profile' | 'bullets' | 'skills'
/** Propose une reformulation ; rien n'est enregistré. */
export const improveCvText = async (id: string, field: CvField, text: string, context: string): Promise<string> => (await request(`/cv/${id}/improve`, 'POST', { field, text, context })).text

export async function downloadWordDocument(id: string, title: string) {
  const res = await fetch(`${API_URL}/api/word-documents/${id}/file`)
  if (!res.ok) throw new Error("Le fichier Word n'a pas pu être préparé. Réessayez.")
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = `${title.replace(/[\\/:*?"<>|]/g, '').trim() || 'document'}.docx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Lit une image et la réduit avant envoi (les photos de téléphone pèsent plusieurs Mo). */
export async function readImageFile(file: File, max = 1000): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choisissez une image PNG, JPG ou WebP.')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Cette image est illisible.') })
  const ratio = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9)
}
