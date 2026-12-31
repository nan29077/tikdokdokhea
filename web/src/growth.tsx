// 운영 성장 화면: 소속 성과 보드, 순위·챌린지(대시보드·메인 공개), 고정비 청구·결제, 샘플 자동 승인 규칙,
// 메시지 템플릿(복사·카카오톡 공유), 상품별 추천 크리에이터, 콘텐츠 브리프, 정산 이상 알림.
import { useEffect, useState, type ReactNode } from 'react'
import { Copy, CreditCard, MessageSquareText, Sparkles, Trophy } from 'lucide-react'
import { api, avatar, Modal, money } from './shared'
import { confirmBox } from './ui'
import { chargeSummary, koreanTime } from './adminStats'
import { Badge, type Kit } from './partner'
import type { PublicData, Row } from './catalog'

type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
export const pricingOptions = ['커미션형', '고정비+커미션형', '고정비형']
export const categoryOptions = ['뷰티', '패션', '푸드', '리빙·인테리어', '육아·키즈', '테크·가전', '건강·운동', '여행', '반려동물', '게임·엔터']
const num = (n: number) => Number(n || 0).toLocaleString('ko-KR')
const monthLabel = (m: string) => (m ? Number(m.slice(5)) + '월' : '')
const thisMonth = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7)
export const pricingText = (x: Row) => (x.pricing && x.pricing !== '커미션형' ? `${x.pricing} · 고정비 ${money(x.fixed_fee)}` : '커미션형')
/** 상품 제공 시 정산 방식 입력 칸 */
export const pricingFields = (x: Row = {}): Field[] => [
  ['pricing', '정산 방식 (커미션형: 판매분만 / 고정비+커미션형 / 고정비형: 방송 비용만)', pricingOptions, x.pricing || '커미션형'],
  ['fixed_fee', '방송 1회 고정비 (원, 고정비 방식일 때)', 'number', x.fixed_fee ?? ''],
]

/** A1 소속 크리에이터 성과 보드 */
export function Board({ u, data, List }: Kit) {
  const board = data.board
  const months: string[] = [...new Set<string>([thisMonth(), ...(board?.months || []).map((m: Row) => m.month as string)])].sort().reverse()
  const [month, pick] = useState(months[0])
  const [sort, order] = useState<'sales' | 'expires'>('sales')
  if (!board) return null
  const stat = (c: number) => board.months.find((m: Row) => m.creator === c && m.month === month) || {}
  const lives = (c: number) => board.lives.find((m: Row) => m.creator === c && m.month === month)?.n || 0
  const list: Row[] = board.creators
    .map((c: Row) => ({ ...c, ...stat(c.id), id: c.id, lives: lives(c.id), status: c.linkStatus || '계약 없음' }))
    .sort((a: Row, b: Row) => (sort === 'sales' ? (b.sales || 0) - (a.sales || 0) : String(a.expires || '9999').localeCompare(String(b.expires || '9999'))))
  const total = (k: string) => list.reduce((s, x) => s + (x[k] || 0), 0)
  return (
    <>
      <p className="hint">
        {data.focus ? '선택 계정의' : u.role === 'admin' ? '모든 크리에이터의' : '소속 크리에이터(소속 등록 또는 소속 계약 연결)의'} 월별 판매·방송·커미션·관리 수수료와 계약 상태를 한눈에 봅니다. 줄을 누르면
        제휴·방송·샘플 메뉴로 이동할 수 있어요.
      </p>
      <div className="boardTools">
        <div className="roomOptions">
          {months.slice(0, 6).map((m) => (
            <button key={m} aria-pressed={m === month} onClick={() => pick(m)}>
              {m}
            </button>
          ))}
        </div>
        <div className="roomOptions">
          <button aria-pressed={sort === 'sales'} onClick={() => order('sales')}>
            매출순
          </button>
          <button aria-pressed={sort === 'expires'} onClick={() => order('expires')}>
            만료 임박순
          </button>
        </div>
      </div>
      <div className="feeTotals">
        <span>매출 {money(total('sales'))}</span>
        <span>커미션 {money(total('commission'))}</span>
        <span>관리 수수료 {money(total('fee'))}</span>
        <span>방송 {total('lives')}회</span>
      </div>
      <List
        data={list}
        render={(c) => (
          <>
            <strong>{c.name}</strong>
            <span>
              매출 {money(c.sales || 0)} · 주문 {c.orders || 0}건
            </span>
            <Badge s={c.status} />
            <span>
              방송 {c.lives}회 · 관리 수수료 {money(c.fee || 0)}
              {c.expires ? ' · 만료 ' + c.expires : ''}
            </span>
          </>
        )}
        details={(c) => (
          <>
            <p>
              {c.handle ? '@' + c.handle : '틱톡 아이디 없음'} · 팔로워 {c.followers != null ? num(c.followers) : '미입력'} · 커미션 {money(c.commission || 0)} · 진행 중 샘플{' '}
              {c.samples}건 · 위반 {c.violations}건{u.role === 'admin' && c.agencyName ? ' · 소속 ' + c.agencyName : ''}
            </p>
            <div className="rowActions">
              <a className="btn" href={u.role==='admin'?'#offers?account='+c.id:'#offers'}>
                제휴 보기
              </a>
              <a className="btn" href={u.role==='admin'?'#live?account='+c.id:'#live'}>
                방송 일정
              </a>
              <a className="btn" href={u.role==='admin'?'#training?account='+c.id:'#training'}>
                샘플·교육
              </a>
              <a className="btn" href={u.role==='admin'?'#links?account='+c.id:'#links'}>
                소속 계약
              </a>
            </div>
          </>
        )}
      />
    </>
  )
}

