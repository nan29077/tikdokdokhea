// 앱 안 알림함과 알림 종류별 문구. 문구는 최고 관리자가 '알림 문구 관리'에서 바꿉니다.
// 카카오 알림톡은 발송 대행사 키(ALIMTALK_API_KEY, ALIMTALK_SENDER_KEY)와 종류별 심사 승인 템플릿 코드가 있어야 나갑니다.
// 키가 없으면 앱 알림만 남기고 알림톡 상태를 '키 없음'으로 기록합니다. 키가 있으면 '발송 대기'로 쌓아 두고,
// 대행사 계약 후 deliverKakao()에 그 대행사의 발송 API 호출만 채우면 됩니다.
import { z } from 'zod'
import { column, db, one, rows, run, transaction } from './db.ts'
import type { Row } from '../web/src/catalog.ts'

/** 알림 종류: [키, 이름, 기본 제목, 기본 본문, 이동할 메뉴] */
export const noticeKinds = [
  ['approved', '파트너 가입 승인', '파트너 가입이 승인되었어요', '{이름}님, TikTok똑해 파트너 가입이 승인되었습니다. 대시보드에서 업무를 시작해 보세요.', 'home'],
  ['offer', '지정 제휴 제안', '{상품} 제휴 제안이 도착했어요', '{이름}님께 {상품} 지정 제휴 제안이 도착했습니다. 조건을 확인하고 수락해 주세요.', 'offers'],
  ['offer_changed', '제휴 조건 변경·종료', '{상품} 제휴 {결과}', '{셀러}님과 진행하는 {상품} 제휴가 {결과}되었습니다. {메모}', 'offers'],
  ['offer_declined', '제휴 제안 거절', '{셀러}님이 {상품} 제휴를 거절했어요', '{셀러}님이 {상품} 지정 제휴 제안을 거절했습니다. {메모}', 'offers'],
  ['invite', '소속 초대', '{소속사} 소속 초대', '{이름}님, {소속사}에서 소속 초대를 보냈습니다. 제휴 제안 메뉴에서 수락하거나 거절할 수 있어요.', 'offers'],
  ['invite_result', '소속 초대 응답', '{셀러}님이 소속 초대를 {결과}했어요', '{셀러}님이 소속 초대를 {결과}했습니다.', 'people'],
  ['link_request', '소속 계약 요청', '{소속사} 소속 계약 요청', '{이름}님, {소속사}에서 소속 계약을 요청했습니다. 7일 안에 소속 계약 메뉴에서 확인해 주세요.', 'links'],
  ['open_apply', '오픈 제휴 신청 접수', '{셀러}님이 {상품} 오픈 제휴를 신청했어요', '{셀러}님이 {상품} 오픈 제휴를 신청했습니다. 오픈 제휴 메뉴에서 승인 여부를 정해 주세요.', 'open'],
  ['open_result', '오픈 제휴 신청 결과', '{상품} 오픈 제휴 신청 {결과}', '{이름}님의 {상품} 오픈 제휴 신청이 {결과}되었습니다. {메모}', 'open'],
  ['ad_request', '광고 코드 요청', '{브랜드} 광고 코드 요청', '{브랜드}에서 {상품} 영상의 광고 승인 코드를 요청했습니다. 광고 기간 {기간}일. 광고 코드 메뉴에서 코드를 붙여 넣어 주세요.', 'adcodes'],
  ['ad_submit', '광고 코드 제출', '{셀러}님이 광고 코드를 보냈어요', '{셀러}님이 {상품} 광고 승인 코드를 제출했습니다. 코드 만료일 {만료일}.', 'adcodes'],
  ['ad_result', '광고 코드 확인 결과', '{상품} 광고 코드 {결과}', '{브랜드}에서 {상품} 광고 코드를 {결과} 처리했습니다. {메모}', 'adcodes'],
  ['ad_expiring', '광고 코드 만료 임박', '{상품} 광고 코드가 곧 만료돼요', '{상품} 광고 승인 코드가 {만료일}에 만료됩니다. 광고를 이어 가려면 새 코드를 요청하거나 제출해 주세요.', 'adcodes'],
  ['statement', '정산 명세서 확정', '{월} 정산 명세서가 확정되었어요', '{이름}님의 {월} 정산 명세서가 확정되었습니다. {구분} {금액}. 알림을 누르면 명세서를 볼 수 있어요.', 'tax'],
  ['paid', '정산 지급 완료', '{월} 정산금이 지급되었어요', '{이름}님께 {월} 정산금 {금액}을 지급했습니다.', 'tax'],
  ['repay_request', '환수 입금 요청', '{월} 정산 환수 금액 입금 요청', '{이름}님, 정산 확정 뒤 생긴 환불·반품으로 {금액}을 돌려받아야 하는데 차감할 다음 지급액이 없어 입금을 요청드립니다. {기한}까지 입금하고 정산 명세서에서 입금자명을 남겨 주세요. 기한까지 입금하지 않으면 다음 정산금에서 자동으로 뺍니다.', 'tax'],
  ['repay_sent', '환수 입금 알림', '{셀러}님이 환수 금액을 입금했어요', '{셀러}님이 {월} 환수 금액 {금액}을 입금했다고 알렸습니다. 세금·정산 명세서에서 입금을 확인해 주세요.', 'tax'],
  ['repay_done', '환수 입금 확인', '{월} 환수 금액 입금이 확인되었어요', '{이름}님이 보낸 {월} 환수 금액 {금액} 입금을 확인했습니다.', 'tax'],
  ['repay_update', '환수 입금 요청 변경', '{월} 환수 입금 요청: {결과}', '{이름}님의 {월} 환수 금액 {금액} 입금 요청 안내입니다. {메모}', 'tax'],
  ['repay_overdue', '환수 입금 기한 지남', '{셀러}님 환수 입금 기한이 지났어요', '{셀러}님의 {월} 환수 금액 {금액} 입금 기한({기한})이 지났습니다. 입금 여부를 확인해 주세요.', 'tax'],
  ['link_change', '소속 계약 변경 요청', '{소속사} 소속 계약 {내용} 요청', '{이름}님, {소속사}에서 소속 계약 {내용}을 요청했습니다. 소속 계약 메뉴에서 동의 여부를 정해 주세요.', 'links'],
  ['link_result', '소속 계약 진행 결과', '{셀러}님 소속 계약 {결과}', '{셀러}님과 {소속사}의 소속 계약: {결과}. {메모}', 'links'],
  ['leave_request', '소속 해제 신청', '{셀러}님이 소속 해제를 신청했어요', '{셀러}님이 {소속사} 소속 해제를 신청했습니다. {메모}', 'links'],
  ['leave_result', '소속 해제 결과', '소속 해제 {결과}', '{셀러}님의 {소속사} 소속 해제: {결과}. {메모}', 'links'],
  ['charge_request', '고정비 청구', '{상품} 방송 고정비가 청구되었어요', '{이름}님, {상품} 방송 고정비 {금액}(부가세 포함)이 청구되었습니다. 고정비 청구·결제 메뉴에서 결제해 주세요.', 'billing'],
  ['charge_refund', '고정비 취소·환불', '{상품} 고정비 {결과}', '{상품} 고정비 청구가 {결과} 처리되었습니다. {금액}', 'billing'],
  ['sample_update', '샘플·콘텐츠 진행', '{상품} {결과}', '{상품} 제휴의 샘플·콘텐츠 진행: {결과}. {메모}', 'training'],
  ['offer_accepted', '제휴 제안 수락', '{셀러}님이 {상품} 제휴를 수락했어요', '{셀러}님이 {상품} 지정 제휴 제안을 수락했습니다.', 'offers'],
  ['match_result', '제휴 요청 검토 결과', '{상품} 제휴 요청 {결과}', '{셀러}님과의 {상품} 제휴 요청이 {결과} 처리되었습니다. {메모}', 'matches'],
  ['live_approval', '방송 일정 승인 요청', '{셀러}님 {상품} 방송 일정 승인 요청', '{셀러}님이 {상품} 고정비 방송({일정})을 등록했습니다. 승인하면 방송 1회 고정비가 청구됩니다. 라이브·숏폼 메뉴에서 승인 여부를 정해 주세요.', 'live'],
  ['live_result', '방송 일정 승인 결과', '{상품} 방송 일정 {결과}', '{상품} 방송({일정}) 일정이 {결과} 처리되었습니다. {메모}', 'live'],
  ['tap_invite', 'TAP 캠페인 참여 동의 요청', '{캠페인} TAP 캠페인 참여 동의 요청', '{이름}님, {요청}에서 {캠페인} TAP 파트너 캠페인 참여를 요청했습니다. 파트너 캠페인 메뉴에서 동의해 주세요.', 'tap'],
  ['tap_join', 'TAP 캠페인 참여 신청', '{셀러}님이 {캠페인} 참여를 신청했어요', '{셀러}님이 {캠페인} TAP 파트너 캠페인 참여를 신청했습니다. 파트너 캠페인 메뉴에서 확인해 주세요.', 'tap'],
  ['tap_consent', 'TAP 참여 요청 응답', '{셀러}님이 {캠페인} 참여 요청에 {결과}했어요', '{셀러}님이 {캠페인} TAP 파트너 캠페인 참여 요청에 {결과}했습니다.', 'tap'],
  ['tap_result', 'TAP 캠페인 참여 결과', '{캠페인} TAP 참여 {결과}', '{캠페인} TAP 파트너 캠페인 참여 신청이 {결과}되었습니다. {메모}', 'tap'],
  ['support_reply', '1:1 상담 답변', '문의하신 내용에 답변이 도착했어요', '{이름}님, {분류} 문의에 TikTok똑해 상담팀이 답변했습니다. 알림을 누르면 상담 내역을 볼 수 있어요.', '/?help=list'],
  ['product_result', '상품 검토 결과', '{상품} 상품 {결과}', '{상품} 상품이 {결과} 처리되었습니다. {메모}', 'products'],
  ['showroom', '쇼룸 공개 결과', '내 프로필이 쇼룸에 {결과}되었어요', '{이름}님의 프로필이 쇼룸에 {결과}되었습니다.', 'profile'],
  ['tap_product', 'TAP 상품 심사 결과', '{캠페인} · {상품} 심사 {결과}', '{캠페인} TAP 캠페인에 낸 {상품} 상품 심사가 {결과} 처리되었습니다.', 'tap'],
  ['live_remind', '방송 하루 전 알림', '{상품} 방송이 24시간 안에 시작돼요', '{셀러}님의 {상품} 방송 일정: {일정}(한국 시간). 상품 재고와 샘플, 방송 링크를 미리 확인해 주세요.', 'live'],
  ['live_end', '방송 종료 확인', '{상품} 방송이 아직 방송 중으로 표시돼요', '{상품} 방송({일정} 시작)이 12시간 넘게 방송 중으로 남아 있습니다. 방송이 끝났다면 라이브·숏폼 메뉴에서 방송 종료를 눌러 주세요.', 'live'],
  ['charge_due', '고정비 결제 기한 알림', '{상품} 방송 고정비를 결제해 주세요', '{상품} 방송({일정})이 3일 안으로 다가왔지만 고정비 {금액}(부가세 포함)이 아직 결제되지 않았습니다. 고정비 청구·결제 메뉴에서 결제해 주세요.', 'billing'],
  ['link_expiring', '소속 계약 만료 임박', '{소속사} 소속 계약이 {남은일} 뒤 끝나요', '{셀러}님과 {소속사}의 소속 계약이 {만료일}에 끝납니다. 계속 함께하려면 만료 전에 소속 계약 메뉴에서 연장을 진행해 주세요.', 'links'],
  ['offer_ending', '제휴 종료 임박', '{상품} 제휴가 {만료일}에 끝나요', '{셀러}님과 진행하는 {상품} 제휴가 {만료일}에 끝납니다. 종료일 뒤로는 방송을 편성할 수 없으니 남은 콘텐츠와 방송을 확인해 주세요.', 'offers'],
  ['brief', '콘텐츠 브리프 도착·변경', '{상품} 콘텐츠 브리프 {결과}', '{상품} 제휴의 콘텐츠 브리프 {결과} 안내입니다. 제출 마감일: {마감일}. 제휴 제안 메뉴에서 촬영 포인트와 필수 문구를 확인해 주세요.', 'offers'],
  ['brief_due', '콘텐츠 마감 임박', '{상품} 콘텐츠 마감이 {마감일}이에요', '{상품} 콘텐츠 제출 마감일은 {마감일}입니다. 샘플·교육·리허설 메뉴에서 영상 주소를 제출해 주세요.', 'training'],
  ['shop_expiring', '샵 위임 만료 임박', '{샵} 샵 위임이 {만료일}에 만료돼요', '{샵} 상점의 TikTok Shop 위임이 {만료일}에 만료됩니다. Seller Center에서 다시 승인하고 TikTok똑해에 알려 주세요.', 'shops'],
  ['violation', '위반 기록 등록', '{종류} 위반 기록이 {결과}되었어요', '{셀러}님의 {종류} 위반 기록이 {결과}되었습니다. {메모}', 'links'],
  ['fee_paid', '관리 수수료 정산 완료', '{월} {셀러}님 관리 수수료가 정산되었어요', '{월} {셀러}님 관리 수수료 {금액} 정산이 기록되었습니다. 관리 수수료 정산 메뉴에서 수령을 확인해 주세요.', 'fees'],
  ['fee_resolved', '관리 수수료 이의 처리', '{월} {셀러}님 관리 수수료 이의가 처리되었어요', '{월} {셀러}님 관리 수수료({금액})에 제기한 이의를 최고 관리자가 처리했습니다. 관리 수수료 정산 메뉴에서 금액을 확인해 주세요.', 'fees'],
  ['admin_todo', '관리자 확인 업무', '할 일 · {업무}', '{내용}', 'home'],
  ['tax_profile', '사업자 정보 확인 요청', '세금계산서 발행 정보를 확인해 주세요', '{이름}님, 정산과 세금계산서 발행을 위해 사업자·지급 정보를 입력해 주세요. 알림을 누르면 입력 화면으로 이동해요.', 'tax'],
] as const
export type NoticeKind = (typeof noticeKinds)[number][0]
const kindKeys = noticeKinds.map((k) => k[0]) as [NoticeKind, ...NoticeKind[]]

