// CAP·MCN 소속 계약 화면: 소속 계약, 영입 리드, 위반 기록, 관리 수수료 정산(+CAP 정산 리포트 CSV).
// TikTok똑해 직속과 각 MCN이 같은 화면을 쓰고, 보이는 범위는 서버에서 역할별로 제한합니다.
import { useState } from 'react'
import { Download, FileSpreadsheet } from 'lucide-react'
import { api, Modal, money } from './shared'
import { Anomalies, TemplateShare } from './growth'
import { Badge, type Kit } from './partner'
import type { Row } from './catalog'
import { databaseDay, koreanTime } from './adminStats'
import { Picker } from './ui'

type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
const kinds = ['상품 정보', '지식재산권', '라이브 운영', '콘텐츠 정책', '배송·고객 응대', '기타']
const stages = ['후보', '연락', '제안', '연결', '보류']
const plus = (days: number) => new Date(Date.now() + 9 * 3600000 + days * 86400000).toISOString().slice(0, 10)
const feeText = (l: Row) => `관리 수수료 ${l.fee}%` + (l.live_fee != null ? ` · LIVE ${l.live_fee}%` : '')

/** 소속(MCN·에이전시) 해제: 크리에이터 신청 → 최고 관리자 승인. 소속 계약이 끝나면 자동으로 해제됩니다. */
function Membership({ u, data, action }: Kit) {
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const leaves: Row[] = data.leaves || []
  const pending = leaves.filter((r) => r.status === '해제 신청')
  const members: Row[] = admin ? (data.people || []).filter((p: Row) => p.role === 'creator' && p.agency) : []
  const agencyName = (id: number) => (data.people || []).find((p: Row) => p.id === id)?.name || '#' + id
  if (creator) {
    const mine = pending[0]
    return (
      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>내 소속</h3>
            <p>
              {data.membership
                ? `${data.membership.name} 소속입니다. 소속 계약이 끝나면 자동으로 해제되고, 그 전에 해제하려면 신청 후 최고 관리자 승인을 받습니다.`
                : '소속된 MCN·에이전시가 없습니다.'}
            </p>
          </div>
        </div>
        <div className="rowActions">
          {data.membership && !mine && action('소속 해제 신청', 'leaveRequest', {}, [['reason', '해제 사유 (선택)']])}
          {mine && (
            <>
              <Badge s="해제 신청" /> <span>{databaseDay(mine.created)} 신청 · 관리자 검토 중</span> {action('신청 취소', 'leaveCancel', { id: mine.id })}
            </>
          )}
        </div>
        {leaves.filter((r) => r.status !== '해제 신청').slice(0, 3).map((r) => (
          <p key={r.id} className="hint">
            {databaseDay(r.created)} {r.agencyName} 해제 신청 <Badge s={r.status} /> {r.reply && '· ' + r.reply}
          </p>
        ))}
      </section>
    )
  }
  if (!admin && !(agency && leaves.length)) return null
  return (
    <section className="partnerSection">
      <div className="sectionHead">
        <div>
          <h3>소속 해제</h3>
          <p>
            {admin
              ? '크리에이터가 신청한 소속 해제를 승인하거나 반려합니다. 승인하면 소속과 그 소속사의 진행 중인 계약이 함께 끝나고, 지난 주문의 수수료 기록은 그대로 남습니다. 소속 계약이 해지·만료되면 자동으로 해제됩니다.'
              : '소속 크리에이터의 해제 신청 내역입니다. 처리는 최고 관리자가 합니다.'}
          </p>
        </div>
      </div>
      {admin && members.length > 0 && (
        <div className="rowActions">
          {action('소속 직접 해제', 'agencyRelease', {}, [
            ['creator', '크리에이터', members.map((p): [number, string] => [p.id, `${p.name} · ${agencyName(p.agency)}`])],
            ['reason', '사유 (선택)'],
          ])}
        </div>
      )}
      {leaves.length === 0 && <p className="hint">해제 신청이 없습니다.</p>}
      {leaves.slice(0, 30).map((r) => (
        <div key={r.id} className="rowActions">
          <Badge s={r.status} />
          <span>
            {databaseDay(r.created)} · {r.creatorName} · {r.agencyName}
            {r.reason && ' · 사유: ' + r.reason}
            {r.reply && ' · ' + r.reply}
          </span>
          {admin && r.status === '해제 신청' && (
            <>
              {action('승인', 'leaveDecide', { id: r.id, approve: true })}
              {action('반려', 'leaveDecide', { id: r.id, approve: false }, [['reply', '반려 사유']])}
            </>
          )}
        </div>
      ))}
    </section>
  )
}

