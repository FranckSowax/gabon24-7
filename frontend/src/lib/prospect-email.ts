/**
 * Mise en forme des e-mails de prospection : le texte de la fiche devient un
 * e-mail HTML, puis un brouillon .eml à ouvrir dans une messagerie.
 *
 * Tout vient du texte enregistré dans la fiche : le corriger suffit à corriger
 * l'e-mail. Ce dépôt est public : aucun nom ni texte de prospect ici.
 *
 * Repères reconnus dans le texte (blocs séparés par une ligne vide) :
 * - une ligne courte sans ponctuation finale : un intertitre ;
 * - des lignes « - … » : une liste, ou un tableau de prix si toutes finissent par « : … FCFA » ;
 * - une ligne « Libellé : https://… » : un bouton ;
 * - le bloc « Geffrey, … » : la signature ;
 * - le bloc « Message publicitaire … » : la mention de bas de page.
 */

export const SENDER_NAME = 'Geffrey de Gabon Insight'
export const SENDER_ADDRESS = 'geffrey@gaboninsight.com'
export const LOGO_PATH = '/logo-gabon-insight.png'
export const VIDEO_IMAGE_PATH = '/images/email-video-annonceurs.jpg'

const VIDEO_STORAGE = 'https://ykytsadwfqoyusleoflf.supabase.co/storage/v1/object/public/hero-videos/'
/** Vidéo des espaces publicitaires, hébergée dans le stockage public du site. */
export const DEFAULT_VIDEO_URL = `${VIDEO_STORAGE}video-annonceurs-gabon-insight.mp4`

const FONT = "font-family:Arial,Helvetica,sans-serif;"
const TEXT = `${FONT}font-size:16px;line-height:25px;color:#1f2937;`
const LINK = 'color:#c2410c;text-decoration:underline;word-break:break-word;overflow-wrap:anywhere;'
const PRICE_ROW = /^(.+?)\s*:\s*([\d\s\u00a0\u202f]+FCFA.*)$/
const BUTTON = /^([^:\n]{3,60})\s*:\s*(https:\/\/\S+)$/

export interface ProspectEmail {
  subject: string
  text: string
  videoUrl?: string
}

export interface EmailImages {
  logo: string
  video: string
}

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Échappe le texte, puis rend cliquables les adresses web et e-mail. */
function inline(value: string, style = LINK): string {
  return value.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)»]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g)
    .map((part, index) => {
      const safe = escapeHtml(part)
      if (index % 2 === 0) return safe
      return `<a href="${part.includes('://') ? safe : `mailto:${safe}`}" style="${style}">${safe}</a>`
    })
    .join('')
}

/** Seules les vidéos YouTube et celles du stockage public du site sont acceptées, en https. */
export function cleanVideoUrl(value: string | null | undefined): string | null {
  try {
    const url = new URL((value ?? '').trim())
    const host = url.hostname.replace(/^(www|m)\./, '')
    const youtube = url.protocol === 'https:' && ['youtube.com', 'youtu.be'].includes(host) && url.pathname.length > 1
    const stored = url.href.startsWith(VIDEO_STORAGE) && url.pathname.endsWith('.mp4')
    return youtube || stored ? url.href : null
  } catch {
    return null
  }
}

const toBlocks = (text: string) => text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean)
const isFooter = (block: string) => block.startsWith('Message publicitaire')
const isHeading = (block: string) => !block.includes('\n') && block.length <= 70 && !/[.,;:?!…]$/.test(block) && !/https?:\/\//.test(block)

const row = (content: string, padding: string) => `<tr><td style="padding:${padding};">${content}</td></tr>`

