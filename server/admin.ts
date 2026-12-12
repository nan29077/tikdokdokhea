import { demo, one, run, transaction } from './db.ts'
const [, , provider, subject] = process.argv
if (demo || !provider || !subject) throw Error('운영 계정의 제공자와 고유 ID가 필요합니다.')
const identity = one('SELECT uid FROM identities WHERE provider=? AND subject=?', provider, subject)
if (!identity || one("SELECT id FROM users WHERE role='admin'"))
  throw Error('연결된 계정이 없거나 이미 관리자가 있습니다.')
transaction(() => {
  run("UPDATE users SET role='admin' WHERE id=?", identity.uid)
  run('DELETE FROM sessions WHERE uid=?', identity.uid)
  run(
    "INSERT INTO audit(uid,action,target) VALUES(?,'초기 관리자 생성',?)",
    identity.uid,
    String(identity.uid),
  )
})
console.log('초기 관리자 지정 완료. 다시 로그인해 주세요.')
