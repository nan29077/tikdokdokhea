// TSP·TAP·지정 제휴 1단계 화면: 샵 위임·계약, TAP 캠페인, 크리에이터 제휴 자격, 주문 자료(CSV) 업로드.
// 모든 데이터는 /api/dashboard 한 번으로 받아 역할별로 보이는 범위만 다릅니다(서버에서 제한).
import { useState, type ReactNode } from 'react'
import { BadgeCheck, Download, FileSpreadsheet } from 'lucide-react'
import { api, money } from './shared'
import type { Row } from './catalog'
import { koreanTime } from './adminStats'

type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
export type Kit = {
  u: Row
  data: Row
  action: (name: string, a: string, base: Row, fields?: Field[]) => ReactNode
  List: (p: { data: Row[]; render: (r: Row) => ReactNode; details?: (r: Row) => ReactNode; tag?: string }) => ReactNode
  userOptions: (role: string) => Options
  refresh: () => Promise<void>
  notify: (m: string) => void
}
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const tone = (s: string) =>
  ['활성', '진행', '승인', '자격 있음', '확인', '콘텐츠 제출', '수령', '연결', '수락', '정산 완료', '완료', '연결됨', '모집 중', '명세서 지급', '사용 중', '제휴 중', '지급 완료', '발행 완료', '수취 완료'].includes(s)
    ? 'ok'
    : ['만료', '취소', '반려', '자격 없음', '종료', '거절', '해지', '보류', '해제', '이의 제기', '추가 정산 필요', '과지급 확인', '마감', '모집 중단', '끔'].includes(s)
      ? 'bad'
      : ['대기', '심사', '협의', '모집', '확인 전', '신청', '요청', '승인 대기', '정산 대기', '확정 전', '처리 중', '연락', '제안', '후보', '요청함', '해제 신청', '제출', '확정 전', '확정'].includes(s)
        ? 'warn'
        : ''
export const Badge = ({ s }: { s: string }) => <span className={'badge ' + tone(s)}>{s}</span>
const dday = (date?: string) => {
  if (!date) return ''
  const days = Math.ceil((new Date(date + 'T00:00:00+09:00').getTime() - Date.now()) / 86400000)
  return days < 0 ? '만료됨' : 'D-' + days
}

