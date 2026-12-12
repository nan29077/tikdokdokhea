import { support } from './support.ts'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { shareHtml, tunnelOrigin } from './share.ts'
import { pages } from '../web/src/studio.ts'
import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import sharp from 'sharp'
import { resolve } from 'node:path'
import { z } from 'zod'
import type { Row } from '../web/src/catalog.ts'
import { config, demo, dev, folder, token, transaction, run, account, one } from './db.ts'
import { auth, claim, origin, providers, tiktokToken, user } from './auth.ts'
import { normalizeHandle, publicClips, tiktok } from './tiktok.ts'
import { change, check, dashboard, publicData, publicLives, mediaOrigins } from './commerce.ts'
const app = express()
app.use(
  helmet({
    contentSecurityPolicy: dev
      ? false
      : {
          directives: {
            'img-src': ["'self'", 'data:', 'https:'],
            'media-src': ["'self'", 'blob:', ...mediaOrigins],
            'connect-src': ["'self'", ...mediaOrigins],
            'frame-src': ["'self'", 'https://www.tiktok.com'],
            'frame-ancestors': ["'self'"],
          },
        },
    crossOriginEmbedderPolicy: false,
  }),
)
app.use(
  ['/api', '/auth'],
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method === 'POST') {
      const preview = tunnelOrigin(dev, req.get('host'))
      const source = req.get('origin')
      check(
        preview
          ? source === preview
          : source === origin || (dev && source === origin.replace('localhost', '127.0.0.1')),
      )
    }
    next()
  },
  rateLimit({ windowMs: 60000, limit: dev ? 1000 : 150 }),
  express.json({ limit: '512kb' }),
)
auth(app)
support(app)
tiktok(app, user, tiktokToken, providers.includes('tiktok'))
function feed() {
  const lives = publicLives()
  const clips = publicClips()
  return { lives, clips }
}
app.get('/api/public', (req, res) => {
  const pd = publicData(user(req))
  const creators = pd.creators.map((creator) => ({
    ...creator,
    ...one(
      'SELECT handle,verified FROM tiktok_accounts WHERE uid=? AND handle IS NOT NULL',
      creator.id,
    ),
  }))
  res.json({ ...pd, creators, clips: publicClips(), providers })
})
app.get('/api/lives', (_req, res) => res.json(feed()))
app.get('/api/dashboard', (req, res) => {
  const u = user(req)
  check(u)
  const data = dashboard(u)
  // Only suggest a URL for authorized broadcasts with a connected, verified account.
  if (['admin', 'agency', 'creator'].includes(u.role)) {
    for (const live of data.lives) {
      if (!live.visible || live.link || live.status !== '방송 예정') continue
      const profile = one(
        `SELECT t.handle FROM campaigns c JOIN tiktok_accounts t ON t.uid=c.creator
         JOIN identities i ON i.uid=t.uid AND i.provider='tiktok'
         WHERE c.id=? AND t.verified=1`,
        live.campaign,
      )
      if (profile?.handle)
        live.suggestedLink = 'https://www.tiktok.com/@' + profile.handle + '/live'
    }
  }
  res.json(u.role === 'admin' ? { ...data, mediaOrigins } : data)
})
app.post('/api/apply', rateLimit({ windowMs: 60000, limit: dev ? 80 : 6 }), (req, res) => {
  const text = z.string().trim().min(1).max(200)
  const common = {
    kind: z.enum(['brand', 'creator', 'agency', '문의']),
    contact: text.min(5),
    consent: z.literal(true),
  }
  const company = { company: text, manager: text }
  const fields = {
    brand: {
      ...company,
      link: z.url({ protocol: /^https?$/ }),
      quantity: z.coerce.number().positive().int(),
    },
    agency: { ...company, size: z.coerce.number().positive().int(), channel: text },
    creator: {
      handle: text
        .transform(normalizeHandle)
        .refine(Boolean, '틱톡 아이디(@아이디)를 확인해 주세요.'),
      field: text,
      experience: text,
    },
    문의: { category: text, message: text.max(2500) },
  }
  const kind = common.kind.parse(req.body.kind)
  const { contact, consent, ...details } = z.object({ ...common, ...fields[kind] }).parse(req.body)
  const u = user(req)
  const c = !u && (!demo || kind === '문의') ? claim(req, res) : null
  const id = transaction(() => {
    const uid =
      kind === '문의'
        ? u?.id
        : demo
          ? account(String(req.body.company || req.body.handle).slice(0, 40))
          : u?.id
    return run(
      'INSERT INTO requests(kind,uid,claim,contact,detail) VALUES(?,?,?,?,?)',
      kind,
      uid || null,
      c,
      contact,
      JSON.stringify({ ...details, consent }),
    )
  })
  res.json({ id })
})
app.post(
  '/api/upload',
  express.raw({ type: ['image/png', 'image/webp', 'image/jpeg'], limit: '5mb' }),
  async (req, res) => {
    check(user(req))
    check(Buffer.isBuffer(req.body), 'JPG, PNG, WebP 이미지만 업로드할 수 있습니다.', 400)
    const file = token() + '.webp'
    const img = sharp(req.body, { limitInputPixels: 20000000 })
    check(
      ['jpeg', 'png', 'webp'].includes((await img.metadata()).format || ''),
      '이미지를 확인해 주세요.',
      400,
    )
    await img
      .rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 87 })
      .toFile(folder + '/uploads/' + file)
    res.json({ url: '/uploads/' + file })
  },
)
app.post('/api/action/:action', (req, res) => {
  const u = user(req)
  check(u && u.role !== 'guest')
  res.json(
    transaction(() => {
      const result = change(u, req.params.action, req.body)
      run(
        'INSERT INTO audit(uid,action,target) VALUES(?,?,?)',
        u.id,
        req.params.action,
        String(req.body.id || req.body.campaign || req.body.external || '').slice(0, 100),
      )
      return result
    }),
  )
})
app.use(['/api', '/auth'], (_, res) => res.status(404).json({ error: '경로가 없습니다.' }))
app.use('/uploads', express.static(folder + '/uploads', { fallthrough: false }))
const handle: ErrorRequestHandler = (err, req, res, next) => {
  if (err instanceof z.ZodError)
    return res
      .status(400)
      .json({ error: '입력 형식과 필수 항목을 확인해 주세요. ' + err.issues[0].path.join('.') })
  if (typeof err.code === 'number') return res.status(err.code).json({ error: err.message })
  if (err.errcode === 2067) return res.status(409).json({ error: '이미 등록된 정보입니다.' })
  console.error(err.code, err.name)
  res
    .status(err.status || 500)
    .json({ error: '처리하지 못했습니다. 입력 내용과 파일 크기를 확인해 주세요.' })
}
const server = createServer(app)
const vite = dev
  ? await (
      await import('vite')
    ).createServer({
      root: resolve('web'),
      cacheDir: resolve('node_modules/.vite-' + (process.env.PORT || 3098)),
      server: {
        middlewareMode: true,
        // Let Cloudflare quick tunnels load modules; Vite blocks unknown Host headers.
        allowedHosts: ['.trycloudflare.com'],
        ws: { server },
        fs: { allow: [resolve('web'), resolve('node_modules')] },
      },
      appType: 'spa',
    })
  : null

// Return crawlable metadata before the SPA fallback, including requests without JavaScript.
const publicPages = [
  '/',
  '/v1',
  '/v2',
  ...pages.flatMap(([slug], i) => ['/v1/' + slug, '/floor/' + i]),
]
app.get([...publicPages, '/index.html'], async (req, res) => {
  const path = publicPages.includes(req.path) ? req.path : '/'
  const html = vite
    ? await vite.transformIndexHtml(path, await readFile('web/index.html', 'utf8'))
    : await readFile('dist/index.html', 'utf8')
  const query = req.originalUrl.slice(req.path.length)
  const site = tunnelOrigin(dev, req.get('host')) ?? origin
  res
    .set('Cache-Control', 'no-cache')
    .type('html')
    .send(shareHtml(html, site, path, query, config()))
})
if (vite) app.use(vite.middlewares)
else {
  app.use(express.static('dist'))
  app.get('/{*path}', (_, res) => res.sendFile(resolve('dist/index.html')))
}
app.use(handle)
server.listen(Number(process.env.PORT || 3098), '127.0.0.1', () =>
  console.log('틱+똑똑해', origin, folder),
)