/** 소속 계약 목록과 요청·수락·승인·변경·연장·해지 */
export function Links(kit: Kit) {
  const { u, data, action, List, userOptions } = kit
  const [within, filter] = useState(0)
  const [bulk, openBulk] = useState<'' | 'request' | 'extend'>('')
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const links: Row[] = data.links,
    changes: Row[] = data.linkChanges,
    candidates: Row[] = data.linkCandidates
  const requestFields = (preset: Row = {}): Field[] => [
    ...(admin ? ([['agency', '계약 주체', data.focus?.role==='agency' ? userOptions('agency') : [[u.id, 'TikTok똑해 직속'], ...userOptions('agency')], preset.agency ?? (data.focus?.role==='agency' ? data.focus.id : data.focus?.agency || u.id)]] as Field[]) : []),
    [
      'creator',
      '크리에이터',
      candidates.map((c): [number, string] => [c.id, c.name + (c.handle ? ' @' + c.handle : '') + (c.agency ? '' : ' · 소속 없음')]),
      preset.creator,
    ],
    ['starts', '시작일 (선택, 비우면 오늘)', 'date'],
    ['expires', '만료일 (첫 연결 최대 2개월, 재연결 최대 1년)', 'date', plus(60)],
    ['fee', '관리 수수료율 % (선택, 비우면 수수료 관리 기본값)', 'number'],
    ['live_fee', 'LIVE 전용 수수료율 % (선택, 비우면 수수료 관리 기본값)', 'number'],
    ['memo', '메모 (선택)'],
  ]
  return (
    <>
      <p className="hint">
        {creator
          ? '소속사(TikTok똑해 직속 또는 MCN)와 맺는 소속 계약입니다. 수락하면 계약 기간 동안 내 판매 성과가 소속사와 공유되고, 내 TikTok Shop 커미션 중 관리 수수료율만큼이 소속사 몫으로 계산됩니다. 요청은 7일 안에 응답해 주세요.'
          : 'TikTok Creator Agency Partner(CAP) 방식의 소속 계약입니다. 요청 → 크리에이터 동의 → ' +
            (admin ? 'MCN 계약은 최고 관리자 승인' : '최고 관리자 승인') +
            ' → 연결 순서입니다. 첫 연결은 최대 2개월, 재연결·연장은 최대 1년이고 만료 30일 전부터 알려 드립니다. TikTok Partner Center(Creator Management → Manage partnerships → Add new creator)에서도 같은 조건으로 요청을 보낸 뒤 TikTok 상태를 기록하세요.'}
      </p>
      <Membership {...kit} />
      {(admin || agency) && (
        <div className="rowActions">
          {candidates.length > 1 && <button onClick={() => openBulk('request')}>여러 명에게 계약 요청</button>}
          {links.some((l) => l.status === '연결' && l.left <= 30) && <button onClick={() => openBulk('extend')}>만료 예정 일괄 연장</button>}
        </div>
      )}
      {(admin || agency) && bulk && <BulkLinks {...kit} mode={bulk} close={() => openBulk('')} />}
      {!creator && (
        <div className="roomOptions">
          {[0, 1, 15, 30].map((d) => (
            <button key={d} aria-pressed={within === d} onClick={() => filter(d)}>
              {d ? `${d}일 이내 만료` : '전체'}
            </button>
          ))}
        </div>
      )}
      {(admin || agency) &&
        (candidates.length ? (
          action('소속 계약 요청', 'linkRequest', {}, requestFields())
        ) : (
          <p className="hint">요청할 수 있는 크리에이터가 없습니다. 진행 중인 계약이 없는 {agency ? '소속 또는 공개 ' : ''}크리에이터만 요청할 수 있어요.</p>
        ))}
      <List
        data={within ? links.filter((l) => l.status === '연결' && l.left <= within) : links}
        render={(l) => (
          <>
            <strong>{creator ? l.party : l.creatorName}</strong>
            <span>{creator ? feeText(l) : l.party + (l.handle ? ' · @' + l.handle : '')}</span>
            <Badge s={l.status} />
            <span>
              {l.starts} ~ {l.expires}
              {l.status === '연결' && ` · D-${l.left}`} · TikTok {l.tiktok}
            </span>
          </>
        )}
        details={(l) => {
          const mine = changes.filter((g) => g.link === l.id)
          const waiting = mine.filter((g) => g.status === '대기')
          const isParty = admin || (agency && l.agency === u.id)
          return (
            <>
              <p>
                {feeText(l)} · {l.renewal ? '재연결' : '첫 연결'} · 요청일 {l.requested}
                {l.responded && ' · 응답일 ' + l.responded}
                {l.ended && ` · 종료 ${l.ended} (${l.end_reason})`}
                {l.memo && ' · ' + l.memo}
              </p>
              {mine.length > 0 && (
                <>
                  <h4>변경 이력</h4>
                  {mine.map((g) => (
                    <p key={g.id} className="inviteRow">
                      {g.requested} · {g.kind === '수수료' ? `수수료 ${g.fee}%` + (g.live_fee != null ? ` / LIVE ${g.live_fee}%` : '') : `만료일 ${g.expires}로 연장`} <Badge s={g.status} />{' '}
                      {g.status === '대기' &&
                        creator &&
                        action('동의하고 수락', 'changeRespond', { id: g.id, accept: true }, [['agree', (g.kind === '수수료' ? `관리 수수료를 ${g.fee}%` + (g.live_fee != null ? `(LIVE ${g.live_fee}%)` : '') + '로 바꾸는 데' : `계약을 ${g.expires}까지 연장하는 데`) + ' 동의합니다', 'checkbox']])}{' '}
                      {g.status === '대기' && creator && action('거절', 'changeRespond', { id: g.id, accept: false })}
                      {g.status === '대기' && isParty && action('요청 취소', 'changeCancel', { id: g.id })}
                    </p>
                  ))}
                </>
              )}
              <div className="rowActions">
                {creator && l.status === '요청' && (
                  <>
                    {action('수락', 'linkRespond', { id: l.id, accept: true }, [
                      ['agree', `계약 기간 동안 성과 데이터를 공유하고, 커미션의 ${l.fee}%${l.live_fee != null ? `(LIVE ${l.live_fee}%)` : ''}를 관리 수수료로 내는 데 동의합니다`, 'checkbox'],
                    ])}
                    {action('거절', 'linkRespond', { id: l.id, accept: false })}
                  </>
                )}
                {admin && l.status === '승인 대기' && (
                  <>
                    {action('계약 승인', 'linkApprove', { id: l.id, approve: true })}
                    {action('반려', 'linkApprove', { id: l.id, approve: false })}
                  </>
                )}
                {isParty && ['요청', '승인 대기'].includes(l.status) && action('요청 취소', 'linkCancel', { id: l.id })}
                {isParty && l.status === '연결' && (
                  <>
                    {!waiting.some((g) => g.kind === '수수료') &&
                      action('수수료 변경 요청', 'linkChange', { id: l.id, kind: '수수료' }, [
                        ['fee', '새 관리 수수료율 % (1~100)', 'number', l.fee],
                        ['live_fee', 'LIVE 전용 수수료율 % (선택)', 'number', l.live_fee ?? ''],
                      ])}
                    {!waiting.some((g) => g.kind === '연장') &&
                      (admin || l.left <= 30) &&
                      action('연장 요청', 'linkChange', { id: l.id, kind: '연장' }, [['expires', '새 만료일 (오늘부터 최대 1년)', 'date', plus(365)]])}
                    {action('TikTok 상태 기록', 'linkTiktok', { id: l.id }, [['tiktok', 'Partner Center 연결 상태', ['미요청', '요청함', '연결됨', '해제'], l.tiktok], ['external', 'TikTok 연결 ID (선택)', 'text', l.external ?? '']])}
                  </>
                )}
                {isParty && ['만료', '해지'].includes(l.status) && l.tiktok === '연결됨' && (
                  <>
                    <p className="hint">사이트 계약은 끝났지만 TikTok Partner Center에는 아직 연결되어 있어요. Partner Center에서 해제한 뒤 상태를 '해제'로 기록해 주세요.</p>
                    {action('TikTok 해제 기록', 'linkTiktok', { id: l.id, tiktok: '해제' })}
                  </>
                )}
                {(isParty || creator) && l.status === '연결' && action('계약 해지', 'linkEnd', { id: l.id }, [['reason', '해지 사유 (선택)']])}
                {isParty && l.status === '요청' && (
                  <TemplateShare
                    templates={data.templates}
                    kind="계약 요청"
                    label="수락 안내 메시지"
                    vars={{ 이름: l.creatorName, 소속사: l.party, 기간: `${l.starts} ~ ${l.expires}`, 수수료율: l.fee + '%', 링크: location.origin + '/dashboard#links' }}
                  />
                )}
                {admin &&
                  action('직접 수정', 'linkEdit', { ...l, live_fee: l.live_fee ?? '' }, [
                    ['starts', '시작일', 'date'],
                    ['expires', '만료일', 'date'],
                    ['fee', '관리 수수료율 %', 'number'],
                    ['live_fee', 'LIVE 전용 수수료율 % (선택)', 'number'],
                    ['status', '상태', ['요청', '승인 대기', '연결', '거절', '만료', '해지', '취소'], l.status],
                    ['tiktok', 'TikTok 상태', ['미요청', '요청함', '연결됨', '해제'], l.tiktok],
                    ['memo', '메모 (선택)'],
                  ])}
              </div>
            </>
          )
        }}
      />
      {creator && data.violations.length > 0 && (
        <section className="partnerSection">
          <h3>내 위반 기록</h3>
          {(data.violations as Row[]).map((v) => (
            <p key={v.id} className="inviteRow">
              {v.at} · {v.kind} · {v.detail} {v.action && '· 조치: ' + v.action} <Badge s={v.status} />
            </p>
          ))}
        </section>
      )}
    </>
  )
}

