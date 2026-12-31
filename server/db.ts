import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomBytes, randomInt, createHash } from 'node:crypto'
import { initial, type Row } from '../web/src/catalog.ts'
export const dev = process.argv.includes('--dev') && process.env.NODE_ENV !== 'production'
export const demo = dev && process.env.DEMO !== 'false'
export const folder =
  (process.env.DATA_DIR || 'data') + '/' + (demo ? 'demo' : dev ? 'local' : 'production')
mkdirSync(folder + '/uploads', { recursive: true })
export const db = new DatabaseSync(folder + '/app.sqlite')
export const one = (q: string, ...p: SQLInputValue[]) => db.prepare(q).get(...p) as Row | undefined
export const rows = (q: string, ...p: SQLInputValue[]) => db.prepare(q).all(...p) as Row[]
export const run = (q: string, ...p: SQLInputValue[]) =>
  Number(db.prepare(q).run(...p).lastInsertRowid)
/** 바뀐 행 수(조건부 UPDATE로 상태를 잠글 때) */
export const changes = (q: string, ...p: SQLInputValue[]) => Number(db.prepare(q).run(...p).changes)
export const token = () => randomBytes(32).toString('hex')
export const hash = (s: string) => createHash('sha256').update(s).digest('hex')
export function transaction<T>(fn: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const data = fn()
    db.exec('COMMIT')
    return data
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function account(name: string, role = 'guest') {
  return run('INSERT INTO users(name,role,avatar) VALUES(?,?,?)', name, role, randomInt(1, 51))
}
// 스키마에 정의한 상수만 사용한다. 같은 모듈의 변경은 한 트랜잭션에서 함께 적용한다.
export function column(table: string, name: string, type: string) {
  if (!one('SELECT 1 FROM pragma_table_info(?) WHERE name=?', table, name))
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
}
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL;')
transaction(() => {
  db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT,role TEXT,agency INTEGER REFERENCES users,avatar INTEGER,custom TEXT,bio TEXT DEFAULT '',visible INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,uid INTEGER REFERENCES users,expires INTEGER);
CREATE TABLE IF NOT EXISTS identities(provider TEXT,subject TEXT,uid INTEGER REFERENCES users,secret TEXT,expires INTEGER,scope TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(provider,subject),UNIQUE(provider,uid));
CREATE TABLE IF NOT EXISTS oauth(state TEXT PRIMARY KEY,provider TEXT,uid INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY,kind TEXT,uid INTEGER REFERENCES users,claim TEXT,contact TEXT,detail TEXT,status TEXT DEFAULT '접수',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS revisions(id INTEGER PRIMARY KEY,settings TEXT,draft INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users,action TEXT,target TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY,name TEXT,external TEXT UNIQUE,brand INTEGER REFERENCES users);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,shop INTEGER REFERENCES shops,brand INTEGER REFERENCES users,name TEXT,image TEXT,link TEXT,external TEXT,info TEXT,status TEXT DEFAULT '검토',visible INTEGER DEFAULT 0,UNIQUE(shop,external));
CREATE TABLE IF NOT EXISTS skus(id INTEGER PRIMARY KEY,product INTEGER REFERENCES products,name TEXT,stock INTEGER CHECK(stock>=0),external TEXT,UNIQUE(product,external));
CREATE TABLE IF NOT EXISTS terms(id INTEGER PRIMARY KEY,sku INTEGER REFERENCES skus,cost INTEGER,price INTEGER,rate REAL,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY,product INTEGER REFERENCES products,creator INTEGER REFERENCES users,accepted INTEGER DEFAULT 0,confirmed INTEGER DEFAULT 0,sample TEXT DEFAULT '준비',lesson TEXT DEFAULT '교육 전',UNIQUE(product,creator));
CREATE TABLE IF NOT EXISTS lives(id INTEGER PRIMARY KEY,campaign INTEGER REFERENCES campaigns,title TEXT,at TEXT,status TEXT,image TEXT,link TEXT,post TEXT,visible INTEGER,priority INTEGER,test INTEGER);
CREATE TABLE IF NOT EXISTS live_streams(live INTEGER PRIMARY KEY REFERENCES lives ON DELETE CASCADE,stream TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,shop INTEGER REFERENCES shops,external TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP,source TEXT,UNIQUE(shop,external));
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,oid INTEGER REFERENCES orders,sku INTEGER REFERENCES skus,terms INTEGER REFERENCES terms,campaign INTEGER REFERENCES campaigns,qty INTEGER,status TEXT DEFAULT '주문',payment TEXT,actual INTEGER,tracking TEXT);
CREATE TABLE IF NOT EXISTS invites(id INTEGER PRIMARY KEY,agency INTEGER REFERENCES users,creator INTEGER REFERENCES users,status TEXT DEFAULT '초대',UNIQUE(agency,creator));
CREATE TABLE IF NOT EXISTS evidence(product INTEGER PRIMARY KEY REFERENCES products,description TEXT);
CREATE TABLE IF NOT EXISTS settlement_log(id INTEGER PRIMARY KEY,item INTEGER REFERENCES items,amount INTEGER,method TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS shop_scopes(shop INTEGER PRIMARY KEY REFERENCES shops,market TEXT,grants TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sync(id INTEGER PRIMARY KEY,status TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tiktok_accounts(uid INTEGER PRIMARY KEY REFERENCES users,handle TEXT UNIQUE,name TEXT DEFAULT '',verified INTEGER DEFAULT 0,synced TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tiktok_clips(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users,post TEXT,title TEXT DEFAULT '',cover TEXT DEFAULT '',created TEXT,source TEXT,visible INTEGER DEFAULT 1,UNIQUE(uid,post));
CREATE VIEW IF NOT EXISTS current_skus AS SELECT s.*,t.id term,t.price,t.cost,t.rate FROM skus s JOIN terms t ON t.id=(SELECT max(id) FROM terms WHERE sku=s.id);`)
  // MCN·에이전시 추천 코드. 기존 DB에는 열을 추가하고 시연 MCN에 기본 코드를 줍니다.
  if (!one("SELECT 1 FROM pragma_table_info('users') WHERE name='code'")) {
    db.exec('ALTER TABLE users ADD COLUMN code TEXT')
    if (demo) run("UPDATE users SET code='BRICKS' WHERE id=2 AND role='agency'")
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_code ON users(code)')
  // 이메일 회원가입: 이메일은 소문자로 저장하고 비밀번호는 scrypt 해시만 보관합니다.
  column('users', 'email', 'TEXT')
  column('users', 'password', 'TEXT')
  // 보완 요청·보류할 때 신청자에게 보여 주는 안내
  column('requests', 'note', "TEXT DEFAULT ''")
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email)')
})

// 헷갈리는 글자(0·O·1·I)를 뺀 6자리 추천 코드
export function newCode() {
  for (;;) {
    const code = Array.from(randomBytes(6), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('')
    if (!one('SELECT 1 FROM users WHERE code=?', code)) return code
  }
}
// 승인된 MCN·에이전시에는 추천 코드가 항상 있도록 채웁니다.
for (const { id } of rows("SELECT id FROM users WHERE role='agency' AND code IS NULL"))
  run('UPDATE users SET code=? WHERE id=?', newCode(), id)
if (!one('SELECT id FROM revisions'))
  transaction(() => {
    run('INSERT INTO revisions(settings,draft) VALUES(?,0)', JSON.stringify(initial))
    run("INSERT INTO shops(name,external) VALUES('TikTok똑해',?)", demo ? 'DEMO-KR' : null)
    if (!demo) return
    account('TikTok똑해', 'admin')
    account('브릭스 MCN', 'agency')
    account('하린', 'creator')
    account('로지랩', 'brand')
    account('윤슬', 'creator')
    db.exec(`UPDATE users SET agency=2 WHERE id=3; UPDATE users SET code='BRICKS' WHERE id=2; UPDATE users SET visible=1,bio='일상의 빛을 담는 컬러 코스메틱' WHERE id=4;
INSERT INTO products VALUES(1,1,4,'로지 글로우 립 틴트','/img/product.webp','','P-01','수분 광택 립 틴트 · 4g','승인',1);
INSERT INTO skus VALUES(1,1,'01 로즈',96,'R01'),(2,1,'02 코랄',59,'C02');
INSERT INTO terms(sku,cost,price,rate) VALUES(1,9000,19000,12),(2,9000,19000,12);
INSERT INTO campaigns VALUES(1,1,3,1,1,'수령','리허설 완료'),(2,1,5,1,1,'수령','리허설 완료');
INSERT INTO orders(shop,external,source) VALUES(1,'DEMO-1001','시연'),(1,'DEMO-1002','시연'),(1,'DEMO-1003','시연'),(1,'DEMO-1004','시연');
INSERT INTO items(oid,sku,terms,campaign,qty,status,payment,actual) VALUES(1,1,1,1,2,'배송 완료','플랫폼',4560),(2,1,1,1,2,'주문',NULL,NULL),(3,2,2,2,1,'반품',NULL,NULL),(4,2,2,2,1,'배송 완료',NULL,NULL);`)
    for (let i = 1; i < 3; i++)
      run(
        "INSERT INTO lives VALUES(?,?,?,datetime('now',?),?,?,'','',1,?,1)",
        i,
        i,
        i === 1 ? '하린의 로지 메이크업' : '윤슬의 코랄 룩',
        i === 1 ? '+33 hours' : '-15 hours',
        i === 1 ? '방송 예정' : '종료',
        i === 1 ? '/img/hero-m.webp' : '/img/s3-m.webp',
        i,
      )
  })
// Seed the two public demo profiles once, including existing demo installations.
if (demo && !one("SELECT name FROM sqlite_master WHERE name='demo_directory_v1'")) {
  transaction(() => {
    db.exec('CREATE TABLE demo_directory_v1(applied TEXT DEFAULT CURRENT_TIMESTAMP)')
    run('INSERT INTO demo_directory_v1 DEFAULT VALUES')
    for (const [uid, bio] of [
      [3, '뷰티 · 피부 표현과 립 컬러를 직접 비교해요.'],
      [5, '라이프스타일 · 일상에 어울리는 컬러를 소개해요.'],
    ] as const) {
      run(
        "UPDATE users SET visible=1,bio=? WHERE id=? AND role='creator' AND bio='' AND custom IS NULL",
        bio,
        uid,
      )
    }
  })
}
// 주문·방송이 많아져도 대시보드와 정산 계산이 느려지지 않게 자주 찾는 칸에 색인을 둡니다.
db.exec(`CREATE INDEX IF NOT EXISTS items_campaign ON items(campaign);
CREATE INDEX IF NOT EXISTS items_oid ON items(oid);
CREATE INDEX IF NOT EXISTS terms_sku ON terms(sku);
CREATE INDEX IF NOT EXISTS lives_campaign ON lives(campaign);
CREATE INDEX IF NOT EXISTS settlement_item ON settlement_log(item);`)
// 예전 운영사 이름 '셀러브릭스'(또는 잠시 쓴 '똑해')로 저장된 관리자·상점 이름과 게시 설정(약관 문구)을 'TikTok똑해'로 바꿉니다.
transaction(() => {
  run("UPDATE users SET name='TikTok똑해' WHERE role='admin' AND name IN ('셀러브릭스','똑해')")
  run("UPDATE shops SET name='TikTok똑해' WHERE name IN ('셀러브릭스','똑해')")
  run("UPDATE revisions SET settings=REPLACE(settings,'셀러브릭스','TikTok똑해') WHERE settings LIKE '%셀러브릭스%'")
  for (const [from, to] of [
    ['운영사  똑해', '운영사  TikTok똑해'],
    ['반품은 똑해가', '반품은 TikTok똑해가'],
  ])
    run('UPDATE revisions SET settings=REPLACE(settings,?,?) WHERE instr(settings,?)>0', from, to, from)
})
export function config(draft = 0) {
  const saved = one(
    'SELECT id,settings FROM revisions WHERE draft=? ORDER BY id DESC LIMIT 1',
    draft,
  )
  const settings = saved?.settings
  if (!settings) return null
  const stored = JSON.parse(settings)
  if (
    demo &&
    saved?.id === 1 &&
    stored.theme === 4 &&
    !stored.building &&
    !stored.mobile &&
    !stored.studioTheme
  )
    stored.theme = initial.theme
  // Supply new designs for older revisions without rewriting the administrator's data.
  return {
    ...initial,
    ...stored,
    positions: initial.positions.map((pos, i) => stored.positions?.[i] ?? pos),
  }
}