transaction(() => {
  db.exec(`CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY,uid INTEGER NOT NULL REFERENCES users,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,link TEXT DEFAULT '',dedupe TEXT,read INTEGER DEFAULT 0,kakao TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS notices_dedupe ON notices(uid,dedupe) WHERE dedupe IS NOT NULL;
CREATE INDEX IF NOT EXISTS notices_uid ON notices(uid,read);
CREATE TABLE IF NOT EXISTS notice_templates(kind TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,enabled INTEGER DEFAULT 1,kakao INTEGER DEFAULT 0,template_code TEXT DEFAULT '',updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS notice_prefs(uid INTEGER PRIMARY KEY REFERENCES users,phone TEXT DEFAULT '',kakao INTEGER DEFAULT 0,agreed TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP);`)
  column('notices', 'cleared', 'INTEGER DEFAULT 0')
  for (const [kind, , title, body] of noticeKinds)
    run('INSERT OR IGNORE INTO notice_templates(kind,title,body) VALUES(?,?,?)', kind, title, body)
  // 예전 기본 문구를 그대로 쓰는 DB만 새 기본 문구로 바꿉니다. 관리자가 고친 문구는 그대로 둡니다.
  for (const [kind, oldBody] of [
    ['approved', '{이름}님, 틱톡똑해 파트너 가입이 승인되었습니다. 대시보드에서 업무를 시작해 보세요.'],
    ['statement', '{이름}님의 {월} 정산 명세서가 확정되었습니다. 지급 예정액 {금액}. 세금·정산 명세서 메뉴에서 확인해 주세요.'],
    ['tax_profile', '{이름}님, 정산과 세금계산서 발행을 위해 세금·정산 명세서 메뉴에서 사업자·지급 정보를 입력해 주세요.'],
    ['repay_request', '{이름}님, 정산 확정 뒤 생긴 환불·반품으로 {금액}을 돌려받아야 하는데 차감할 다음 지급액이 없어 입금을 요청드립니다. {기한}까지 입금하고 정산 명세서에서 입금자명을 남겨 주세요.'],
  ] as const)
    run('UPDATE notice_templates SET body=? WHERE kind=? AND body=?', noticeKinds.find((k) => k[0] === kind)![3], kind, oldBody)
})

