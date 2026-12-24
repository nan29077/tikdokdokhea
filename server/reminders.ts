// 일정 알림: 화면을 열지 않아도 방송 하루 전, 결제 기한, 계약·제휴·위임 만료, 콘텐츠 마감을 알림함에 남깁니다.
// 서버가 시작할 때와 한 시간마다 실행하며, 같은 일정의 알림은 dedupe 키로 한 번만 만듭니다(날짜가 바뀌면 새로 알림).
import { rows } from './db.ts'
import { addDays, sweepLinks, today } from './cap.ts'
import { chargeTotal } from './billing.ts'
import { campaignNotice, notify, notifyMany, todo } from './notify.ts'
import { adData } from './open.ts'
import { overdueRepay } from './tax.ts'

const when = (at: string) => String(at).replace('T', ' ').slice(0, 16)
/** 지금부터 h시간 뒤의 한국 시각(음수면 지난 시각) */
const kst = (h = 0) => new Date(Date.now() + (9 + h) * 3600000).toISOString().slice(0, 16).replace('T', ' ')
const daysTo = (day: string) => Math.round((Date.parse(day) - Date.parse(today())) / 86400000)
// 열 수 있는 제휴의 방송만 알립니다(끝난 제휴·탈퇴 회원 제외).
const LIVE = `SELECT l.*,substr(replace(l.at,'T',' '),1,16) at16,c.creator,c.tap,c.pricing,c.fixed_fee,p.name product,p.brand,u.name person,u.agency
  FROM lives l JOIN campaigns c ON c.id=l.campaign JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator
  WHERE c.closed=0 AND u.role='creator'`

export function runReminders() {
  // 기한이 지난 소속 계약을 먼저 정리하고(만료 알림 포함), 화면 조회 때만 확인하던 알림도 함께 봅니다.
  sweepLinks()
  adData({ id: 0, role: 'admin' })
  overdueRepay()

  for (const l of rows(`${LIVE} AND l.status='방송 예정' AND at16>? AND at16<=? AND (coalesce(c.ends,'')='' OR c.ends>=substr(l.at,1,10))`, kst(), kst(72))) {
    const day = l.at16 <= kst(24)
    const fixed = l.pricing && l.pricing !== '커미션형' && l.fixed_fee
    const vars = { 상품: l.product, 셀러: l.tap ? 'TAP 참여 셀러' : l.person, 일정: l.at16 }
    if (fixed && l.brand_ok === 0) notify(l.brand, 'live_approval', vars, `live-approve-${l.id}-${l.at16}`)
    if (!day) continue
    if (l.visible) campaignNotice(l.campaign, ['creator', 'brand'], 'live_remind', { 일정: l.at16 }, undefined, `live-day-${l.id}-${l.at16}`)
    else if (!fixed || l.brand_ok === 1) todo('live', '아직 공개하지 않은 방송', `${l.person}님의 ${l.title} 방송(${l.at16})이 24시간 안에 시작되지만 비공개입니다.`, `live-hidden-${l.id}-${l.at16}`)
  }
  for (const l of rows(`${LIVE} AND l.status='방송 중' AND at16<?`, kst(-12)))
    campaignNotice(l.campaign, ['creator'], 'live_end', { 일정: l.at16 }, undefined, `live-end-${l.id}-${l.at16}`)

  for (const g of rows(
    `SELECT g.*,l.at,p.name FROM charges g JOIN lives l ON l.id=g.live JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product
     WHERE g.status='결제 대기' AND g.cancelled_at IS NULL AND l.status='방송 예정' AND substr(replace(l.at,'T',' '),1,16) BETWEEN ? AND ?`,
    kst(), kst(72),
  ))
    notify(g.brand, 'charge_due', { 상품: g.name, 일정: when(g.at), 금액: chargeTotal(g).toLocaleString('ko-KR') + '원' }, `charge-due-${g.id}-${when(g.at)}`)

  // 소속 계약: 만료 30·15·1일 전. 서버가 꺼져 있던 날이 있어도 지금 구간의 알림 하나만 남깁니다.
  for (const l of rows("SELECT l.*,a.name owner,a.role,c.name person FROM agency_links l JOIN users a ON a.id=l.agency JOIN users c ON c.id=l.creator WHERE l.status='연결' AND l.expires<=?", addDays(today(), 30))) {
    const left = daysTo(l.expires)
    const step = [1, 15, 30].find((n) => left <= n)
    notifyMany([l.creator, l.agency], 'link_expiring', { 셀러: l.person, 소속사: l.role === 'admin' ? 'TikTok똑해' : l.owner, 만료일: l.expires, 남은일: left > 0 ? left + '일' : '오늘' }, `link-end-${l.id}-${l.expires}-${step}`)
  }
  for (const c of rows('SELECT id,ends FROM campaigns WHERE accepted=1 AND closed=0 AND ends BETWEEN ? AND ?', today(), addDays(today(), 7)))
    campaignNotice(c.id, ['creator', 'brand'], 'offer_ending', { 만료일: c.ends }, undefined, `offer-end-${c.id}-${c.ends}`)
  for (const b of rows(
    `SELECT b.campaign,b.due FROM briefs b JOIN campaigns c ON c.id=b.campaign WHERE b.due BETWEEN ? AND ? AND c.accepted=1 AND c.closed=0
     AND (coalesce(c.ends,'')='' OR c.ends>=?) AND c.sample<>'콘텐츠 제출'`,
    today(), addDays(today(), 2), today(),
  ))
    campaignNotice(b.campaign, ['creator'], 'brief_due', { 마감일: b.due }, undefined, `brief-${b.campaign}-${b.due}`)
  for (const s of rows("SELECT id,name,brand,auth_expires FROM shops WHERE auth_status='활성' AND auth_expires BETWEEN ? AND ?", today(), addDays(today(), 15))) {
    notify(s.brand, 'shop_expiring', { 샵: s.name, 만료일: s.auth_expires }, `shop-${s.id}-${s.auth_expires}`)
    todo('shops', '샵 위임 만료', `${s.name} 상점 위임이 ${s.auth_expires}에 만료됩니다.`, `shop-${s.id}-${s.auth_expires}`)
  }
}