/** B4 순위·챌린지(대시보드) */
export function Ranking({ u, data, action, List, userOptions }: Kit) {
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const brand = u.role === 'brand'
  const r = brand ? { sales: (data.brandRanking as Row[]).map((p,i)=>({...p,rank:i+1})) } : data.ranking
  const [tab, choose] = useState<'sales' | 'live' | 'rookie'>('sales')
  const target = data.focus ? { [data.focus.role]: data.focus.id } : {}
  const challengeFields = (h: Row = {}): Field[] => [
    ['title', '챌린지 이름'],
    ['starts', '시작일', 'date'],
    ['ends', '종료일', 'date'],
    ['metric', '목표 기준', ['판매 건수', '판매액', '라이브 횟수'], h.metric || '판매 건수'],
    ['target', '목표 값', 'number'],
    ['reward', '보상 (선택, 예: 추가 샘플, 상금)'],
    ...(admin ? ([
      ['agency', '대상 에이전시 (선택)', [['', '지정 안 함'], ...userOptions('agency')], h.agency ?? ''],
      ['brand', '대상 브랜드 (선택, 에이전시와 중복 불가)', [['', '지정 안 함'], ...userOptions('brand')], h.brand ?? ''],
    ] as Field[]) : []),
  ]
  if (!r) return null
  const list: Row[] = r[tab]
  return (
    <>
      {!data.focus && <>{brand ? <p className="hint">이번 달 자사 지정 제휴를 수락한 셀러의 자사 상품 판매 순위입니다. 챌린지도 해당 제휴 실적만 집계합니다.</p> : <>
      <p className="hint">
        {monthLabel(r.month)} 순위입니다. 메인 사이트에는 쇼룸에 공개된 크리에이터의 순위와 이름만 보이고 금액은 보이지 않습니다.
        {creator ? ' 내 순위는 굵게 표시됩니다.' : agency ? ' 소속 크리에이터는 굵게 표시되고 금액도 볼 수 있어요.' : ''}
      </p>
      <div className="roomOptions">
        {(
          [
            ['sales', '판매 순위'],
            ['live', '라이브 순위'],
            ['rookie', '신인 순위'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => choose(k)}>
            {label}
          </button>
        ))}
      </div>
      </>}
      <ol className="rankList">
        {list.map((x) => (
          <li key={x.id} className={x.mine ? 'mine' : ''}>
            <b>{x.rank}</b>
            <span>{x.name}</span>
            <small>
              {x.sales != null && money(x.sales) + ' · ' + x.orders + '개'}
              {x.liveSales != null && money(x.liveSales) + ' · 방송 ' + x.lives + '회'}
            </small>
          </li>
        ))}
        {!list.length && <p className="noData">이번 달 기록이 아직 없습니다.</p>}
      </ol></>}
      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>챌린지</h3>
            <p>기간과 목표를 정해 크리에이터의 판매·방송을 응원합니다. {agency ? '에이전시는 소속 크리에이터 대상 챌린지를 열 수 있어요.' : ''}</p>
          </div>
          {!creator && action('챌린지 만들기', 'challenge', { metric: '판매 건수', ...target }, challengeFields(target))}
        </div>
        <List
          data={(data.challenges as Row[]).map((h) => {
            const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0,10)
            return {...h, status:h.ends<today?'종료':h.starts>today?'예정':'진행'}
          })}
          render={(h) => (
            <>
              <strong>{h.title}</strong>
              <span>{h.brandName || h.agencyName || '전체'}</span>
              <Badge s={h.status} />
              <span>
                {h.starts} ~ {h.ends} · {h.metric} {h.metric === '판매액' ? money(h.target) : num(h.target)} 목표
              </span>
            </>
          )}
          details={(h) => (
            <>
              {h.reward && <p>보상 · {h.reward}</p>}
              {(h.progress as Row[]).map((p) => (
                <div key={p.creator} className="progressRow">
                  <span>{p.name}</span>
                  <progress max={h.target} value={Math.min(p.value, h.target)} />
                  <small>
                    {h.metric === '판매액' ? money(p.value) : num(p.value)} / {h.metric === '판매액' ? money(h.target) : num(h.target)}
                  </small>
                </div>
              ))}
              {!h.progress.length && <p className="noData">아직 기록이 없습니다.</p>}
              {(admin || (agency && h.agency === u.id) || (brand && h.brand === u.id)) && (
                <div className="rowActions">
                  {action('챌린지 수정', 'challenge', h, challengeFields(h))}
                  {action('챌린지 삭제', 'removeChallenge', { id: h.id })}
                </div>
              )}
            </>
          )}
        />
      </section>
    </>
  )
}