const alimtalk = {
  key: process.env.ALIMTALK_API_KEY || '',
  sender: process.env.ALIMTALK_SENDER_KEY || '',
  provider: process.env.ALIMTALK_PROVIDER || '',
}
export const kakaoReady = () => !!(alimtalk.key && alimtalk.sender)

const fill = (text: string, vars: Row) =>
  text.replace(/\{([^{}]{1,12})\}/g, (all, k) => (vars[k] == null ? all : String(vars[k]))).replace(/\{[^{}]{1,12}\}/g, '').trim()

/**
 * 알림을 남깁니다. 같은 dedupe 값이 이미 있으면 다시 만들지 않습니다(만료 임박처럼 반복 확인하는 알림).
 * 사용자 이름은 {이름}으로 자동으로 채웁니다. to를 주면 종류별 기본 메뉴 대신 그 메뉴로 이동합니다.
 */
export function notify(uid: number | null | undefined, kind: NoticeKind, vars: Row = {}, dedupe?: string, to?: string) {
  if (!uid) return
  const user = one('SELECT id,name,left_at FROM users WHERE id=?', uid)
  if (!user || user.left_at) return
  const t = one('SELECT * FROM notice_templates WHERE kind=?', kind)
  if (!t || !t.enabled) return
  if (dedupe && one('SELECT 1 FROM notices WHERE uid=? AND dedupe=?', uid, dedupe)) return
  const all = { 이름: user.name, ...vars }
  const pref = one('SELECT * FROM notice_prefs WHERE uid=?', uid)
  const kakao = !t.kakao ? '' : !pref?.kakao || !pref.phone ? '수신 동의 없음' : !kakaoReady() || !t.template_code ? '키 없음' : '발송 대기'
  const link = to ?? (noticeKinds.find((k) => k[0] === kind)?.[4] || '')
  const nid = run(
    'INSERT INTO notices(uid,kind,title,body,link,dedupe,kakao) VALUES(?,?,?,?,?,?,?)',
    uid,
    kind,
    fill(t.title, all).slice(0, 120),
    fill(t.body, all).slice(0, 1000),
    link,
    dedupe ?? null,
    kakao,
  )
  if (kakao === '발송 대기') deliverKakao(nid)
}
/** 같은 알림을 여러 명에게 보냅니다. */
export function notifyMany(uids: (number | null | undefined)[], kind: NoticeKind, vars: Row = {}, dedupe?: string, to?: string) {
  for (const uid of new Set(uids.filter(Boolean))) notify(uid, kind, vars, dedupe, to)
}
/**
 * 제휴(campaigns) 단위 진행 알림: 크리에이터와 소속 에이전시, 브랜드(TAP 제휴는 제외) 중 받을 쪽을 골라 보냅니다.
 * skip은 처리한 본인(본인에게는 알리지 않음)입니다.
 */