/** 샵 위임(TSP)과 브랜드 서비스 계약 */
export function Shops({ u, data, action, List, userOptions }: Kit) {
  const admin = u.role === 'admin'
  const shops: Row[] = data.shops,
    contracts: Row[] = data.contracts
  const shopFields = (s: Row): Field[] => [
    ['name', '상점명'],
    ['external', 'TikTok Shop 상점 ID (선택)'],
    ['brand', '브랜드', [['', '브랜드 미지정'], ...userOptions('brand')], s.brand ?? ''],
    ['region', '판매 지역', ['KR', 'US', 'SEA', 'JP', '기타'], s.region || 'KR'],
    ['auth_status', '위임 상태', ['대기', '활성', '만료', '취소'], s.auth_status || '대기'],
    ['auth_expires', '위임 만료일 (활성일 때 필수, 최대 1년, 선택)', 'date', s.auth_expires || ''],
    ['memo', '메모 (선택)'],
  ]
  const contractFields = (k: Row = {}): Field[] => [
    ['brand', '브랜드', userOptions('brand'), k.brand ?? ''],
    ['title', '계약명'],
    ['scope', '대행 범위 (예: 상품 등록, LIVE 운영, 제휴 관리)'],
    ['fee_type', '수수료 방식', ['매출 비율', '월 정액', '건당'], k.fee_type || '매출 비율'],
    ['fee', '수수료 (% 또는 원)', 'number'],
    ['starts', '시작일 (선택)', 'date'],
    ['ends', '종료일 (선택)', 'date'],
    ['status', '상태', ['협의', '진행', '종료'], k.status || '협의'],
    ['memo', '메모 (선택)'],
  ]
  return (
    <>
      {admin && data.shopApi && (
        <details className="partnerSection">
          <summary>TikTok 공식 API 연동 준비 · {data.shopApi.ready ? '앱 키 등록됨(호출은 승인 후 연결)' : '앱 키 없음 · 지금은 직접 기록·CSV 방식'}</summary>
          <p className="hint">한국 TikTok Shop 파트너 승인을 받으면 아래 항목을 공식 API로 바꿉니다. 지금 기록하는 ID와 상태가 그대로 연동 기준이 되므로 Partner Center의 ID를 함께 적어 두세요.</p>
          {(data.shopApi.plan as string[][]).map(([area, api, store, now]) => (
            <p key={area} className="variant"><strong>{area}</strong> · {api} → {store} <span className="hint">(지금: {now})</span></p>
          ))}
        </details>
      )}
      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>샵 위임 (TikTok Shop Partner)</h3>
            <p>브랜드가 Seller Center에서 승인 링크로 TikTok똑해에 샵 운영을 위임합니다. 메인 계정만 승인할 수 있고 최대 1년이며, 만료 15일 전부터 알려 드립니다.</p>
          </div>
          {admin &&
            action('위임 상점 등록', 'shop', {}, [
              ['brand', '브랜드', userOptions('brand')],
              ['name', '상점명'],
              ['external', 'TikTok Shop 상점 ID'],
            ])}
        </div>
        <List
          data={shops.map((s) => ({ ...s, status: s.auth_status }))}
          render={(s) => (
            <>
              <strong>{s.name}</strong>
              <span>{s.brandName || '브랜드 미지정'}</span>
              <Badge s={s.auth_status} />
              <span>
                {s.region} · {s.auth_expires ? s.auth_expires + ' ' + dday(s.auth_expires) : '만료일 없음'}
              </span>
            </>
          )}
          details={(s) => (
            <>
              <p>
                상점 ID {s.external || '미입력'} · 위임 권한 {s.grants || '기록 없음'} {s.memo && '· ' + s.memo}
              </p>
              {admin && (
                <div className="rowActions">
                  {action('위임 정보 수정', 'shopAuth', s, shopFields(s))}
                  {action(
                    '위임 권한 기록',
                    'scope',
                    { id: s.id },
                    ['상품', '재고', '주문', '배송', '정산', '제휴'].map((k): Field => [k, k, 'checkbox', s.grants?.split(',').includes(k)]),
                  )}
                  {action('상점 삭제', 'removeShop', { id: s.id })}
                </div>
              )}
            </>
          )}
        />
      </section>
      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>서비스 계약</h3>
            <p>브랜드별 대행 범위, 수수료, 기간을 기록합니다. 브랜드는 자기 계약만 봅니다.</p>
          </div>
          {admin && action('계약 등록', 'contract', { status: '협의', fee_type: '매출 비율' }, contractFields())}
        </div>
        <List
          data={contracts}
          render={(k) => (
            <>
              <strong>{k.title}</strong>
              <span>{k.brandName}</span>
              <Badge s={k.status} />
              <span>
                {k.fee_type} {k.fee_type === '매출 비율' ? k.fee + '%' : money(k.fee)} · {k.starts || '시작일 미정'} ~ {k.ends || ''}
              </span>
            </>
          )}
          details={(k) => (
            <>
              <p>
                대행 범위 · {k.scope} {k.memo && '· ' + k.memo}
              </p>
              {admin && (
                <div className="rowActions">
                  {action('계약 수정', 'contract', k, contractFields(k))}
                  {action('계약 삭제', 'removeContract', { id: k.id })}
                </div>
              )}
            </>
          )}
        />
      </section>
    </>
  )
}

