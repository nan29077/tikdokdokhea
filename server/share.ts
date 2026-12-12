import { shareCard } from '../web/src/shareCards.ts'
import type { Config } from '../web/src/catalog.ts'

const escapeHtml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

// Quick tunnels change names when restarted. Never trust a forwarded host or
// let a request override the configured production origin.
export function tunnelOrigin(dev: boolean, host?: string) {
  if (!dev || !host) return
  const match = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com)(?::443)?$/i.exec(host)
  return match ? 'https://' + match[1].toLowerCase() : undefined
}

// Only public routes and their display filters are eligible for a preview.
export function shareHtml(
  html: string,
  origin: string,
  path: string,
  search: string,
  config: Config,
) {
  const card = shareCard(path, search, config)
  const url = new URL(card.path, origin).href
  const image = new URL(card.image, origin).href
  const tags: Record<string, string> = {
    description: card.description,
    'og:locale': 'ko_KR',
    'og:type': 'website',
    'og:site_name': 'TikTok똑해',
    'og:url': url,
    'og:title': card.title,
    'og:description': card.description,
    'og:image': image,
    'og:image:type': 'image/jpeg',
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': card.alt,
    'twitter:card': 'summary_large_image',
    'twitter:title': card.title,
    'twitter:description': card.description,
    'twitter:image': image,
    'twitter:image:alt': card.alt,
  }
  const head = [
    '<title>' + escapeHtml(card.title) + '</title>',
    '<link rel="canonical" href="' + escapeHtml(url) + '">',
    ...Object.entries(tags).map(
      ([key, value]) =>
        '<meta ' +
        (key.startsWith('og:') ? 'property' : 'name') +
        '="' +
        key +
        '" content="' +
        escapeHtml(value) +
        '">',
    ),
  ]
  return html.replace(/<title>[^<]*<\/title>/, () => head.join('\n    '))
}
