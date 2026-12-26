/**
 * Courrier papier de prospection : une lettre A4 par entreprise, à imprimer
 * depuis l'admin. Le texte vient de la fiche ; rien n'est envoyé.
 */

export interface Letter {
  recipient: string
  subject: string
  text: string
}

const SENDER = ['Gabon Insight by Studia Academy', 'Haut de Gué-Gué, Libreville', '+241 77 67 01 58', 'geffrey@gaboninsight.com', 'gaboninsight.com']
const CONTACT = 'Votre contact : Geffrey, collaborateur Gabon Insight'
const FOOTER = 'Message publicitaire de Gabon Insight, préparé avec l’aide de l’IA et validé par notre équipe. '
  + 'Pour ne plus recevoir nos courriers, écrivez « stop » à geffrey@gaboninsight.com.'

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Espaces insécables : un prix ou un « ? » ne passe pas seul à la ligne suivante. */
const typo = (value: string) => escapeHtml(value)
  .replace(/(\d) (?=\d{3}\b)/g, '$1\u00a0')
  .replace(/(\d) FCFA/g, '$1\u00a0FCFA')
  .replace(/ (?=[:;?!»])/g, '\u00a0')
  .replace(/« /g, '«\u00a0')

const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)

const body = (text: string) => text.split(/\r?\n\s*\r?\n/).filter((block) => block.trim()).map((block) => {
  const items = lines(block)
  const plain = items.filter((line) => !line.startsWith('- '))
  const list = items.filter((line) => line.startsWith('- '))
  return (plain.length ? `<p>${plain.map(typo).join('<br>')}</p>` : '')
    + (list.length ? `<ul>${list.map((line) => `<li>${typo(line.slice(2))}</li>`).join('')}</ul>` : '')
}).join('')

const STYLE = `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; background: #fff; color: #1a1a1a; font: 10.5pt/1.42 Georgia, 'Times New Roman', serif; }
.lettre { width: 210mm; min-height: 296mm; padding: 15mm 20mm 12mm; margin: 0 auto; display: flex; flex-direction: column; break-after: page; }
.lettre:last-child { break-after: auto; }
.tete { display: flex; justify-content: space-between; align-items: flex-start; }
.logo { height: 15mm; width: auto; }
.expediteur { text-align: right; font: 8.5pt/1.45 Arial, sans-serif; color: #444; }
.destinataire { margin: 9mm 0 0 95mm; min-height: 22mm; }
.destinataire strong { display: block; }
.date { margin: 5mm 0 0 95mm; }
.objet { margin: 6mm 0 4mm; font-weight: bold; }
p { margin: 0 0 2.6mm; }
ul { margin: -1.4mm 0 2.6mm; padding-left: 6mm; }
.signature { margin-top: 2mm; margin-left: 95mm; break-inside: avoid; }
.signature .place { height: 17mm; }
.contact { font-size: 9.5pt; }
.pied { margin-top: auto; padding-top: 2.5mm; border-top: .3mm solid #ccc; font: 7.5pt/1.4 Arial, sans-serif; color: #555; }
@media screen { body { background: #e5e7eb; } .lettre { background: #fff; margin: 4mm auto; } }
@media screen and (max-width: 820px) { .lettre { zoom: .57; } }
@media screen and (max-width: 450px) { .lettre { zoom: .36; } }
`

const page = ({ recipient, subject, text }: Letter, logo: string, date: string) => {
  const [company = '', ...address] = lines(recipient)
  return `<section class="lettre">
<div class="tete"><img class="logo" src="${escapeHtml(logo)}" alt="Gabon Insight"><div class="expediteur">${SENDER.map(typo).join('<br>')}</div></div>
<div class="destinataire"><strong>${typo(company)}</strong>${address.map(typo).join('<br>')}</div>
<div class="date">Libreville, le ${date}</div>
<div class="objet">Objet\u00a0: ${typo(subject)}</div>
${body(text)}
<div class="signature">Pour l’équipe de Gabon Insight,<div class="place"></div></div>
<p class="contact">${typo(CONTACT)}</p>
<div class="pied">${typo(FOOTER)}</div>
</section>`
}

export const isLetterReady = (letter: Letter) => [letter.recipient, letter.subject, letter.text].every((value) => value.trim())

/** Page complète, une lettre par feuille A4. La date est celle du jour d'impression. */
export function renderLettersHtml(letters: Letter[], { logo, title, now = new Date() }: { logo: string; title: string; now?: Date }): string {
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Libreville' }).format(now).replace(/^1 /, '1er ')
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${
    letters.map((letter) => page(letter, logo, date)).join('')}</body></html>`
}

/** Ouvre les lettres dans un nouvel onglet puis la fenêtre d'impression. À appeler depuis un clic. */
export function printLetters(letters: Letter[], options: { logo: string; title: string }): void {
  const target = window.open('', '_blank')
  if (!target) throw new Error('Le navigateur a bloqué l’ouverture du courrier : autorisez les fenêtres pour ce site.')
  target.document.write(renderLettersHtml(letters, options))
  target.document.close()
  let printed = false
  const print = () => { if (!printed) { printed = true; target.focus(); target.print() } }
  // Le logo doit être chargé avant l'impression ; s'il tarde, la lettre s'imprime quand même.
  const logo = target.document.querySelector('img')
  if (!logo || (logo.complete && logo.naturalWidth > 0)) print()
  else {
    logo.addEventListener('load', print)
    logo.addEventListener('error', print)
    setTimeout(print, 4000)
  }
}