/** 크리에이터 영입 파이프라인: 후보 → 연락 → 제안 → 연결 */
export function Leads({ u, data, action, List }: Kit) {
  const admin = u.role === 'admin'
  const leads: Row[] = data.leads,
    candidates: Row[] = data.linkCandidates
  const fields = (d: Row = {}): Field[] => [
    ['handle', '틱톡 아이디'],
    ['name', '이름·닉네임 (선택)'],
    ['contact', '연락 경로 (선택, 예: DM, 카카오톡)'],
    ['followers', '팔로워 수 (선택)', 'number'],
    ['category', '활동 분야 (선택)'],
    ['stage', '단계', stages, d.stage || '후보'],
    ['memo', '메모 (선택)'],
  ]
  return (
    <>
      <p className="hint">
        영입하려는 크리에이터를 단계별로 관리합니다. 같은 틱톡 아이디로 가입한 계정이 있으면 표시되고, 바로 소속 계약을 요청할 수 있어요.
        {admin ? ' 최고 관리자는 모든 MCN의 리드를 봅니다.' : ''}
      </p>
      {action('리드 추가', 'lead', { stage: '후보' }, fields())}
      <List
        data={leads.map((d) => ({ ...d, status: d.stage }))}
        render={(d) => (
          <>
            <strong>@{d.handle}</strong>
            <span>{d.name || '이름 미입력'}</span>
            <Badge s={d.stage} />
            <span>
              {d.followers != null ? '팔로워 ' + Number(d.followers).toLocaleString('ko-KR') : '팔로워 미입력'}
              {d.joined ? ' · 가입함' : ''}
              {admin && ' · ' + (d.ownerRole === 'admin' ? 'TikTok똑해 직속' : d.ownerName)}
            </span>
          </>
        )}
        details={(d) => {
          const target = d.joined && candidates.find((c) => c.id === d.joined)
          return (
            <>
              <p>
                {d.category || '분야 미입력'} · {d.contact || '연락 경로 미입력'} · 갱신 {koreanTime(d.updated)} {d.memo && '· ' + d.memo}
              </p>
              <p>
                <a href={'https://www.tiktok.com/@' + d.handle} target="_blank" rel="noreferrer">
                  TikTok 프로필 열기
                </a>
              </p>
              <div className="rowActions">
                {(admin || d.owner === u.id) && action('리드 수정', 'lead', { ...d, followers: d.followers ?? '' }, fields(d))}
                {target &&
                  action('소속 계약 요청', 'linkRequest', { creator: target.id, ...(admin ? { agency: d.owner } : {}) }, [
                    ['expires', '만료일 (첫 연결 최대 2개월)', 'date', plus(60)],
                    ['fee', '관리 수수료율 % (1~100, 선택, 비우면 수수료 관리의 기본값)', 'number'],
                    ['live_fee', 'LIVE 전용 수수료율 % (선택)', 'number'],
                  ])}
                {(admin || d.owner === u.id) && action('리드 삭제', 'removeLead', { id: d.id })}
                <TemplateShare
                  templates={data.templates}
                  kind="영입"
                  vars={{ 이름: d.name || '@' + d.handle, 소속사: u.name, 링크: location.origin + (u.code ? '/signup?join=' + u.code : '/signup?type=creator') }}
                />
              </div>
            </>
          )
        }}
      />
    </>
  )
}