export function campaignNotice(campaign: number, to: ('creator' | 'brand')[], kind: NoticeKind, vars: Row, skip?: number, dedupe?: string) {
  const c = one('SELECT c.creator,c.tap,p.brand,p.name,u.name person,u.agency FROM campaigns c JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator WHERE c.id=?', campaign)
  if (!c) return
  const uids = [...(to.includes('creator') ? [c.creator, c.agency] : []), ...(to.includes('brand') && !c.tap ? [c.brand] : [])]
  notifyMany(uids.filter((x) => x !== skip), kind, { 상품: c.name, 셀러: c.person, ...vars }, dedupe)
}
/** 모든 최고 관리자에게 보냅니다. */
export const notifyAdmins = (kind: NoticeKind, vars: Row = {}, dedupe?: string, to?: string) =>
  notifyMany(rows("SELECT id FROM users WHERE role='admin' AND left_at IS NULL").map((r) => r.id as number), kind, vars, dedupe, to)

/** 최고 관리자가 처리할 새 업무를 알립니다. 누르면 menu(대시보드 메뉴)로 이동합니다. */
export const todo = (menu: string, 업무: string, 내용: string, dedupe?: string) =>
  notifyAdmins('admin_todo', { 업무, 내용 }, dedupe, menu)

/**
 * 알림톡 발송 자리. 발송 대행사(예: NHN Cloud·솔라피·비즈엠 등)를 정하면 이 함수에서 그 대행사의 발송 API를 부르고,
 * 결과에 따라 notices.kakao를 '발송 완료' 또는 '실패'로 바꿉니다. 지금은 발송 대기로 남겨 둡니다.
 */