function renderBlock(block: string): string {
  const lines = block.split('\n').map((line) => line.trim())

  if (lines.every((line) => line.startsWith('- '))) {
    const items = lines.map((line) => line.slice(2))
    const prices = items.map((item) => item.match(PRICE_ROW))
    if (prices.every((match) => match !== null)) {
      const cells = prices.map((match, index) => {
        const border = index === 0 ? '' : 'border-top:1px solid #fed7aa;'
        return `<tr><td style="${TEXT}${border}padding:12px 16px;">${inline(match![1])}</td>`
          + `<td align="right" style="${TEXT}${border}padding:12px 16px;font-weight:bold;white-space:nowrap;">${inline(match![2])}</td></tr>`
      }).join('')
      return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff7ed" style="background-color:#fff7ed;border-radius:8px;">${cells}</table>`, '4px 32px 16px')
    }
    const bullets = items.map((item) => `<tr><td width="20" valign="top" style="${TEXT}color:#ea580c;">&bull;</td><td style="${TEXT}padding-bottom:8px;">${inline(item)}</td></tr>`).join('')
    return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${bullets}</table>`, '0 32px 8px')
  }

  const button = lines.length === 1 ? block.match(BUTTON) : null
  if (button) {
    return row(
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
      + `<td bgcolor="#c2410c" style="background-color:#c2410c;border-radius:8px;"><a href="${escapeHtml(button[2])}" style="${FONT}display:inline-block;padding:13px 22px;font-size:16px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none;">${escapeHtml(button[1].trim())}</a></td>`
      + '</tr></table>',
      '4px 32px 20px'
    )
  }

  if (block.startsWith('Geffrey')) {
    const [name, ...rest] = lines
    return row(
      `<p style="${TEXT}margin:0;padding-top:16px;border-top:1px solid #e5e7eb;"><strong>${inline(name)}</strong><br><span style="font-size:14px;line-height:22px;color:#4b5563;">${rest.map((line) => inline(line)).join('<br>')}</span></p>`,
      '8px 32px 28px'
    )
  }

  if (isHeading(block)) {
    return row(`<h2 style="${FONT}margin:0;font-size:18px;line-height:25px;font-weight:bold;color:#111827;">${escapeHtml(block)}</h2>`, '12px 32px 8px')
  }
  return row(`<p style="${TEXT}margin:0;">${lines.map((line) => inline(line)).join('<br>')}</p>`, '0 32px 16px')
}

/** E-mail complet : tableaux et styles en ligne, pour Outlook, Gmail et les webmails. */
export function renderEmailHtml({ subject, text, videoUrl }: ProspectEmail, images: EmailImages): string {
  const blocks = toBlocks(text)
  const footer = blocks.filter(isFooter)
  const video = cleanVideoUrl(videoUrl)
  const title = subject.replace(/^Publicité\s*:\s*/i, '')
  const heading = title.charAt(0).toUpperCase() + title.slice(1)
  const body = blocks.filter((block) => !isFooter(block)).map(renderBlock)

  if (video) {
    // Après le bonjour et la première phrase, pour que l'e-mail reste une lettre.
    body.splice(Math.min(2, body.length), 0, row(
      `<a href="${escapeHtml(video)}"><img src="${escapeHtml(images.video)}" width="536" alt="Voir la vidéo : les espaces publicitaires de Gabon Insight" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:8px;"></a>`,
      '4px 32px 20px'
    ))
  }

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f4f6" style="background-color:#f3f4f6;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:12px;">
<tr><td style="padding:24px 32px 20px;"><img src="${escapeHtml(images.logo)}" width="156" alt="Gabon Insight" style="display:block;width:156px;height:auto;border:0;"></td></tr>
<tr><td bgcolor="#f97316" height="4" style="background-color:#f97316;height:4px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:28px 32px 20px;"><p style="${FONT}margin:0 0 6px;font-size:14px;line-height:20px;color:#6b7280;">Publicité</p><h1 style="${FONT}margin:0;font-size:26px;line-height:33px;font-weight:bold;color:#111827;">${escapeHtml(heading)}</h1></td></tr>
${body.join('\n')}
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td style="${FONT}padding:18px 32px;font-size:13px;line-height:20px;color:#4b5563;">${footer.map((block) => inline(block, 'color:#4b5563;text-decoration:underline;word-break:break-all;')).join('<br>')}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}

/** Version sans mise en forme, jointe pour les messageries qui n'affichent pas le HTML. */
export function renderEmailText({ text, videoUrl }: ProspectEmail): string {
  const blocks = toBlocks(text)
  const video = cleanVideoUrl(videoUrl)
  if (video) blocks.splice(Math.min(2, blocks.length), 0, `Voir la vidéo : ${video}`)
  return blocks.join('\n\n')
}

const toBase64 = (value: string) => {
  let binary = ''
  new TextEncoder().encode(value).forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary)
}
const wrap = (base64: string) => base64.replace(/.{76}/g, '$&\r\n')

/** En-tête accentué : mots encodés de 75 caractères au plus (RFC 2047). */
function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim()
  if (/^[\x20-\x7e]*$/.test(clean)) return clean
  const words: string[] = []
  let chunk = ''
  for (const char of clean) {
    if (new TextEncoder().encode(chunk + char).length > 42) { words.push(chunk); chunk = '' }
    chunk += char
  }
  words.push(chunk)
  return words.map((word) => `=?UTF-8?B?${toBase64(word)}?=`).join('\r\n ')
}

/**
 * Brouillon .eml avec les images dans le message : elles s'affichent même
 * quand la messagerie bloque les images distantes.
 * @param images images en base64, sans préfixe « data: »
 */
export function buildEml(email: ProspectEmail & { to: string }, images: EmailImages, date = new Date()): string {
  const to = email.to.trim()
  if (!/^[^\s<>,;:()"]+@[^\s<>,;:()"]+$/.test(to)) throw new Error('Adresse du destinataire non valide.')
  const video = cleanVideoUrl(email.videoUrl)
  const id = `${date.getTime().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  const alternative = `alt_${id}`
  const related = `rel_${id}`
  const image = (cid: string, type: string, name: string, data: string) => [
    `--${related}`, `Content-Type: ${type}; name="${name}"`, 'Content-Transfer-Encoding: base64',
    `Content-ID: <${cid}>`, `Content-Disposition: inline; filename="${name}"`, '', wrap(data),
  ]
  const html = renderEmailHtml(email, { logo: 'cid:logo@gaboninsight.com', video: 'cid:video@gaboninsight.com' })

  return [
    `From: ${encodeHeader(SENDER_NAME)} <${SENDER_ADDRESS}>`,
    `To: ${to}`,
    `Subject: ${encodeHeader(email.subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}@gaboninsight.com>`,
    `List-Unsubscribe: <mailto:${SENDER_ADDRESS}?subject=stop>`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${alternative}"`,
    '',
    `--${alternative}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    wrap(toBase64(renderEmailText(email).replace(/\n/g, '\r\n'))),
    `--${alternative}`, `Content-Type: multipart/related; type="text/html"; boundary="${related}"`, '',
    `--${related}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    wrap(toBase64(html.replace(/\n/g, '\r\n'))),
    ...image('logo@gaboninsight.com', 'image/png', 'gabon-insight.png', images.logo),
    ...(video ? image('video@gaboninsight.com', 'image/jpeg', 'video.jpg', images.video) : []),
    `--${related}--`, '', `--${alternative}--`, '',
  ].join('\r\n')
}