/** TAP 파트너 캠페인: 여러 브랜드 상품을 묶고, 참여 크리에이터와 수수료를 나눕니다. */
export function Tap({ u, data, action, List, userOptions }: Kit) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const tap: Row[] = data.tap,
    tapProducts: Row[] = data.tapProducts,
    tapCreators: Row[] = data.tapCreators,
    tapConflicts: Row[] = data.tapConflicts || [],
    accounts: Row[] = data.accounts || []
  // 기간 표시: 둘 다 없으면 '상시', 하나만 있으면 '~종료일' 또는 '시작일~'
  const period = (t: Row) => (t.starts || t.ends ? `${t.starts || ''} ~ ${t.ends || ''}`.trim() : '상시')
  const myProducts: Options = (data.products as Row[])
    .filter((p) => p.status === '승인' && (data.skus as Row[]).some((s) => s.product === p.id) && (admin || p.brand === u.id))
    .map((p) => [p.id, '#' + p.id + ' ' + p.name])
  const teamOptions: Options = admin ? userOptions('creator') : (data.people as Row[]).filter((p) => p.role === 'creator').map((p) => [p.id, p.name])
  // 상태를 바꾸지 않았어도 종료일이 지났으면 종료로 봅니다(서버와 같은 기준).
  const over = (t: Row) => t.status === '종료' || (!!t.ends && t.ends < today())
  const campaignFields = (t: Row = {}): Field[] => [
    ['name', '캠페인명'],
    ['starts', '시작일 (선택)', 'date'],
    ['ends', '종료일 (선택)', 'date'],
    ['share', '크리에이터 몫 (총수수료 중 %)', 'number', t.share ?? 70],
    ['status', '상태', ['모집', '진행', '종료'], t.status || '모집'],
    ['memo', '안내 (선택)'],
    ['external', 'TikTok 캠페인 ID (선택, Partner Center)', 'text', t.external ?? ''],
  ]
  return (
    <>
      <p className="hint">
        {admin
          ? <>TAP 캠페인은 TikTok똑해가 여러 브랜드와 크리에이터를 연결하고 수수료 일부를 받는 파트너 캠페인입니다. 승인된 상품과 참여 크리에이터는 <a href="#tapOffers">TAP 연결 제휴</a>에서 관리합니다.</>
          : brand
            ? '모집 중인 캠페인에 승인된 내 상품을 총수수료율과 함께 등록하세요. 최고 관리자가 심사합니다. 파트너 캠페인에서는 상품별 성과만 공개됩니다.'
            : agency
              ? '소속 크리에이터에게 캠페인 참여를 요청하면, 크리에이터가 동의한 뒤 승인된 상품이 그 크리에이터의 제휴 목록에 추가됩니다.'
              : '모집·진행 중인 캠페인에 직접 참여를 신청하거나, 관리자·소속사의 참여 요청에 동의할 수 있어요. 참여가 확정되면 제휴 메뉴에서 수락하고 샘플과 방송을 진행합니다.'}
      </p>
      {admin && action('캠페인 만들기', 'tapCampaign', { share: 70, status: '모집' }, campaignFields())}
      <List
        data={tap}
        render={(t) => (
          <>
            <strong>{t.name}</strong>
            <Badge s={over(t) ? '종료' : t.status} />
            <span>
              상품 {t.products} · 크리에이터 {t.creators}
              {admin && tapProducts.some((p) => p.campaign === t.id && (p.status === '심사' || p.next_rate != null)) && <mark>심사 대기</mark>}
            </span>
            <span>
              {period(t)} · 크리에이터 몫 {t.share}%
            </span>
          </>
        )}
        details={(t) => {
          const products = tapProducts.filter((p) => p.campaign === t.id)
          const people = tapCreators.filter((c) => c.campaign === t.id)
          // 이미 낸 상품은 '조건 변경'에서 지금 값을 보고 고칩니다. 반려된 상품은 다시 등록할 수 있습니다.
          const addable = myProducts.filter(([id]) => !products.some((p) => p.product === id && p.status !== '반려')) as Options
          return (
            <>
              {t.memo && <p>{t.memo}</p>}
              <h4>상품</h4>
              {products.map((p) => (
                <div key={p.id} className="variant">
                  {p.name} · {p.brandName} · 총수수료 {p.rate}% → 크리에이터 {Math.round(p.rate * t.share) / 100}% · 샘플 {p.samples}개
                  {admin && p.external ? ' · TikTok ID ' + p.external : ''}{' '}
                  <Badge s={p.status} />{' '}
                  {admin &&
                    action('심사', 'tapReview', { id: p.id, status: p.status }, [['status', '심사 결과 (승인을 풀면 연결된 제휴가 끝나고 예정 방송·청구가 정리됩니다)', ['심사', '승인', '반려'], p.status]])}
                  {(admin || (brand && p.brand === u.id)) && !over(t) && p.status !== '반려' &&
                    action('조건 변경', 'tapProduct', { campaign: t.id, product: p.product }, [
                      ['rate', brand && p.status === '승인' ? '총수수료율 (1~80%, 관리자 심사 후 적용)' : '총수수료율 (1~80%)', 'number', p.next_rate ?? p.rate],
                      ['samples', '제공 샘플 수량', 'number', p.next_samples ?? p.samples],
                      ...(admin ? ([['external', 'TikTok 캠페인 상품 ID (선택, Partner Center)', 'text', p.external ?? '']] as Field[]) : []),
                    ])}
                  {p.next_rate != null && (
                    <p className="hint">
                      조건 변경 심사 중 · 총수수료 {p.rate}% → {p.next_rate}% · 샘플 {p.samples}개 → {p.next_samples}개. 승인 전까지 지금 조건으로 판매합니다.{' '}
                      {admin && action('변경 승인', 'tapChangeReview', { id: p.id, approve: true })}{' '}
                      {admin && action('변경 반려', 'tapChangeReview', { id: p.id, approve: false })}
                    </p>
                  )}
                </div>
              ))}
              {!products.length && <p className="noData">등록된 상품이 없습니다.</p>}
              {(admin || brand) &&
                !over(t) &&
                (addable.length
                  ? action('상품 등록', 'tapProduct', { campaign: t.id }, [
                      ['product', '승인된 상품', addable],
                      ['rate', '총수수료율 (1~80%)', 'number'],
                      ['samples', '제공 샘플 수량', 'number', 0],
                      ...(admin ? ([['external', 'TikTok 캠페인 상품 ID (선택, Partner Center)', 'text', '']] as Field[]) : []),
                    ])
                  : brand && <p className="hint">{myProducts.length ? '등록할 수 있는 상품을 모두 등록했습니다. 수수료와 샘플 수량은 상품 옆의 조건 변경에서 바꿀 수 있어요.' : '승인되고 옵션이 등록된 상품이 있어야 등록할 수 있습니다.'}</p>)}
              {!brand && (
                <>
                  <h4>참여 크리에이터</h4>
                  {people.map((c) => (
                    <p key={c.creator} className="inviteRow">
                      {c.name} {c.status && c.status !== '참여' && <Badge s={c.status} />}{' '}
                      {admin && c.status === '신청' && (() => {
                        const a = accounts.find((x) => x.uid === c.creator)
                        return <small>제휴 자격 {a?.affiliate || '확인 전'} · 팔로워 {a?.followers != null ? Number(a.followers).toLocaleString('ko-KR') + (a.followers_checked ? '' : '(확인 전)') : '미입력'} </small>
                      })()}
                      {tapConflicts
                        .filter((x) => x.campaign === t.id && x.creator === c.creator)
                        .map((x) => (
                          <small key={x.product} className="hint">
                            · {x.productName}: 이미 진행 중인 {x.existingTap ? '다른 TAP' : x.origin || '지정'} 제휴가 있어 그 조건으로 판매합니다. 기존 제휴가 끝난 뒤 관리자가 '연결 다시 확인'을 누르면 이 캠페인 조건으로 연결됩니다.{' '}
                          </small>
                        ))}
                      {admin && c.status === '신청' && (
                        <>
                          {!over(t) && action('참여 승인', 'tapCreatorDecide', { campaign: t.id, creator: c.creator, approve: true })}
                          {action('거절', 'tapCreatorDecide', { campaign: t.id, creator: c.creator, approve: false })}
                        </>
                      )}
                      {creator && c.status === '동의 대기' && (
                        <>
                          {!over(t) && action('참여 동의', 'tapConsent', { campaign: t.id, accept: true })}
                          {action('거절', 'tapConsent', { campaign: t.id, accept: false })}
                        </>
                      )}
                      {(admin || agency || (creator && c.status !== '동의 대기')) &&
                        action(c.status === '신청' && creator ? '신청 취소' : '참여 취소', 'tapRemoveCreator', { campaign: t.id, creator: c.creator })}
                    </p>
                  ))}
                  {!people.length && <p className="noData">{creator ? '아직 참여하지 않은 캠페인입니다.' : '참여 크리에이터가 없습니다.'}</p>}
                  {(admin || agency) &&
                    !over(t) &&
                    action('크리에이터 참여 요청', 'tapCreator', { campaign: t.id }, [['creator', '크리에이터', teamOptions]])}
                  {admin && !over(t) && tapConflicts.some((x) => x.campaign === t.id) && action('연결 다시 확인', 'tapSync', { campaign: t.id })}
                  {(admin || agency) && <p className="hint">관리자·MCN이 넣은 크리에이터는 본인이 동의해야 참여가 확정되고 상품이 제휴 목록에 연결됩니다.</p>}
                  {creator && !people.length && !over(t) && action('참여 신청', 'tapJoin', { campaign: t.id })}
                </>
              )}
              {creator && people.some((c) => c.status === '참여') && <a href="#offers">내 제휴 목록에서 수락하기</a>}
            </>
          )
        }}
      />
      {admin && <TapEdit data={tap} action={action} fields={campaignFields} />}
    </>
  )
}
function TapEdit({ data, action, fields }: { data: Row[]; action: Kit['action']; fields: (t: Row) => Field[] }) {
  if (!data.length) return null
  return (
    <details className="partnerEdit">
      <summary>캠페인 정보 수정</summary>
      <div className="rowActions">
        {data.map((t) => (
          <span key={t.id}>{action(t.name + ' 수정', 'tapCampaign', t, fields(t))}</span>
        ))}
      </div>
    </details>
  )
}

