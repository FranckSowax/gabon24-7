/**
 * Page à rouvrir après la connexion ou l'inscription.
 *
 * Adresse interne uniquement : ni //site-externe, ni /\site-externe.
 * Certaines pages envoient encore `redirect` au lieu de `redirectTo`.
 */
type Params = { get(name: string): string | null } | null | undefined

export function safePath(path: string | null | undefined): string {
  return path && /^\/(?![/\\])/.test(path) ? path : '/'
}

export function returnPath(params: Params): string {
  return safePath(params?.get('redirectTo') || params?.get('redirect'))
}

/** Lien vers la connexion ou l'inscription, qui garde la page à rouvrir. */
export function authLink(page: 'signin' | 'signup', returnTo: string): string {
  return `/auth/${page}${returnTo === '/' ? '' : `?redirectTo=${encodeURIComponent(returnTo)}`}`
}