/** 크리에이터 위반 기록과 조치. 재교육이 필요하면 샘플·교육 메뉴의 교육 상태를 되돌립니다. */
export function Violations({ u, data, action, List, userOptions }: Kit) {
  const admin = u.role === 'admin'
  const team: Options = admin
    ? userOptions('creator')
    : [
        ...new Map<number, string>([
          ...(data.people as Row[]).filter((p) => p.role === 'creator').map((p): [number, string] => [p.id, p.name]),
          ...(data.links as Row[]).filter((l) => l.status === '연결').map((l): [number, string] => [l.creator, l.creatorName]),
        ]).entries(),
      ]
  const fields = (v: Row = {}): Field[] => [
    ['creator', '크리에이터', team, v.creator],
    ['at', '발생일', 'date', v.at || plus(0)],
    ['kind', '유형', kinds, v.kind || '기타'],
    ['detail', '내용', 'textarea'],
    ['action', '조치 (선택, 예: 경고, 상품 내림)'],
    ['retrain', '재교육 필요 (진행 중인 제휴의 교육을 다시 시작)', 'checkbox'],
    ['status', '처리 상태', ['처리 중', '완료'], v.status || '처리 중'],
  ]
  return (
    <>
      <p className="hint">TikTok Shop 위반 안내를 받으면 기록하고 조치를 남기세요. 크리에이터는 자기 기록을 소속 계약 메뉴에서 봅니다.</p>
      {team.length ? action('위반 기록', 'violation', { status: '처리 중' }, fields()) : <p className="hint">기록할 소속 크리에이터가 없습니다.</p>}
      <List
        data={data.violations}
        render={(v) => (
          <>
            <strong>{v.creatorName}</strong>
            <span>{v.kind}</span>
            <Badge s={v.status} />
            <span>
              {v.at}
              {v.retrain ? ' · 재교육' : ''}
            </span>
          </>
        )}
        details={(v) => (
          <>
            <p>
              {v.detail} {v.action && '· 조치: ' + v.action} {v.agencyName && '· 소속 ' + v.agencyName}
            </p>
            <div className="rowActions">
              {(admin || v.by === u.id) && action('기록 수정', 'violation', { ...v, retrain: !!v.retrain }, fields(v))}
              {admin && action('기록 삭제', 'removeViolation', { id: v.id })}
            </div>
          </>
        )}
      />
    </>
  )
}