function deliverKakao(_notice: number) {
  // 대행사 연동 규격을 받은 뒤 구현합니다. 실제 전화번호와 키는 화면이나 로그에 남기지 않습니다.
}

const phone = z
  .string()
  .trim()
  .transform((s) => s.replace(/[^\d]/g, ''))
  .refine((s) => s === '' || /^01\d{8,9}$/.test(s), '휴대폰 번호를 확인해 주세요. 예: 010-1234-5678')

export function noticeData(u: Row) {
  const admin = u.role === 'admin'
  const pref = one('SELECT phone,kakao,agreed FROM notice_prefs WHERE uid=?', u.id)
  return {
    notices: rows('SELECT id,kind,title,body,link,read,kakao,created FROM notices WHERE uid=? AND cleared=0 ORDER BY read,id DESC LIMIT 200', u.id),
    unread: one('SELECT count(*) n FROM notices WHERE uid=? AND read=0', u.id)?.n || 0,
    noticePref: { phone: pref?.phone || '', kakao: !!pref?.kakao, agreed: pref?.agreed || '' },
    noticeSetup: admin
      ? {
          kakaoReady: kakaoReady(),
          provider: alimtalk.provider,
          templates: rows('SELECT * FROM notice_templates').map((t) => {
            const k = noticeKinds.find((x) => x[0] === t.kind)
            return { ...t, kind: t.kind as string, label: k?.[1] || t.kind, defaultTitle: k?.[2] || '', defaultBody: k?.[3] || '', vars: [...new Set(((k?.[2] || '') + (k?.[3] || '')).match(/\{[^{}]+\}/g) || [])] }
          }).sort((a, b) => (kindKeys as string[]).indexOf(a.kind) - (kindKeys as string[]).indexOf(b.kind)),
          stats: rows("SELECT kakao,count(*) n FROM notices WHERE kakao<>'' GROUP BY kakao"),
        }
      : null,
  }
}