/** 크리에이터 TikTok 계정 인증과 TikTok Shop 제휴 자격 */
export function Creators({ u, data, action, List }: Kit) {
  const admin = u.role === 'admin'
  const accounts: Row[] = data.accounts
  return (
    <>
      <p className="hint">
        TikTok Shop 제휴(쇼케이스) 자격은 크리에이터가 TikTok에서 직접 신청해야 하며, 외부에서 대신 등록할 수 없습니다. 쇼케이스 아이콘이 있거나 우리
        앱 승인에 성공하면 자격자입니다. {admin ? '자격 판정과 앱 승인 여부는 최고 관리자가 기록합니다.' : '팔로워 수와 쇼케이스 보유는 직접 적을 수 있고, 자격 판정은 최고 관리자가 합니다.'}
      </p>
      <List
        data={accounts.map((a) => ({ ...a, id: a.uid, status: a.verified ? '확인' : '미인증' }))}
        render={(a) => (
          <>
            <strong>{a.name}</strong>
            <span>@{a.handle || '아이디 없음'}</span>
            <span className={'badge ' + (a.verified ? 'ok' : 'warn')}>
              {a.verified ? (
                <>
                  <BadgeCheck size={12} /> {a.linked ? '자동 연동' : '관리자 확인'}
                </>
              ) : (
                '미인증'
              )}
            </span>
            <Badge s={a.affiliate || '확인 전'} />
          </>
        )}
        details={(a) => (
          <>
            <p>
              팔로워 {a.followers != null ? Number(a.followers).toLocaleString('ko-KR') + (a.followers_checked ? '' : ' (직접 입력 · 관리자 확인 전)') : '미입력'} · 쇼케이스 {a.showcase ? '있음' : '없음'} · 앱 승인{' '}
              {a.authorized ? '완료' : '전'} · 갱신 {koreanTime(a.updated)}
            </p>
            {a.handle && (
              <p>
                <a href={'https://www.tiktok.com/@' + a.handle} target="_blank" rel="noreferrer">
                  TikTok 프로필 열기
                </a>
              </p>
            )}
            <div className="rowActions">
              {action('제휴 자격 기록', 'affiliate', { uid: a.uid, followers: a.followers ?? '', showcase: !!a.showcase, affiliate: a.affiliate, authorized: !!a.authorized }, [
                ['followers', admin ? '팔로워 수 (선택, 저장하면 확인한 값으로 기록)' : '팔로워 수 (선택, 관리자 확인 전에는 자동 승인에 쓰지 않아요)', 'number'],
                ['showcase', '쇼케이스 있음', 'checkbox'],
                ...(admin
                  ? ([
                      ['affiliate', '제휴 자격', ['확인 전', '자격 있음', '자격 없음'], a.affiliate || '확인 전'],
                      ['authorized', '우리 앱 승인 완료', 'checkbox'],
                    ] as Field[])
                  : []),
              ])}
              {admin && a.handle && !a.linked && action(a.verified ? '인증 취소' : '프로필 확인 · 인증', 'tiktokConfirm', { uid: a.uid, verified: !a.verified })}
            </div>
          </>
        )}
      />
    </>
  )
}