/** 7번: 고정비 청구·결제(계좌 이체·카드)와 취소·환불 */
export function Billing({ u, data, action, List, notify, refresh }: Kit) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand'
  const info = data.billing
  const charges: Row[] = data.charges
  useEffect(() => {
    const msg = new URLSearchParams(location.search).get('pay')
    if (msg) {
      notify(msg)
      history.replaceState(null, '', location.pathname + location.hash)
    }
  }, [])
  const card = async (g: Row) => {
    try {
      const p = await api('pay/card', { id: g.id })
      // 결제사별 결제창. 지금은 토스페이먼츠만 연결되어 있고 CJ PG는 규격 적용 후 여기에 추가합니다.
      if (p.pg !== 'toss') throw new Error('선택된 결제사의 결제창이 아직 연결되지 않았습니다.')
      await loadToss()
      const toss = (window as any).TossPayments(p.clientKey)
      await toss.payment({ customerKey: p.customerKey }).requestPayment({
        method: 'CARD',
        amount: { currency: 'KRW', value: p.amount },
        orderId: p.orderId,
        orderName: p.orderName,
        successUrl: p.successUrl,
        failUrl: p.failUrl,
      })
    } catch (e) {
      notify(String((e as Error).message || e))
    }
  }
  const cardCancel = async (g: Row, reason: string) => {
    // 카드사에 바로 환불을 요청하는 되돌릴 수 없는 작업이라 금액을 보여 주고 확인받습니다.
    if (!(await confirmBox(`${g.productName} 고정비를 '${reason}' 사유로 카드 취소할까요?\n결제 ${money(g.total)} 중 ${money(g.refundPreview?.[reason])}이 환불되며 되돌릴 수 없습니다.`, '카드 취소', true))) return
    try {
      const r = await api('pay/cancel', { id: g.id, reason })
      notify(`카드 환불 ${money(r.refund)}을 요청했습니다.`)
      await refresh()
    } catch (e) {
      notify(String((e as Error).message || e))
    }
  }
  const cardCheck = async (g: Row) => {
    try {
      const r = await api('pay/check', { id: g.id })
      notify(r.message)
      await refresh()
    } catch (e) {
      notify(String((e as Error).message || e))
    }
  }
  const reasons = admin ? ['브랜드 취소', '크리에이터 노쇼', '크리에이터 사정 취소', '운영 사정 취소'] : ['브랜드 취소']
  const total = (k: string) => charges.reduce((s, g) => s + (g[k] || 0), 0)
  const summary = chargeSummary(charges)
  return (
    <>
      <p className="hint">
        {brand
          ? '고정비가 있는 제휴(고정비+커미션형, 고정비형)는 방송이 편성되면 청구서가 생깁니다. 고정비는 부가세 별도이며 고정비에 부가세 10%를 더해 결제합니다. 계좌 이체 후 입금자명을 남기거나 카드로 결제하세요.'
          : admin
            ? '방송 편성 시 자동으로 생긴 고정비 청구입니다. 계좌 이체는 입금 확인, 카드는 결제 즉시 완료됩니다. 중개 수수료와 소속사 관리 수수료를 뺀 금액은 방송이 끝난 달의 세금·정산 명세서에서 크리에이터에게 지급합니다(두 번 지급하지 않도록 지급 기록은 명세서에만 남깁니다). 비율은 수수료 관리에서 정하고, 청구가 생길 때의 비율로 고정됩니다.'
            : '고정비 방송의 결제 상태와 받을 금액입니다. TikTok똑해 중개 수수료와 소속사 관리 수수료를 뺀 금액이 크리에이터에게 지급됩니다.'}{' '}
        {!admin && <>현재 중개 수수료 {info?.platformShare}%.</>} {info?.pg ? `카드 결제: ${info.pg}.` : ''}
      </p>
      <details className="partnerEdit">
        <summary>취소·노쇼 환불 규칙</summary>
        <ul>
          {(info?.rules || []).map((r: string) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </details>
      <div className="feeTotals">
        <span>결제 대기·확인 중 {money(summary.pending)}</span>
        <span>누적 결제 {money(summary.paid)}</span>
        <span>환불 완료 {money(summary.refunded)}</span>
        {summary.refundPending > 0 && <span>환불 대기 {money(summary.refundPending)}</span>}
        <span>실결제액 (부가세 포함) {money(summary.net)}</span>
        {!brand && <span>TikTok똑해 {money(charges.reduce((s, g) => s + (['결제 완료', '부분 환불'].includes(g.status) ? g.platform : 0), 0))}</span>}
        {!brand && <span>소속사 몫 {money(total('agencyShare'))}</span>}
        {!brand && <span>크리에이터 몫 {money(total('creatorShare'))}</span>}
      </div>
      {admin &&
        action('고정비 직접 청구', 'chargeCreate', {}, [
          ['campaign', '제휴', (data.campaigns as Row[]).filter((c) => c.pricing && c.pricing !== '커미션형').map((c): [number, string] => [c.id, '#' + c.id + ' ' + c.name + ' · ' + c.person])],
          ['amount', '금액 (원, 부가세 별도)', 'number'],
          ['memo', '내용 (선택, 예: 숏폼 제작)'],
        ])}
      <List
        data={charges}
        render={(g) => (
          <>
            <strong>{g.productName}</strong>
            <span>{brand ? g.creatorName : g.brandName + ' · ' + g.creatorName}</span>
            <Badge s={g.status} />
            <span>
              {money(g.total)}{g.vat ? ' (부가세 포함)' : ''}
              {g.liveAt ? ' · 방송 ' + String(g.liveAt).slice(0, 16).replace('T', ' ') : ''}
            </span>
          </>
        )}
        details={(g) => (
          <>
            <p>
              {g.pricing} · {g.liveTitle || g.memo || '고정비'} · 고정비 {money(g.amount)} + 부가세 {money(g.vat)} · 결제 {g.method || '전'} {g.paid_at && '· ' + koreanTime(g.paid_at)}
              {g.depositor && ' · 입금자 ' + g.depositor}
              {g.refund > 0 && ` · 환불 ${money(g.refund)} (${g.refund_reason})`}
              {!brand && ` · 중개 수수료 ${g.platformRate}%`}
              {!brand && g.mgmt_rate != null && ` · ${g.agencyName || '소속사'} 관리 수수료 ${g.mgmt_rate}% (${money(g.agencyShare)})`}
              {!brand && ` · 크리에이터 몫 ${money(g.creatorShare)}${g.payout ? ` · ${g.payout.month} 정산 명세서 ${g.payout.status}` : g.creator_paid ? ' · 지급 완료 기록' : ''}`}
            </p>
            <div className="rowActions">
              {brand && g.status === '결제 대기' && (
                <>
                  {action('계좌 이체로 결제', 'chargeTransfer', { id: g.id }, [['depositor', '입금자명']])}
                  {info?.card ? (
                    <button onClick={() => card(g)}>
                      <CreditCard size={15} /> 카드 결제
                    </button>
                  ) : info?.demoCard ? (
                    action('카드 결제 (시연)', 'demoCardPay', { id: g.id })
                  ) : (
                    <button disabled>카드 결제 준비 중</button>
                  )}
                </>
              )}
              {admin && ['결제 대기', '입금 확인 중'].includes(g.status) && action('입금 확인', 'chargeConfirm', { id: g.id })}
              {admin && g.status === '입금 확인 중' && action('입금 미확인 (결제 대기로)', 'chargeTransferReject', { id: g.id })}
              {brand && g.status === '입금 확인 중' && <span className="hint">입금 확인 중에는 취소할 수 없어요. 확인이 끝나면 환불 규칙에 따라 취소할 수 있습니다.</span>}
              {g.status === '카드 처리 중' && <span className="hint">카드사에서 처리 중입니다. 잠시 뒤 새로고침해 주세요.</span>}
              {admin && g.status === '카드 처리 중' && <button onClick={() => cardCheck(g)}>카드사 상태 확인</button>}
              {g.cancelled_at && !['취소', '환불 완료', '부분 환불', '환불 대기'].includes(g.status) && <span className="hint">취소됨 · 환불 없음{g.refund_reason ? ' · ' + g.refund_reason : ''}</span>}
              {admin && g.liveDropped === 1 && !g.cancelled_at && (g.status === '입금 확인 중' || (g.status === '결제 완료' && g.payment_key)) && <span className="hint">제휴가 끝났거나 크리에이터가 탈퇴해 열 수 없는 방송입니다. {g.status === '입금 확인 중' ? '입금 확인 후 자동으로 환불 대기로 바뀝니다.' : '운영 사정(크리에이터 탈퇴는 크리에이터 사정, 브랜드 탈퇴는 브랜드 취소) 사유로 카드 취소해 주세요.'}</span>}
              {admin && g.liveStatus === '노쇼' && g.status === '결제 완료' && g.payment_key && !g.cancelled_at && <span className="hint">노쇼 처리된 방송입니다. 노쇼 사유로 카드 취소해 주세요.</span>}
              {brand && g.cancelBlock && <span className="hint">{g.cancelBlock}</span>}
              {(admin || brand) &&
                !g.cancelBlock &&
                !g.cancelled_at &&
                !['취소', '환불 완료', '부분 환불', '환불 대기', '입금 확인 중', '카드 처리 중'].includes(g.status) &&
                (g.method === '카드' && g.status === '결제 완료'
                  ? reasons.filter((r) => g.refundPreview?.[r] > 0).map((r) => (
                      <button key={r} onClick={() => cardCancel(g, r)}>
                        카드 취소 · {r} ({money(g.refundPreview[r])} 환불)
                      </button>
                    ))
                  : action('취소·환불 신청', 'chargeCancel', { id: g.id }, [['reason', '사유', reasons.map((r): [string, string] => [r, g.refundPreview ? `${r} · 환불 ${money(g.refundPreview[r])}` : r]), '브랜드 취소']]))}
              {g.method === '카드' && g.refundPreview && !Object.values(g.refundPreview).some((n) => Number(n) > 0) && <span className="hint">환불 규칙상 지금 취소하면 환불되는 금액이 없어 카드 취소를 할 수 없습니다.</span>}
              {admin && g.status === '환불 대기' && action('환불 완료 기록', 'chargeRefunded', { id: g.id })}
              {admin && ['결제 완료', '부분 환불'].includes(g.status) && !g.creator_paid && <a className="btn" href="#tax">정산 명세서에서 지급</a>}
              {admin && !!g.creator_paid && !g.payout && <span className="hint">예전에 이 화면에서 지급 완료로 기록한 청구라 정산 명세서의 지급액에서 빠집니다. 실제로 지급하지 않았다면 기록을 취소해 주세요.</span>}
              {admin && !!g.creator_paid && g.payout && g.payout.status !== '지급 완료' && <span className="hint">예전 지급 기록이 있는데 {g.payout.month} 정산 명세서에도 지급 예정으로 들어 있습니다. 이미 보낸 금액인지 확인한 뒤 명세서를 처리해 주세요.</span>}
              {admin && !!g.creator_paid && action('예전 지급 기록 취소', 'creatorPaid', { id: g.id })}
            </div>
          </>
        )}
      />
    </>
  )
}
function loadToss() {
  if ((window as any).TossPayments) return Promise.resolve()
  return new Promise<void>((done, fail) => {
    const s = document.createElement('script')
    s.src = 'https://js.tosspayments.com/v2/standard'
    s.onload = () => done()
    s.onerror = () => fail(new Error('카드 결제 창을 불러오지 못했습니다.'))
    document.head.append(s)
  })
}

/** B2 샘플 자동 승인 규칙(최고 관리자, 샘플·교육 메뉴 위) */
export function SampleRules({ data, action, List }: Kit) {
  const rules: Row[] = data.sampleRules
  const ruleFields = (r: Row = {}): Field[] => [
    ...(r.product === 0 ? [] : ([['product', '상품', (data.products as Row[]).map((p): [number, string] => [p.id, '#' + p.id + ' ' + p.name]), r.product]] as Field[])),
    ['enabled', '자동 승인 켜기', 'checkbox', r.enabled ?? true],
    ['min_followers', '최소 팔로워 수', 'number', r.min_followers ?? 1000],
    ['no_violation_days', '최근 위반 없음 기간 (일, 0이면 확인 안 함)', 'number', r.no_violation_days ?? 90],
    ['need_content', '이전 콘텐츠 제출 이력 필요', 'checkbox', !!r.need_content],
  ]
  return (
    <section className="partnerSection">
      <div className="sectionHead">
        <div>
          <h3>
            <Sparkles size={18} /> 샘플 자동 승인 규칙
          </h3>
          <p>크리에이터가 샘플을 신청하면 규칙을 모두 만족할 때 바로 승인하고, 아니면 이유와 함께 검토 필요로 남깁니다. 상품별 규칙이 기본 규칙보다 우선합니다.</p>
        </div>
        {action('상품별 규칙 추가', 'sampleRule', { enabled: true }, ruleFields())}
      </div>
      <List
        data={rules.map((r) => ({ ...r, id: r.product, status: r.enabled ? '켜짐' : '꺼짐' }))}
        render={(r) => (
          <>
            <strong>{r.product === 0 ? '기본 규칙 (전체 상품)' : r.name}</strong>
            <span>팔로워 {num(r.min_followers)}명 이상</span>
            <Badge s={r.enabled ? '진행' : '종료'} />
            <span>
              {r.no_violation_days ? `최근 ${r.no_violation_days}일 위반 없음` : '위반 확인 안 함'}
              {r.need_content ? ' · 콘텐츠 이력 필요' : ''}
            </span>
          </>
        )}
        details={(r) => (
          <div className="rowActions">
            {action('규칙 수정', 'sampleRule', { product: r.product }, ruleFields(r))}
            {r.product !== 0 && action('규칙 삭제', 'removeSampleRule', { product: r.product })}
          </div>
        )}
      />
    </section>
  )
}

/** B5 메시지 템플릿 관리 */
export function Templates({ u, data, action, List, userOptions }: Kit) {
  const admin = u.role === 'admin'
  const fields = (t: Row = {}): Field[] => [
    ...(admin && !t.id ? [['owner','사용 범위', [['','전체 공통'], ...userOptions('agency')], data.focus?.id ?? '']] as Field[] : []),
    ['kind', '용도', ['영입', '계약 요청', '제휴 제안'], t.kind || '영입'],
    ['title', '템플릿 이름'],
    ['body', '내용 ({이름} {상품} {수수료율} {링크} {소속사} {기간} {형식} 자리에 자동으로 채워집니다)', 'textarea'],
  ]
  return (
    <>
      <p className="hint">
        영입 리드·소속 계약·지정 제휴 화면의 "메시지 복사·카카오톡 공유" 버튼에서 쓰는 문구입니다. 메일은 보내지 않고, 문구를 복사하거나 카카오톡으로
        공유합니다. {admin ? '전체 공통 문구와 에이전시 전용 문구를 관리합니다.' : '전용 문구는 우리 에이전시와 최고 관리자가 관리합니다.'}
      </p>
      {action('템플릿 만들기', 'template', { kind: '영입' }, fields())}
      <List
        data={(data.templates as Row[]).map((t) => ({ ...t, status: t.kind }))}
        render={(t) => (
          <>
            <strong>{t.title}</strong>
            <span>{t.owner == null ? '공통' : t.ownerName || '에이전시 전용'}</span>
            <Badge s={t.kind} />
            <span>{String(t.body).slice(0, 40)}…</span>
          </>
        )}
        details={(t) => (
          <>
            <p className="templateBody">{t.body}</p>
            {(t.owner === u.id || admin) && (
              <div className="rowActions">
                {action('템플릿 수정', 'template', t, fields(t))}
                {action('템플릿 삭제', 'removeTemplate', { id: t.id })}
              </div>
            )}
          </>
        )}
      />
    </>
  )
}
/** 템플릿을 골라 변수를 채우고 복사·카카오톡 공유 */
export function TemplateShare({ templates, kind, vars, label = '메시지 복사·카카오톡 공유' }: { templates: Row[]; kind: string; vars: Record<string, string>; label?: string }) {
  const [open, show] = useState(false)
  const list = (templates || []).filter((t) => t.kind === kind)
  const [pick, choose] = useState(0)
  const [status, say] = useState('')
  if (!list.length) return null
  const t = list[Math.min(pick, list.length - 1)]
  const text = String(t.body).replace(/\{([^}]+)\}/g, (m, k) => vars[k] ?? m)
  const copy = async (done: string) => {
    try {
      await navigator.clipboard.writeText(text)
      say(done)
    } catch {
      say('복사하지 못했습니다. 글을 길게 눌러 직접 복사해 주세요.')
    }
  }
  return (
    <>
      <button onClick={() => show(true)}>
        <MessageSquareText size={15} /> {label}
      </button>
      {open && (
        <Modal title={label} close={() => show(false)}>
          <div className="stack templateShare">
            <div className="roomOptions">
              {list.map((x, i) => (
                <button key={x.id} aria-pressed={i === pick} onClick={() => choose(i)}>
                  {x.ownerName ? x.ownerName + ' · ' : ''}{x.title}
                </button>
              ))}
            </div>
            <textarea readOnly value={text} rows={7} onFocus={(e) => e.currentTarget.select()} />
            <div className="shareButtons">
              <button type="button" onClick={() => copy('메시지를 복사했습니다.')}>
                <Copy size={15} /> 메시지 복사
              </button>
              <button
                type="button"
                className="kakao"
                onClick={async () => {
                  if (typeof navigator.share === 'function') {
                    try {
                      await navigator.share({ text })
                      return
                    } catch (e) {
                      if (e instanceof DOMException && e.name === 'AbortError') return
                    }
                  }
                  await copy('메시지를 복사했습니다. 카카오톡 대화방에 붙여 넣어 주세요.')
                }}
              >
                카카오톡 공유
              </button>
            </div>
            <p role="status">{status}</p>
          </div>
        </Modal>
      )}
    </>
  )
}