export function noticeChange(u: Row, action: string, b: Row): Row | undefined {
  const fail = (msg = '입력값을 확인해 주세요.') => {
    throw Object.assign(new Error(msg), { code: 400 })
  }
  switch (action) {
    case 'noticeRead': {
      if (b.all) run('UPDATE notices SET read=1 WHERE uid=?', u.id)
      else run('UPDATE notices SET read=1 WHERE uid=? AND id=?', u.id, z.coerce.number().int().positive().parse(b.id))
      return { ok: true }
    }
    case 'noticeClear':
      // 반복 확인하는 만료·정보 요청 알림은 지워도 같은 날 다시 생성되지 않도록 키만 남긴다.
      run('DELETE FROM notices WHERE uid=? AND read=1 AND dedupe IS NULL', u.id)
      run("UPDATE notices SET cleared=1,title='',body='' WHERE uid=? AND read=1 AND cleared=0", u.id)
      return { ok: true }
    case 'noticePref': {
      const p = phone.parse(String(b.phone ?? ''))
      const kakao = !!b.kakao
      if (kakao && !p) fail('알림톡을 받으려면 휴대폰 번호를 입력해 주세요.')
      run(
        `INSERT INTO notice_prefs(uid,phone,kakao,agreed) VALUES(?,?,?,CASE WHEN ? THEN CURRENT_TIMESTAMP END)
         ON CONFLICT(uid) DO UPDATE SET phone=excluded.phone,kakao=excluded.kakao,agreed=CASE WHEN excluded.kakao=1 THEN coalesce(notice_prefs.agreed,CURRENT_TIMESTAMP) END,updated=CURRENT_TIMESTAMP`,
        u.id,
        p,
        kakao ? 1 : 0,
        kakao ? 1 : 0,
      )
      return { ok: true }
    }
    case 'noticeTemplate': {
      if (u.role !== 'admin') throw Object.assign(new Error('접근 권한이 없습니다.'), { code: 403 })
      const kind = z.enum(kindKeys).parse(b.kind)
      if (b.reset) {
        const k = noticeKinds.find((x) => x[0] === kind)!
        run('UPDATE notice_templates SET title=?,body=?,updated=CURRENT_TIMESTAMP WHERE kind=?', k[2], k[3], kind)
        return { ok: true }
      }
      const f = z
        .object({
          title: z.string().trim().min(1, '제목을 입력해 주세요.').max(80),
          body: z.string().trim().min(1, '본문을 입력해 주세요.').max(900),
          template_code: z.string().trim().max(60).default(''),
        })
        .parse(b)
      run(
        'UPDATE notice_templates SET title=?,body=?,enabled=?,kakao=?,template_code=?,updated=CURRENT_TIMESTAMP WHERE kind=?',
        f.title,
        f.body,
        b.enabled ? 1 : 0,
        b.kakao ? 1 : 0,
        f.template_code,
        kind,
      )
      return { ok: true }
    }
    case 'noticeTest': {
      if (u.role !== 'admin') throw Object.assign(new Error('접근 권한이 없습니다.'), { code: 403 })
      const kind = z.enum(kindKeys).parse(b.kind)
      notify(u.id, kind, { 상품: '샘플 상품', 브랜드: '샘플 브랜드', 셀러: '샘플 셀러', 소속사: '샘플 소속사', 결과: '승인', 기간: 30, 만료일: '2027-01-31', 월: '2027-01', 금액: '100,000원', 구분: '지급 예정액', 기한: '2027-01-02 18:00', 일정: '2027-01-31 20:00', 캠페인: '샘플 캠페인', 요청: '샘플 소속사', 내용: '관리 수수료 20% 변경', 분류: '1:1', 업무: '샘플 업무', 종류: '콘텐츠 정책', 샵: '샘플 상점', 남은일: '15일', 마감일: '2027-01-31', 메모: '' })
      return { ok: true }
    }
  }
  return undefined
}
