import { support } from './support.ts'
import { createServer } from 'node:http'
import { gzip } from 'node:zlib'
import { readFile, writeFile } from 'node:fs/promises'
import { shareHtml, tunnelOrigin } from './share.ts'
import { isPage, pages } from '../web/src/studio.ts'
import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import sharp from 'sharp'
import { resolve } from 'node:path'
import { z } from 'zod'
import type { Row } from '../web/src/catalog.ts'
import { config, demo, dev, folder, token, transaction, run, account, one } from './db.ts'
import { sweepUploads } from './uploads.ts'
import { auth, claim, origin, providers, tiktokToken, user } from './auth.ts'
import { accounts, agreement } from './account.ts'
import { partner } from './partner.ts'
import { billing, dropEndedLives } from './billing.ts'
import { normalizeHandle, publicClips, tiktok } from './tiktok.ts'
import { runReminders } from './reminders.ts'
import { todo } from './notify.ts'
import { change, check, dashboard, publicData, publicLives, mediaOrigins } from './commerce.ts'
const app = express()
// 서버는 127.0.0.1에만 열리므로 같은 기기의 프록시(HTTPS 종단)가 알려 준 접속자 주소를 믿습니다.
// 믿지 않으면 모든 방문자가 프록시 주소 하나로 묶여 접속 횟수 제한에 함께 걸립니다.
app.set('trust proxy', 'loopback')
app.use(
  helmet({
    contentSecurityPolicy: dev
      ? false
      : {
          directives: {
            'img-src': ["'self'", 'data:', 'https:'],
            'media-src': ["'self'", 'blob:', ...mediaOrigins],
            // 카드 결제(토스페이먼츠 결제창 SDK)
            'script-src': ["'self'", 'https://js.tosspayments.com'],
            'connect-src': ["'self'", ...mediaOrigins, 'https://*.tosspayments.com'],
            'frame-src': ["'self'", 'https://www.tiktok.com', 'https://*.tosspayments.com'],
            'form-action': ["'self'", 'https://*.tosspayments.com'],
            'frame-ancestors': ["'self'"],
          },
        },
    crossOriginEmbedderPolicy: false,
  }),
)
// 주문 자료 CSV는 일반 요청보다 큽니다.
app.use('/api/import', express.json({ limit: '4mb' }))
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
accounts(app)
support(app)
tiktok(app, user, tiktokToken, providers.includes('tiktok'))
partner(app, user)
billing(app, user, origin)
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
  const body = JSON.stringify({ ...data, viewer: { id: u.id, role: u.role }, ...(u.role === 'admin' ? { mediaOrigins } : {}) })
  res.type('json').vary('Accept-Encoding')
  // 주문이 많아지면 응답이 수 MB가 되므로 압축해 보냅니다.
  if (body.length < 20000 || !req.acceptsEncodings('gzip')) return res.send(body)
  gzip(body, { level: 5 }, (err, zipped) => {
    if (err) res.send(body)
    else res.set('Content-Encoding', 'gzip').send(zipped)
  })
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
      // 선택: 소속 MCN·에이전시와 추천 코드. 둘 다 입력하면 서버에서 짝을 확인합니다.
      agency: z.coerce.number().int().positive().optional().catch(undefined),
      code: z.string().trim().max(12).optional(),
      // 틱톡으로 가입하면 아이디는 TikTok 로그인 뒤 공식 아이디로 채웁니다.
      handle: req.body.tiktokSignup
        ? z.literal('').or(z.undefined()).transform(() => '')
        : text.transform(normalizeHandle).refine(Boolean, '틱톡 아이디(@아이디)를 확인해 주세요.'),
      name: z.string().trim().max(40).optional(),
      field: text,
      experience: text,
    },
    문의: { category: text, message: text.max(2500) },
  }
  const kind = common.kind.parse(req.body.kind)
  const { contact, consent, ...details } = z.object({ ...common, ...fields[kind] }).parse(req.body) as Record<string, any>
  if (kind === 'creator') {
    if (req.body.tiktokSignup) details.tiktokSignup = true
    const code = String(details.code || '').toUpperCase()
    delete details.agency
    delete details.code
    if (req.body.agency || code) {
      const partner = one(
        "SELECT id,name FROM users WHERE role='agency' AND code=? AND (? = 0 OR id=?)",
        code,
        Number(req.body.agency) || 0,
        Number(req.body.agency) || 0,
      )
      check(partner, '추천 코드가 맞지 않습니다. 코드를 다시 확인해 주세요.', 400)
      Object.assign(details, { agency: partner.name, code, agencyId: partner.id })
    }
  }
  const u = user(req)
  // 회원가입은 /api/signup에서 계정을 먼저 만듭니다. 소셜 가입은 로그인 전에 신청서를 내므로 약관 동의를 함께 받습니다.
  const agreed = !u && kind !== '문의' ? agreement(req.body.agree) : null
  const c = !u && (!demo || kind === '문의') ? claim(req, res) : null
  const display = String(req.body.company || req.body.name || (details.handle ? '@' + details.handle : '')).slice(0, 40)
  const id = transaction(() => {
    if (u?.role === 'guest' && display && kind !== '문의') run('UPDATE users SET name=? WHERE id=?', display, u.id)
    const uid = kind === '문의' ? u?.id : u?.id || (demo ? account(display) : null)
    // 연락처·문의 내용은 알림에 넣지 않고 관리 화면에서만 봅니다.
    if (kind === '문의') todo('ask', '새 문의 답변', `${details.category} 문의가 접수되었습니다.`)
    else todo('apply', '새 모집 신청 검토', `${{ brand: '브랜드', agency: 'MCN·에이전시', creator: '크리에이터' }[kind]} 신청이 접수되었습니다${display ? ` · ${display}` : ''}.`)
    return run(
      'INSERT INTO requests(kind,uid,claim,contact,detail) VALUES(?,?,?,?,?)',
      kind,
      uid || null,
      c,
      contact,
      JSON.stringify({ ...details, consent, ...(agreed ? { agreed: JSON.parse(agreed).version } : {}) }),
    )
  })
  res.json({ id })
})
// 가입 링크의 추천 코드를 MCN·에이전시 이름으로 바꿔 보여 줍니다.
app.get('/api/referral', rateLimit({ windowMs: 60000, limit: dev ? 120 : 20 }), (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase()
  const partner = /^[A-Z0-9]{4,12}$/.test(code)
    ? one("SELECT id,name FROM users WHERE role='agency' AND code=?", code)
    : undefined
  // 없는 코드도 200으로 답해 브라우저 콘솔에 오류가 남지 않게 합니다.
  res.json(partner ? { ...partner, code } : { found: false })
})
app.post(
  '/api/upload',
  express.raw({ type: ['image/png', 'image/webp', 'image/jpeg'], limit: '5mb' }),
  async (req, res) => {
    check(user(req))
    check(Buffer.isBuffer(req.body), 'JPG, PNG, WebP 이미지만 업로드할 수 있습니다.', 400)
    const file = token() + '.webp'
    // 검사값만 어긋난 사진은 받아 다시 저장하고, 잘렸거나 읽을 수 없는 파일은 이유를 알려 줍니다.
    const img = sharp(req.body, { limitInputPixels: 20000000, failOn: 'truncated' })
    const format = await img.metadata().then((m) => m.format, () => '')
    check(['jpeg', 'png', 'webp'].includes(format || ''), '이미지를 확인해 주세요.', 400)
    const image = await img
      .rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 87 })
      .toBuffer()
      .catch(() => null)
    check(image, '이미지를 읽을 수 없습니다. 파일이 손상되지 않았는지 확인하고 다시 올려 주세요.', 400)
    await writeFile(folder + '/uploads/' + file, image)
    res.json({ url: '/uploads/' + file })
  },
)
app.post('/api/action/:action', (req, res) => {
  const u = user(req)
  check(u && u.role !== 'guest')
  res.json(
    transaction(() => {
      const result = change(u, req.params.action, req.body)
      // 이 작업으로 제휴가 끝나 열 수 없게 된 예정 방송과 청구를 정리합니다.
      dropEndedLives(u.id)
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
// Bound decoded image sizes in the dashboard. Only read known local WebP files.
app.get(/^\/thumb\/(img|uploads)\/([\w-]+\.webp)$/, async (req, res) => {
  check(user(req))
  const base = req.params[0] === 'uploads' ? folder + '/uploads' : dev ? 'web/public/img' : 'dist/img'
  const image = await sharp(resolve(base, req.params[1]))
    .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer()
    .catch(() => null)
  if (!image) return res.sendStatus(404)
  res.set('Cache-Control', 'private, max-age=86400').type('image/webp').send(image)
})
app.use('/uploads', express.static(folder + '/uploads', { fallthrough: false }))
// 쓰이지 않는 업로드 이미지와 끝난 제휴의 예정 방송은 시작할 때와 하루에 한 번 정리합니다.
const sweep = () => {
  try {
    sweepUploads()
  } catch (e) {
    console.error('업로드 정리 실패', e)
  }
  try {
    // 끝난 제휴·탈퇴한 크리에이터의 예정 방송과 청구 정리(기존 DB에 남은 것 포함)
    transaction(() => dropEndedLives())
  } catch (e) {
    console.error('끝난 제휴 방송 정리 실패', e)
  }
}
sweep()
setInterval(sweep, 24 * 3600000).unref()
// 방송 전날·결제 기한·계약 만료 같은 일정 알림은 시작할 때와 한 시간마다 확인합니다(같은 알림은 한 번만).
const remind = () => {
  try {
    transaction(() => runReminders())
  } catch (e) {
    console.error('일정 알림 실패', e)
  }
}
remind()
setInterval(remind, 3600000).unref()
const handle: ErrorRequestHandler = (err, req, res, next) => {
  if (err instanceof z.ZodError) {
    const issue = err.issues[0]
    const field = String(issue.path.at(-1) || '')
    const labels: Record<string, string> = {
      email: '이메일', password: '비밀번호', name: '이름', contact: '연락처', handle: '틱톡 계정',
      link: '링크', qty: '수량', rate: '수수료율', price: '판매가', stock: '재고', cost: '공급가',
      starts: '시작일', ends: '종료일', expires: '만료일', content: '콘텐츠 주소', title: '제목',
    }
    return res.status(400).json({ error: /[가-힣]/.test(issue.message)
      ? issue.message
      : labels[field] ? labels[field] + ' 입력값을 확인해 주세요.' : '입력 형식과 필수 항목을 확인해 주세요.' })
  }
  if (err.status === 413) return res.status(413).json({ error: '파일이 너무 큽니다. 파일 크기를 줄인 후 다시 시도해 주세요.' })
  if (typeof err.code === 'number') return res.status(err.code).json({ error: err.message })
  if (err.errcode === 2067) return res.status(409).json({ error: '이미 등록된 정보입니다.' })
  // 다른 기록이 참조하는 행을 지우려 할 때(외래 키)
  if (err.errcode === 787) return res.status(409).json({ error: '연결된 기록이 있어 처리할 수 없습니다. 연결된 방송·청구·제휴를 먼저 정리해 주세요.' })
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
app.get([...publicPages, '/index.html', '/dashboard'], async (req, res) => {
  const path = req.path === '/dashboard' || publicPages.includes(req.path) ? req.path : '/'
  const html = vite
    ? await vite.transformIndexHtml(path, await readFile('web/index.html', 'utf8'))
    : await readFile('dist/index.html', 'utf8')
  if (path === '/dashboard') {
    // Keep one animation running across bootstrap, lazy imports and the first data request.
    return res.set('Cache-Control', 'no-cache').type('html').send(
      html
        .replace('</head>', '<link rel="stylesheet" href="/dashboard-loading.css"></head>')
        .replace('</body>', `<div class="dashboardLoader" role="status" aria-label="대시보드 로딩 중">
          <img src="/mark.svg" alt="" fetchpriority="high">
        </div></body>`),
    )
  }
  const query = req.originalUrl.slice(req.path.length)
  const site = tunnelOrigin(dev, req.get('host')) ?? origin
  res
    .set('Cache-Control', 'no-cache')
    .type('html')
    .send(shareHtml(html, site, path, query, config()))
})
app.get('/robots.txt', (_req, res) =>
  res.type('text/plain').send(
    ['User-agent: *', ...['/api/', '/auth/', '/dashboard', '/preview', '/reset', '/welcome', '/pay/'].map((p) => 'Disallow: ' + p), 'Allow: /', '', 'Sitemap: ' + origin + '/sitemap.xml', ''].join('\n'),
  ),
)
app.get('/sitemap.xml', (_req, res) =>
  res.type('application/xml').send(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      [...publicPages, '/signup'].map((p) => '  <url><loc>' + new URL(p, origin).href + '</loc></url>').join('\n') +
      '\n</urlset>\n',
  ),
)
// 없는 주소는 404로 답하고, 화면은 '페이지를 찾을 수 없습니다'를 보여 줍니다(파일·개발 모듈 주소는 아래 정적 처리로 넘김).
app.get('/{*path}', async (req, res, next) => {
  const path = req.path.replace(/\/+$/, '') || '/'
  if (isPage(path) || /\.[a-z0-9]+$/i.test(path) || !req.accepts('html') || /^\/(@|src\/|node_modules\/|__)/.test(path)) return next()
  const html = vite
    ? await vite.transformIndexHtml(req.path, await readFile('web/index.html', 'utf8'))
    : await readFile('dist/index.html', 'utf8')
  res.status(404).set('Cache-Control', 'no-cache').type('html').send(html.replace('</head>', '<meta name="robots" content="noindex"></head>'))
})
if (vite) app.use(vite.middlewares)
else {
  app.use(express.static('dist'))
  app.get(/\.[a-z0-9]+$/i, (_, res) => res.status(404).type('text/plain').send('파일이 없습니다.'))
  app.get('/{*path}', (_, res) => res.sendFile(resolve('dist/index.html')))
}
app.use(handle)
server.listen(Number(process.env.PORT || 3098), '127.0.0.1', () =>
  console.log('틱+똑똑해', origin, folder),
)
