// 오픈 제휴(공개 수수료율로 연 상품에 크리에이터가 자유롭게 신청)와 광고 코드(영상 광고 승인 코드 요청·제출·만료 관리) 화면.
import { Copy } from 'lucide-react'
import { money } from './shared'
import { Badge, type Kit } from './partner'
import type { Row } from './catalog'
import { databaseDay } from './adminStats'

type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
const num = (n: number) => Number(n || 0).toLocaleString('ko-KR')
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const plus = (days: number) => new Date(Date.now() + 9 * 3600000 + days * 86400000).toISOString().slice(0, 10)
const formats = ['영상', 'LIVE', '영상+LIVE']
const sampleRules = ['무료 샘플', '첫 판매 시 환급', '샘플 없음']

/** 오픈 제휴 */
export function OpenDeals({ u, data, action, List }: Kit) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const offers: Row[] = data.openOffers || [],
    apps: Row[] = data.openApps || []
  const manager = admin || brand
  const stocked = new Set((data.skus as Row[]).filter((s) => s.stock > 0).map((s) => s.product))
  const products: Row[] = (data.products || []).filter((p: Row) => p.status === '승인' && stocked.has(p.id) && (admin || p.brand === u.id))
  const available = new Set(offers.filter((o) => o.open).map((o) => o.product))
  const statusOf = (o: Row) => {
    if (!manager) return o.takenOver?.includes(u.id) ? '종료' : o.taken?.includes(u.id) ? '제휴 중' : creator && apps.some((a) => a.product === o.product && a.creator === u.id && a.status === '대기') ? '대기' : '모집 중'
    if (o.status === '마감') return '마감'
    if (o.starts > today()) return '모집 예정'
    if (o.ends && o.ends < today()) return '기간 종료'
    return o.open ? '모집 중' : '모집 중단'
  }
  const offerFields = (o: Row = {}): Field[] => [
    ...(o.product ? [] : [['product', '상품', products.map((p): [number, string] => [p.id, '#' + p.id + ' ' + p.name])] as Field]),
    ['rate', '공개 수수료율 % (1~80)', 'number', o.rate ?? ''],
    ['starts', '모집 시작일 (선택, 비우면 오늘)', 'date', o.starts ?? ''],
    ['ends', '제휴 종료일 (선택, 비우면 마감할 때까지)', 'date', o.ends ?? ''],
    ['approval', '승인 방식 (자동 승인: 팔로워 기준을 넘으면 바로 제휴 시작)', ['자동 승인', '검토 후 승인'], o.approval || '자동 승인'],
    ['min_followers', '최소 팔로워 수 (선택, 0이면 제한 없음)', 'number', o.min_followers ?? ''],
    ['format', '콘텐츠 형식', formats, o.format || '영상+LIVE'],
    ['sample_rule', '샘플 조건', sampleRules, o.sample_rule || '무료 샘플'],
    ['note', '크리에이터 안내 (선택, 소구점·주의 사항)', 'textarea', o.note ?? ''],
  ]
  const waiting = apps.filter((a) => a.status === '대기')
  return (
    <>
      <p className="hint">
        {manager
          ? '상품을 공개 수수료율로 열어 두면 크리에이터와 소속 에이전시가 자유롭게 신청합니다. 자동 승인이면 기준을 넘는 신청은 바로 제휴가 시작되고, 검토 후 승인이면 여기서 승인합니다. 승인된 제휴는 지정 제휴 메뉴에서 샘플·브리프·Shop 확인을 이어서 진행해요.'
          : agency
            ? '브랜드가 공개한 오픈 제휴입니다. 소속 크리에이터를 골라 대신 신청할 수 있어요. 승인되면 제휴 제안·브리프 메뉴에 나타납니다.'
            : '브랜드가 공개한 수수료율로 누구나 신청할 수 있는 제휴입니다. 승인되면 제휴 제안·브리프 메뉴에서 샘플과 브리프를 확인하세요.'}
      </p>
      {manager && (
        <>
          {products.length ? <div className="rowActions">{action('오픈 제휴 열기', 'openOffer', {}, offerFields())}</div> : <p className="hint">승인되고 재고가 있는 상품이 있어야 오픈 제휴를 열 수 있어요.</p>}
          <h3>신청 내역{waiting.length > 0 ? ` · 기다리는 신청 ${waiting.length}건` : ''}</h3>
        </>
      )}
      {manager && (
        <List
          data={apps}
          render={(a) => (
            <>
              <strong>{a.person}</strong>
              <span>{a.name}</span>
              <Badge s={a.status} />
              <span>
                {a.handle ? '@' + a.handle + ' · ' : ''}
                {a.followers != null ? '팔로워 ' + num(a.followers) + (a.followers_checked === 0 ? ' (직접 입력)' : '') : '팔로워 미입력'} · {a.created && databaseDay(a.created)}
              </span>
            </>
          )}
          details={(a) => (
            <>
              <p>
                신청 메모: {a.note || '없음'} {a.requester && a.requester !== a.person ? `· ${a.requester} 대신 신청` : ''}
                {a.reply ? ' · ' + a.reply : ''}
              </p>
              {a.status === '대기' && (
                <div className="rowActions">
                  {available.has(a.product)
                    ? action('승인', 'openDecide', { id: a.id, approve: true }, [['reply', '셀러에게 남길 말 (선택)']])
                    : <span>승인하려면 모집 기간과 상품 상태, 재고를 확인해 주세요.</span>}
                  {action('거절', 'openDecide', { id: a.id, approve: false }, [['reply', '거절 사유 (선택)']])}
                </div>
              )}
            </>
          )}
        />
      )}
      <h3>{manager ? '열어 둔 오픈 제휴' : '신청할 수 있는 오픈 제휴'}</h3>
      <List
        data={offers.map((o) => ({ ...o, id: o.product, status: statusOf(o) }))}
        render={(o) => (
          <>
            <strong>{o.name}</strong>
            <span>{o.brandName}</span>
            <Badge s={o.status} />
            <span>
              수수료 {o.rate}% · {o.approval}
              {o.price ? ' · ' + money(o.price) + '부터' : ''}
              {manager ? ` · 참여 ${o.joined}명${o.waiting ? ` · 대기 ${o.waiting}` : ''}` : ''}
            </span>
          </>
        )}
        details={(o) => {
          const team: Row[] = (data.openTeam || []).filter((c: Row) => !o.taken?.includes(c.id) &&
            !waiting.some((a) => a.product === o.product && a.creator === c.id))
          const mine = apps.find((a) => a.product === o.product && a.status === '대기' && (creator ? a.creator === u.id : true))
          return (
            <>
              <p>
                {o.format} · {o.sample_rule} · 기간 {o.starts || '즉시'} ~ {o.ends || '마감 시까지'}
                {o.min_followers ? ` · 팔로워 ${num(o.min_followers)}명 이상` : ''}
                {o.pricing && o.pricing !== '커미션형' ? ` · ${o.pricing} (방송 1회 ${money(o.fixed_fee)})` : ''}
              </p>
              {o.note && <p>안내: {o.note}</p>}
              <div className="rowActions">
                {manager && action('조건 수정', 'openOffer', { product: o.product }, offerFields(o))}
                {manager && o.status !== '마감' && action('모집 마감', 'openClose', { product: o.product })}
                {manager && action('오픈 제휴 삭제', 'openRemove', { product: o.product })}
                {creator && !o.taken?.includes(u.id) && !mine && action('신청하기', 'openApply', { product: o.product }, [['note', '브랜드에게 남길 말 (선택, 콘텐츠 계획 등)', 'textarea']])}
                {creator && o.takenOver?.includes(u.id) && <span className="hint">이 상품의 제휴가 종료되었어요. 다시 진행하려면 상담팀에 문의해 주세요.</span>}
                {creator && mine && <span>결과를 기다리는 중</span>}
                {agency &&
                  (team.length
                    ? action('소속 크리에이터로 신청', 'openApply', { product: o.product }, [
                        ['creator', '크리에이터', team.map((c): [number, string] => [c.id, c.name + (c.followers != null ? ` · 팔로워 ${num(c.followers)}` : '')])],
                        ['note', '브랜드에게 남길 말 (선택)'],
                      ])
                    : <span>신청할 수 있는 소속 크리에이터가 없어요.</span>)}
              </div>
            </>
          )
        }}
      />
      {!manager && (
        <>
          <h3>{agency ? '소속 크리에이터 신청 내역' : '내 신청 내역'}</h3>
          <List
            data={apps}
            render={(a) => (
              <>
                <strong>{a.name}</strong>
                <span>{a.person}</span>
                <Badge s={a.status} />
                <span>{a.created && databaseDay(a.created)}</span>
              </>
            )}
            details={(a) => (
              <>
                <p>
                  {a.note || '메모 없음'}
                  {a.reply ? ' · 답변: ' + a.reply : ''}
                </p>
                <div className="rowActions">
                  {a.status === '대기' && action('신청 취소', 'openCancel', { id: a.id })}
                  {a.status === '승인' && <a href="#offers">지정 제휴에서 이어서 진행</a>}
                </div>
              </>
            )}
          />
        </>
      )}
    </>
  )
}