/** 주문 자료(CSV) 업로드: 미리 보기 후 반영 */
export function Imports({ data, refresh, notify }: Kit) {
  const [file, pick] = useState<{ name: string; csv: string }>(),
    [preview, show] = useState<Row>(),
    [busy, wait] = useState(false)
  const send = async (apply: boolean) => {
    if (!file) return
    wait(true)
    try {
      const r = await api('import', { ...file, apply })
      show(r)
      if (apply) {
        notify('주문 자료를 반영했습니다.')
        await refresh()
      }
    } catch (e) {
      notify(String((e as Error).message || e))
    } finally {
      wait(false)
    }
  }
  const template =
    '﻿주문번호,주문일,SKU ID,크리에이터,수량,상태,수수료\nTT-1001,2026-12-01 20:15,R01,@harin,1,배송 완료,2280\n'
  const count = (k: string) => preview?.results.filter((r: Row) => r.result === k).length || 0
  return (
    <>
      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>
              <FileSpreadsheet size={18} /> Seller Center·Partner Center 주문 자료 올리기
            </h3>
            <p>
              TikTok에서 내려받은 제휴 주문 CSV를 올리면 주문번호로 중복을 거르고, SKU와 크리에이터로 제휴를 찾아 주문·배송 상태·확정 수수료를 맞춥니다.
              먼저 미리 보기로 확인한 뒤 반영하세요.
            </p>
          </div>
          <a className="btn" download="주문자료_양식.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(template)}>
            <Download size={15} /> 양식 내려받기
          </a>
        </div>
        <label className="uploadButton">
          {file ? file.name : 'CSV 파일 선택'}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              show(undefined)
              pick(undefined)
              wait(true)
              try {
                pick({ name: f.name, csv: await f.text() })
              } catch {
                notify('파일을 읽을 수 없습니다. CSV 파일을 다시 선택해 주세요.')
              } finally {
                wait(false)
              }
            }}
          />
        </label>
        <p className="hint">
          필요한 열: 주문번호, SKU ID(또는 상품 ID), 크리에이터 아이디. 선택 열: 주문일(한국 시간, 없으면 업로드한 날로 기록되어 관리 수수료·정산 월이 달라질 수 있어요), 수량, 상태, 수수료. 영문 내보내기 열 이름(Order ID, SKU ID, Creator
          Username, Created Time, Quantity, Order Status, Actual Commission)도 읽습니다. 옵션이 여러 개라면 상품 ID와 SKU ID를 함께 입력하세요.
          예상 수수료는 확정 금액에 반영하지 않습니다.
        </p>
        <div className="rowActions">
          <button className="btn" disabled={!file || busy} onClick={() => send(false)}>
            미리 보기
          </button>
          <button className="btn primary" disabled={!file || busy || !preview || preview.apply} onClick={() => send(true)}>
            반영하기
          </button>
        </div>
        {preview && (
          <div className="importResult">
            <p>
              {preview.apply ? '반영 결과' : '미리 보기'} · 추가 {count('추가')} · 갱신 {count('갱신')} · 변경 없음 {count('변경 없음')} · 건너뜀 {count('건너뜀')}
            </p>
            <table>
              <thead>
                <tr>
                  <th>줄</th>
                  <th>주문번호</th>
                  <th>결과</th>
                  <th>내용</th>
                </tr>
              </thead>
              <tbody>
                {preview.results.map((r: Row) => (
                  <tr key={r.line}>
                    <td>{r.line}</td>
                    <td>{r.order}</td>
                    <td>
                      <Badge s={r.result} />
                    </td>
                    <td>{r.result === '건너뜀' ? r.note : r.result === '추가' || r.result === '갱신' ? r.note : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="partnerSection">
        <h3>업로드 이력</h3>
        {(data.imports as Row[]).map((m) => (
          <p key={m.id} className="inviteRow">
            {koreanTime(m.created)} · {m.name} · {m.person} · 추가 {m.added} / 갱신 {m.updated} / 건너뜀 {m.skipped}
          </p>
        ))}
        {!data.imports.length && <p className="noData">아직 올린 자료가 없습니다.</p>}
      </section>
    </>
  )
}
