import { demo, one, run, transaction } from './db.ts'
// 사용법: node --env-file=.env server/admin.ts <제공자> <고유 ID>  또는  server/admin.ts email <가입한 이메일>
const [, , provider, subject] = process.argv
if (demo || !provider || !subject) throw Error('운영 계정의 제공자와 고유 ID(이메일 가입은 email과 가입한 이메일)가 필요합니다.')
const target =
  provider === 'email'
    ? one("SELECT id uid FROM users WHERE email=? AND password IS NOT NULL AND role<>'left'", subject.trim().toLowerCase())
    : one('SELECT uid FROM identities WHERE provider=? AND subject=?', provider, subject)
if (!target || one("SELECT id FROM users WHERE role='admin'"))
  throw Error('연결된 계정이 없거나 이미 관리자가 있습니다.')
transaction(() => {
  run("UPDATE users SET role='admin' WHERE id=?", target.uid)
  run('DELETE FROM sessions WHERE uid=?', target.uid)
  run(
    "INSERT INTO audit(uid,action,target) VALUES(?,'초기 관리자 생성',?)",
    target.uid,
    String(target.uid),
  )
})
console.log('초기 관리자 지정 완료. 다시 로그인해 주세요.')