/** 광고 코드(영상 광고 승인 코드) */
export function AdCodes({ u, data, action, List, notify }: Kit) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand'
  const manager = admin || brand
  const codes: Row[] = data.adCodes || [],
    campaigns: Row[] = data.adCampaigns || []
  const campaignOptions = campaigns.map((c): [number, string] => [c.id, '#' + c.id + ' ' + c.name + ' · ' + c.person])
  const submitFields = (a: Row = {}): Field[] => [
    ...(a.id ? [] : [['campaign', '제휴', campaignOptions] as Field]),
    ['code', '광고 승인 코드 (TikTok에서 복사한 코드 그대로)'],
    ['post', '광고에 쓸 TikTok 영상 주소', 'url', a.post || ''],
    ['expires', '코드 만료일', 'date', a.days ? plus(a.days) : plus(30)],
  ]
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      notify('광고 코드를 복사했습니다.')
    } catch {
      notify('복사하지 못했습니다. 코드를 길게 눌러 직접 복사해 주세요.')
    }
  }
  const soon = codes.filter((a) => ['제출', '사용 중'].includes(a.status) && a.left != null && a.left <= 7)
  return (
    <>
      <p className="hint">
        {manager
          ? '수락된 제휴 영상의 광고 승인 코드(Spark Ads 코드)를 요청하고, 크리에이터가 보낸 코드를 TikTok 광고 관리자에서 사용합니다. 코드 만료 3일 전에는 알림이 갑니다.'
          : '브랜드가 요청하면 TikTok 앱에서 영상 → ··· → 광고 설정 → 광고 승인 켜기 → 기간을 고르고 코드를 만든 뒤, 복사한 코드와 만료일을 여기에 붙여 넣어 주세요. 요청 없이 먼저 보낼 수도 있어요.'}
      </p>
      <div className="rowActions">
        {manager && (campaignOptions.length
          ? action('광고 코드 요청', 'adRequest', { days: 30 }, [
              ['campaign', '제휴', campaignOptions],
              ['days', '광고 기간', [[7, '7일'], [30, '30일'], [60, '60일'], [365, '365일']], 30],
              ['post', '광고에 쓸 영상 주소 (선택)', 'url'],
              ['note', '요청 메모 (선택)'],
            ])
          : <span>광고 코드를 요청할 수 있는 진행 중 제휴가 없어요.</span>)}
        {!manager && campaignOptions.length > 0 && action('광고 코드 먼저 보내기', 'adSubmit', {}, submitFields())}
      </div>
      {soon.length > 0 && <p className="hint">만료가 7일 안으로 다가온 코드 {soon.length}건이 있어요.</p>}
      <List
        data={codes}
        render={(a) => (
          <>
            <strong>{a.productName}</strong>
            <span>{a.creatorName}</span>
            <Badge s={a.status} />
            <span>
              {a.expires ? `만료 ${a.expires}${a.left != null && a.left >= 0 && a.status !== '만료' ? ` (D-${a.left})` : ''}` : a.days ? `요청 기간 ${a.days}일` : ''}
              {admin || !brand ? ' · ' + a.brandName : ''}
            </span>
          </>
        )}
        details={(a) => (
          <>
            <p>
              {a.requester ? `요청 ${a.requester} · ` : ''}
              {a.created && databaseDay(a.created)}
              {a.note ? ' · ' + a.note : ''}
              {a.reply ? ' · 답변: ' + a.reply : ''}
            </p>
            {a.post && (
              <p>
                <a href={a.post} target="_blank" rel="noreferrer">
                  광고 영상 열기
                </a>
              </p>
            )}
            {a.code && (
              <p className="adCode">
                <code>{a.code}</code>
                <button aria-label="광고 코드 복사" onClick={() => copy(a.code)}>
                  <Copy size={15} /> 복사
                </button>
              </p>
            )}
            <div className="rowActions">
              {!a.eligible && ['요청', '반려', '제출'].includes(a.status) && <span>진행 중인 제휴에서만 코드를 제출하거나 사용할 수 있습니다.</span>}
              {!manager && !!a.eligible && ['요청', '반려'].includes(a.status) && action(a.status === '반려' ? '코드 다시 보내기' : '코드 보내기', 'adSubmit', { id: a.id }, submitFields(a))}
              {manager && !!a.eligible && a.status === '제출' && action('사용 시작', 'adDecide', { id: a.id, status: '사용 중' })}
              {manager && a.status === '제출' && action('반려', 'adDecide', { id: a.id, status: '반려' }, [['reply', '반려 사유 (예: 코드 만료, 다른 영상)']])}
              {manager && ['제출', '사용 중'].includes(a.status) && action('광고 종료', 'adDecide', { id: a.id, status: '종료' })}
              {manager && ['요청', '반려'].includes(a.status) && action('요청 취소', 'adDecide', { id: a.id, status: '취소' })}
              {manager && a.status === '만료' && campaigns.some((c) => c.id === a.campaign) &&
                action('새 코드 요청', 'adRequest', { campaign: a.campaign, days: 30 }, [
                  ['days', '광고 기간', [[7, '7일'], [30, '30일'], [60, '60일'], [365, '365일']], 30],
                  ['note', '요청 메모 (선택)'],
                ])}
            </div>
          </>
        )}
      />
      {!manager && <p className="hint">오늘 {today()} 기준. 만료된 코드는 브랜드가 광고에 더 쓸 수 없어요.</p>}
    </>
  )
}