/** B1 상품별 추천 크리에이터(최고 관리자, 지정 제휴 화면) */
export function Recommend({ data, notify, refresh }: Kit) {
  const products: Row[] = (data.products as Row[]).filter((p) => p.status === '승인' && (data.skus as Row[]).some((s) => s.product === p.id))
  const [product, pick] = useState<number>()
  const [list, show] = useState<Row[]>()
  const load = async (id: number) => {
    pick(id)
    try {
      show((await api('action/recommend', { product: id })).list)
    } catch (e) {
      notify(String((e as Error).message || e))
    }
  }
  const offer = async (creator: number) => {
    try {
      await api('action/offer', { id: product, creator, format: '영상+LIVE', sample_rule: '무료 샘플' })
      notify('지정 제휴를 제안했습니다.')
      await refresh()
      if (product) await load(product)
    } catch (e) {
      notify(String((e as Error).message || e))
    }
  }
  if (!products.length) return null
  return (
    <details className="partnerEdit recommend">
      <summary>
        <Sparkles size={16} /> 상품별 추천 크리에이터
      </summary>
      <p className="hint">상품을 고르면 활동 분야, 같은 분야 판매 실적, 전체 판매, 팔로워, 콘텐츠 제출률, 최근 위반으로 점수를 매겨 추천합니다. 상품 분야는 상품 메뉴에서 정해 주세요.</p>
      <div className="roomOptions">
        {products.map((p) => (
          <button key={p.id} aria-pressed={p.id === product} onClick={() => load(p.id)}>
            {p.name}
            {p.category ? ' · ' + p.category : ''}
          </button>
        ))}
      </div>
      {list && (
        <ol className="rankList">
          {list.map((c, i) => (
            <li key={c.id}>
              <b>{i + 1}</b>
              <span>
                {c.name} {c.handle && <small>@{c.handle}</small>}
              </span>
              <small>
                {c.score}점 · {c.reasons.join(', ')}
              </small>
              <button onClick={() => offer(c.id)}>제안</button>
            </li>
          ))}
          {!list.length && <p className="noData">추천할 크리에이터가 없습니다. 모든 크리에이터가 이미 제휴 중이에요.</p>}
        </ol>
      )}
    </details>
  )
}