/** 관리 수수료 정산: 우리 계산(주문별 수수료율 기록)과 TikTok CAP 정산 리포트를 나란히 봅니다. */
export function Fees(kit: Kit) {
  const { u, data, action, List } = kit
  const admin = u.role === 'admin',
    creator = u.role === 'creator'
  const fees: Row[] = data.fees
  const total = (k: string) => fees.reduce((s, f) => s + (f[k] || 0), 0)
  return (
    <>
      <p className="hint">
        {creator
          ? '소속 계약에 따라 내 TikTok Shop 커미션에서 소속사 몫으로 계산된 관리 수수료입니다. 주문이 들어온 날의 계약 수수료율로 계산하고, 확정 커미션이 없으면 예상 커미션으로 보여 드립니다.'
          : '주문마다 그날의 소속 계약 수수료율(LIVE는 LIVE 전용 수수료율)을 기록해 월별로 계산합니다. TikTok CAP 정산 리포트를 올리면 TikTok 정산액과 차이를 함께 보여 줍니다. 별도 계약으로 확정한 커미션의 관리 수수료는 월별 정산 명세서로 지급하니 여기서 다시 지급하지 않습니다.'}
      </p>
      {!creator && !data.focus && (
        <section className="partnerSection">
          <h3>정산 이상 알림</h3>
          <Anomalies {...kit} />
        </section>
      )}
      <div className="feeTotals">
        <span>커미션 기준 {money(total('base'))}</span>
        <span>관리 수수료 {money(total('fee'))}</span>
        <span>그중 LIVE {money(total('live'))}</span>
      </div>
      <List
        data={fees}
        render={(f) => (
          <>
            <strong>
              {f.month} · {creator ? f.party : f.creatorName}
            </strong>
            <span>{creator ? '주문 ' + f.count + '건' : f.party + ' · 주문 ' + f.count + '건'}</span>
            <Badge s={f.status} />
            <span>관리 수수료 {money(f.fee)}</span>
          </>
        )}
        details={(f) => (
          <>
            <p>
              커미션 기준 {money(f.base)} · LIVE 수수료 {money(f.live)} · TikTok 정산 {f.tiktok == null ? '리포트 없음' : money(f.tiktok) + ` (차이 ${money(f.tiktok - f.due)})`}
              {f.paid != null && ` · 정산 완료 ${money(f.paid)} ${f.method}`}
            </p>
            {f.statement > 0 && <p>관리 수수료 중 {money(f.statement)}은 별도 계약 커미션 몫이라 월별 정산 명세서에서 처리합니다. 여기서 정산할 금액은 {money(f.due)}입니다.</p>}
            {f.extra > 0 && <p>지급 기록 뒤 주문이 늘어 {money(f.extra)}을 더 정산해야 합니다. 정산 완료 기록을 새 금액으로 다시 남겨 주세요.</p>}
            {f.extra < 0 && <p>지급 기록이 여기서 정산할 금액보다 {money(-f.extra)} 많습니다. 반품·취소가 생겼거나 별도 계약으로 확정되어 정산 명세서로 지급되는 주문이 있는지 보고 과지급분을 확인해 주세요.</p>}
            {f.dispute && <p>이의 제기 · {f.dispute}</p>}
            {f.received && <p>수령 확인 {koreanTime(f.received)}</p>}
            {u.role === 'agency' && f.paid != null && (
              <div className="rowActions">
                {!f.received && action('수령 확인', 'feeReceived', { agency: f.agency, creator: f.creator, month: f.month })}
                {action('이의 제기', 'feeDispute', { agency: f.agency, creator: f.creator, month: f.month }, [['dispute', '이의 내용 (예: TikTok 리포트 금액과 다름)']])}
              </div>
            )}
            {admin && f.dispute && action('이의 처리 완료', 'feeResolve', { agency: f.agency, creator: f.creator, month: f.month })}
            {admin && (
              <div className="rowActions">
                {(f.due > 0 || f.paid != null || f.tiktok != null) && action('정산 완료 기록', 'feePaid', { agency: f.agency, creator: f.creator, month: f.month }, [
                  ['amount', '정산 금액 (원)', 'number', f.extra ? Math.max(0, f.due) : (f.paid ?? f.tiktok ?? f.due)],
                  ['method', '방법 (선택, 예: TikTok 직접 지급, 계좌 이체)'],
                ])}
                {f.paid != null && action('정산 기록 취소', 'feeUnpaid', { agency: f.agency, creator: f.creator, month: f.month })}
              </div>
            )}
          </>
        )}
      />
      {!creator && !data.focus && <CapUpload {...kit} />}
    </>
  )
}

