// 올린 뒤 어디에도 쓰이지 않는 이미지 정리. 올린 지 하루가 지났는데 DB 어느 칸에도 주소가 없는 파일만 지웁니다.
// (저장 전에 올려 둔 새 이미지는 하루 동안 남겨 둡니다.)
import { readdirSync, statSync, unlinkSync } from 'node:fs'
import { db, folder, rows } from './db.ts'

/** DB의 모든 글자 칸에서 '/uploads/파일명.webp'를 찾아 쓰이는 파일 이름을 모읍니다. */
export function usedUploads() {
  const used = new Set<string>()
  const tables = rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  for (const { name } of tables) {
    const cols = (db.prepare(`SELECT name,type FROM pragma_table_info('${String(name).replace(/'/g, "''")}')`).all() as { name: string; type: string }[])
      .filter((c) => !/INT|REAL/i.test(c.type))
    for (const c of cols)
      for (const r of db.prepare(`SELECT "${c.name}" v FROM "${name}" WHERE "${c.name}" LIKE '%/uploads/%'`).all() as { v: unknown }[])
        for (const m of String(r.v).matchAll(/\/uploads\/([\w-]+\.webp)/g)) used.add(m[1])
  }
  return used
}
export function sweepUploads(olderThanMs = 24 * 3600000) {
  const dir = folder + '/uploads'
  const used = usedUploads()
  let removed = 0
  for (const file of readdirSync(dir)) {
    if (!/^[\w-]+\.webp$/.test(file) || used.has(file)) continue
    const path = dir + '/' + file
    if (Date.now() - statSync(path).mtimeMs < olderThanMs) continue
    unlinkSync(path)
    removed++
  }
  return removed
}