/** B6 콘텐츠 브리프와 검토(지정 제휴 상세) */
export function BriefBlock({ u, data, action, x }: Kit & { x: Row }) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand'
  const brief: Row | undefined = (data.briefs as Row[]).find((b) => b.campaign === x.id)
  const editable = admin || (brand && x.brand === u.id)
  const items = brief ? [brief.points, brief.must].join('\n').split(/\n|,/).map((s: string) => s.trim()).filter(Boolean) : []
  return (
    <div className="brief">
      <h4>콘텐츠 브리프</h4>
      {brief ? (
        <dl>
          {brief.points && (
            <>
              <dt>촬영 포인트</dt>
              <dd>{brief.points}</dd>
            </>
          )}
          {brief.must && (
            <>
              <dt>필수 문구</dt>
              <dd>{brief.must}</dd>
            </>
          )}
          {brief.banned && (
            <>
              <dt>금지 표현</dt>
              <dd>{brief.banned}</dd>
            </>
          )}
          {brief.hashtags && (
            <>
              <dt>해시태그</dt>
              <dd>{brief.hashtags}</dd>
            </>
          )}
          {brief.due && (
            <>
              <dt>제출 마감</dt>
              <dd>{brief.due}</dd>
            </>
          )}
        </dl>
      ) : (
        <p className="noData">{editable ? '아직 브리프가 없습니다. 크리에이터가 수락 전에 볼 수 있도록 작성해 주세요.' : '브리프가 아직 없습니다.'}</p>
      )}
      {x.content && (
        <p>
          제출 콘텐츠{' '}
          <a href={x.content} target="_blank" rel="noreferrer">
            {x.content}
          </a>{' '}
          {x.content_review && <Badge s={x.content_review === '승인' ? '승인' : x.content_review === '수정 요청' ? '반려' : '대기'} />} {x.content_review}
          {x.review_note && ' · ' + x.review_note}
        </p>
      )}
      <div className="rowActions">
        {editable &&
          action(brief ? '브리프 수정' : '브리프 작성', 'brief', { campaign: x.id, ...(brief || {}) }, [
            ['points', '촬영 포인트 (줄마다 하나)', 'textarea'],
            ['must', '필수 문구 (선택, 줄마다 하나)', 'textarea'],
            ['banned', '금지 표현 (선택, 예: 효능 과장)', 'textarea'],
            ['hashtags', '해시태그 (선택)'],
            ['due', '제출 마감일 (선택)', 'date'],
            ['copy', '같은 상품의 다른 제휴에도 복사', 'checkbox'],
          ])}
        {editable &&
          x.content &&
          x.content_review !== '승인' &&
          action('콘텐츠 승인', 'contentReview', { campaign: x.id, status: '승인', checks: items }, items.map((it, i): Field => [`c${i}`, '확인: ' + it, 'checkbox', true]))}
        {editable && x.content && x.stage !== '종료' && action('수정 요청', 'contentReview', { campaign: x.id, status: '수정 요청' }, [['note', '수정 요청 내용', 'textarea']])}
      </div>
    </div>
  )
}

/** B3 정산 이상 알림 목록 */
export function Anomalies({ data, action }: Kit) {
  const list: Row[] = data.anomalies || []
  if (!list.length) return <p className="noData">확인할 정산 이상이 없습니다.</p>
  return (
    <div className="anomalies">
      {list.map((a) => (
        <p key={a.key} className="inviteRow">
          <Badge s="대기" /> <b>{a.kind}</b> · {a.text} <a href={a.href}>보기</a> {action('처리 완료', 'anomalyDone', { key: a.key })}
        </p>
      ))}
    </div>
  )
}
export const RankIcon = Trophy
export const Note = ({ children }: { children: ReactNode }) => <p className="hint">{children}</p>