function CapUpload({ data, refresh, notify }: Kit) {
  const [file, pick] = useState<{ name: string; csv: string }>(),
    [preview, show] = useState<Row>(),
    [busy, wait] = useState(false)
  const send = async (apply: boolean) => {
    if (!file) return
    wait(true)
    try {
      const r = await api('import', { ...file, kind: 'cap', apply })
      show(r)
      if (apply) {
        notify('CAP 정산 리포트를 반영했습니다.')
        await refresh()
      }
    } catch (e) {
      notify(String((e as Error).message || e))
    } finally {
      wait(false)
    }
  }
  const template = '﻿주문번호,크리에이터,크리에이터 수수료,관리 수수료,정산일\nTT-1001,@harin,2280,456,2027-03-31\n'
  const count = (k: string) => preview?.results.filter((r: Row) => r.result === k).length || 0
  const history = ((data.imports as Row[]) || []).filter((m) => String(m.name).startsWith('[CAP 정산]'))
  return (
    <section className="partnerSection">
      <div className="sectionHead">
        <div>
          <h3>
            <FileSpreadsheet size={18} /> CAP 정산 리포트 올리기
          </h3>
          <p>Partner Center의 Creator Service(CAP) 정산 리포트 CSV를 올리면 주문번호·크리에이터별로 TikTok 정산액을 기록합니다. MCN은 자기 계약분만 반영됩니다.</p>
        </div>
        <a className="btn" download="CAP정산_양식.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(template)}>
          <Download size={15} /> 양식 내려받기
        </a>
      </div>
      <label className="uploadButton">
        {file ? file.name : 'CSV 파일 선택'}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            show(undefined)
            pick(undefined)
            if (!f) return
            try {
              pick({ name: f.name, csv: await f.text() })
            } catch {
              notify('파일을 읽을 수 없습니다. CSV 파일을 다시 선택해 주세요.')
            }
          }}
        />
      </label>
      <p className="hint">필요한 열: 주문번호, 크리에이터 아이디, 관리 수수료(정산 금액). 선택 열: 크리에이터 수수료, 정산일. 영문 열 이름(Order ID, Creator Username, Agency Commission, Settlement Time)도 읽습니다.</p>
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
                    <Badge s={r.result === '건너뜀' ? '반려' : r.result === '추가' ? '승인' : r.result} />
                  </td>
                  <td>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {history.map((m) => (
        <p key={m.id} className="inviteRow">
          {koreanTime(m.created)} · {m.name} · {m.person} · 추가 {m.added} / 갱신 {m.updated} / 건너뜀 {m.skipped}
        </p>
      ))}
    </section>
  )
}

/** A3 일괄 처리: 여러 크리에이터에게 같은 조건으로 계약 요청, 또는 만료 예정 계약 일괄 연장 */
function BulkLinks({ u, data, refresh, notify, userOptions, mode, close }: Kit & { mode: 'request' | 'extend'; close: () => void }) {
  const admin = u.role === 'admin'
  const targets: Row[] =
    mode === 'request'
      ? (data.linkCandidates as Row[]).map((c) => ({ id: c.id, label: c.name + (c.handle ? ' @' + c.handle : '') + (c.agency ? '' : ' · 소속 없음') }))
      : (data.links as Row[])
          .filter((l) => l.status === '연결' && l.left <= 30 && (admin || l.agency === u.id))
          .map((l) => ({ id: l.id, label: `${l.creatorName} · 만료 ${l.expires} (D-${l.left})` }))
  const [picked, pick] = useState<number[]>([])
  const [form, set] = useState<Row>({ expires: plus(mode === 'request' ? 60 : 365), fee: '', live_fee: '', agency: admin ? data.focus?.id ?? '' : undefined })
  const [results, show] = useState<Row[]>()
  const [busy, wait] = useState(false)
  const send = async () => {
    wait(true)
    try {
      const r = await api('action/' + (mode === 'request' ? 'linkBulkRequest' : 'linkBulkExtend'), { ...form, ids: picked })
      show(r.results)
      notify(`${r.results.filter((x: Row) => x.ok).length}건 처리했습니다.`)
      await refresh()
    } catch (e) {
      notify(String((e as Error).message || e))
    } finally {
      wait(false)
    }
  }
  const name = (target: number) => targets.find((t) => t.id === target)?.label || '#' + target
  return (
    <Modal title={mode === 'request' ? '여러 명에게 계약 요청' : '만료 예정 계약 일괄 연장'} close={close}>
      <div className="stack bulkLinks">
        <p className="hint">{mode === 'request' ? '고른 크리에이터에게 같은 조건으로 요청합니다. 하루 100건까지 보낼 수 있어요.' : '만료 30일 이내 계약에 같은 새 만료일로 연장을 요청합니다. 크리에이터가 수락하면 반영됩니다.'}</p>
        <label className="check">
          <input type="checkbox" checked={picked.length === targets.length && targets.length > 0} onChange={(e) => pick(e.target.checked ? targets.map((t) => t.id) : [])} /> 전체 선택
        </label>
        <div className="bulkList">
          {targets.map((t) => (
            <label key={t.id} className="check">
              <input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => pick(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id))} /> {t.label}
            </label>
          ))}
        </div>
        {mode === 'request' && admin && !data.focus && (
          <div className="field">
            <span>계약 주체</span>
            <Picker label="계약 주체" value={form.agency || ''} onChange={(agency) => set({ ...form, agency })} options={[['', 'TikTok똑해 직속'], ...userOptions('agency')]} />
          </div>
        )}
        <label>
          {mode === 'request' ? '만료일 (첫 연결 최대 2개월)' : '새 만료일 (오늘부터 최대 1년)'}
          <input type="date" value={form.expires} onChange={(e) => set({ ...form, expires: e.target.value })} />
        </label>
        {mode === 'request' && (
          <>
            <label>
              관리 수수료율 % (1~100, 비우면 수수료 관리의 기본값)
              <input type="number" step={0.01} value={form.fee} onChange={(e) => set({ ...form, fee: e.target.value })} />
            </label>
            <label>
              LIVE 전용 수수료율 % (선택)
              <input type="number" step={0.01} value={form.live_fee} onChange={(e) => set({ ...form, live_fee: e.target.value })} />
            </label>
          </>
        )}
        <button className="btn primary" disabled={!picked.length || busy} onClick={send}>
          {picked.length}건 {mode === 'request' ? '요청' : '연장 요청'}
        </button>
        {results && (
          <ul>
            {results.map((x) => (
              <li key={x.id}>
                {name(x.id)} · {x.ok ? '완료' : x.error}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
