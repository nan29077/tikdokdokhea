// 세금·정산 명세서 화면: 사업자·지급 정보, 월별 정산 명세서(확정·지급·세금계산서 기록), 홈택스·원천징수 신고용 자료 내려받기.
import { useState } from 'react'
import { Download } from 'lucide-react'
import { money } from './shared'
import { databaseDay } from './adminStats'
import { Picker } from './ui'
import { Badge, type Kit } from './partner'
import type { Row } from './catalog'

type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
const won = (n: number) => money(Number(n || 0))
const thisMonth = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7)
const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return month.replace('-', '') + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')
}
const mask = (s = '') => (s.length > 4 ? s.slice(0, -4).replace(/\d/g, '*') + s.slice(-4) : s)
const bizText = (s = '') => (s.length === 10 ? `${s.slice(0, 3)}-${s.slice(3, 5)}-${s.slice(5)}` : s)
/** 엑셀에서 한글이 깨지지 않게 BOM을 붙인 CSV를 내려받습니다. */
function download(name: string, table: (string | number)[][]) {
  // 이름·상호처럼 사용자가 입력한 글자가 =, +, -, @로 시작하면 엑셀이 수식으로 실행하지 않도록 앞에 '를 붙입니다.
  const cell = (v: string | number) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v ?? ''))
  const csv = '﻿' + table.map((r) => r.map((v) => `"${cell(v).replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const profileFields = (p: Row = {}): Field[] => [
  ['kind', '구분', ['개인', '개인사업자', '법인'], p.kind || '개인'],
  ['name', '성명 또는 상호', 'text', p.name ?? ''],
  ['birth', '생년월일 (선택, 개인 원천징수 신고용)', 'date', p.birth ?? ''],
  ['biz_no', '사업자등록번호 (선택, 사업자는 필수)', 'text', p.biz_no ?? ''],
  ['rep', '대표자 (선택, 사업자는 필수)', 'text', p.rep ?? ''],
  ['address', '사업장 주소 (선택, 사업자는 필수)', 'text', p.address ?? ''],
  ['biz_type', '업태 (선택, 예: 서비스업)', 'text', p.biz_type ?? ''],
  ['biz_item', '종목 (선택, 예: 1인 미디어 콘텐츠 창작)', 'text', p.biz_item ?? ''],
  ['email', '세금계산서 받을 이메일 (선택, 사업자는 필수)', 'email', p.email ?? ''],
  ['vat', '과세 유형 (사업자)', ['일반과세', '간이과세', '면세'], p.vat || '일반과세'],
  ['bank', '정산 받을 은행 (선택)', 'text', p.bank ?? ''],
  ['account', '계좌번호 (선택)', 'text', p.account ?? ''],
  ['holder', '예금주 (선택)', 'text', p.holder ?? ''],
]

function ProfileCard({ p, action, base = {} }: { p: Row | null; action: Kit['action']; base?: Row }) {
  return (
    <section className="taxProfile">
      <h3>사업자·지급 정보 {p && <Badge s={p.verified ? '확인' : '확인 전'} />}</h3>
      {p ? (
        <p>
          {p.kind} · {p.name}
          {p.biz_no ? ' · ' + bizText(p.biz_no) : ''}
          {p.kind !== '개인' ? ` · ${p.vat}` : ''}
          {p.email ? ' · ' + p.email : ''}
          {p.account ? ` · ${p.bank} ${mask(p.account)} (${p.holder})` : ' · 지급 계좌 미입력'}
        </p>
      ) : (
        <p>아직 입력하지 않았어요. 정산 지급과 세금계산서 발행에 필요합니다. 입력하지 않으면 개인(3.3% 원천징수)으로 계산해요.</p>
      )}
      {action(p ? '정보 수정' : '정보 입력', 'taxProfile', { ...(p || {}), ...base }, profileFields(p || {}))}
    </section>
  )
}

const offsetDone = (s: Row) => (s.lines || []).some((l: Row) => l.offset)
const kstTime = (t?: string) => (t ? new Date(new Date(t.replace(' ', 'T') + 'Z').getTime() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : '')

function StatementBody({ s, admin, action, setup }: { s: Row; admin: boolean; action: Kit['action']; setup: Row }) {
  const p = s.profile
  const business = s.direction === '청구' || (p ? p.kind !== '개인' : false)
  if (s.direction === '입금') {
    const account = setup.repayAccount
    return (
      <>
        <table className="taxLines">
          <tbody>
            {(s.lines || []).map((l: Row, i: number) => (
              <tr key={i} className={l.reference ? 'reference' : ''}>
                <td>{l.label}</td>
                <td>{l.detail}</td>
                <td>{won(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="feeTotals">
          <span>돌려받을 금액 {won(-s.gross)}</span>
          {s.vat ? <span>부가세 {won(-s.vat)}</span> : null}
          {s.income_tax ? <span>이미 뗀 원천세 {won(-(s.income_tax + s.local_tax))} 제외</span> : null}
          {(s.lines || []).some((l: Row) => l.offset) && <span>정산금에서 상계 {won((s.lines || []).filter((l: Row) => l.offset).reduce((a: number, l: Row) => a + l.amount, 0))}</span>}
          <span>
            <strong>
              {s.status === '입금 완료'
                ? offsetDone(s) && !s.net ? '정산금 상계로 완료' : '입금 완료 ' + won(s.net)
                : (offsetDone(s) ? '남은 입금 요청액 ' : '입금 요청액 ') + won(s.net)}
            </strong>
          </span>
          {s.due && <span>입금 기한 {kstTime(s.due)}</span>}
        </div>
        <p>
          {s.draft ? '확정 전 계산입니다. ' : ''}정산을 확정한 뒤 환불·반품이 생겨 이미 지급한 금액을 돌려받아야 하는데, 차감할 다음 지급액이 없어 입금을 요청합니다. 기한까지 입금하지 않으면 다음 정산금을 지급할 때 자동으로 뺍니다.
          {business ? ' 사업자는 줄어든 금액만큼 마이너스(-) 수정세금계산서를 TikTok똑해에 발행해 주세요.' : ' 지급할 때 뗀 원천세(3.3%)를 빼고 실제로 받은 금액만 요청합니다.'}
          {account ? ` 입금 계좌: ${account.bank} ${account.account} (${account.holder}).` : ' 입금 계좌는 TikTok똑해 상담팀에 문의해 주세요.'}
          {s.depositor ? ` · 입금자명 ${s.depositor}` : ''}
          {s.paid ? ` · 입금 확인 ${databaseDay(s.paid)}` : ''}
          {s.memo ? ' · ' + s.memo : ''}
        </p>
        <div className="rowActions">
          {admin && s.draft && action('확정하고 입금 요청', 'statementConfirm', { month: s.month, uid: s.uid, force: true })}
          {s.status === '입금 요청' && action('입금했어요', 'statementDeposit', { id: s.id }, [['depositor', '입금자명']])}
          {admin && ['입금 요청', '입금 확인 중'].includes(s.status) && action('입금 확인', 'statementReceived', { id: s.id }, [['memo', '확인 메모 (선택)']])}
          {admin && business && action(s.invoice ? '세금계산서 기록 수정' : '수정세금계산서 수취 기록', 'statementInvoice', { id: s.id, invoice_no: s.invoice_no }, [['invoice_no', '승인번호']])}
          {admin && s.status === '입금 요청' && !s.invoice && action('확정 되돌리기', 'statementReopen', { id: s.id })}
        </div>
      </>
    )
  }
  return (
    <>
      <table className="taxLines">
        <tbody>
          {(s.lines || []).map((l: Row, i: number) => (
            <tr key={i} className={l.reference ? 'reference' : ''}>
              <td>{l.label}</td>
              <td>{l.detail}</td>
              <td>{won(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="feeTotals">
        <span>{s.direction === '청구' ? (s.gross < 0 ? '줄어든 공급가액' : '고정비 공급가액') : '지급 대상 금액 (부가세 별도)'} {won(s.gross)}</span>
        {business ? (
          <>
            <span>공급가액 {won(s.supply)}</span>
            <span>세액 {won(s.vat)}</span>
          </>
        ) : (
          <>
            <span>소득세 3% {won(s.income_tax)}</span>
            <span>지방소득세 {won(s.local_tax)}</span>
          </>
        )}
        <span>
          <strong>{s.direction === '청구' ? (s.net < 0 ? '감액 합계(부가세 포함) ' : '합계(부가세 포함) ') + won(s.net) : '실지급액 ' + won(s.net)}</strong>
        </span>
        {s.reference > 0 && <span>TikTok 직접 지급(참고) {won(s.reference)}</span>}
        {(s.lines || []).some((l: Row) => l.offset) && <span>환수 상계 {won((s.lines || []).filter((l: Row) => l.offset).reduce((a: number, l: Row) => a + l.amount, 0))}</span>}
        {s.pendingOffset > 0 && <span>지급할 때 기한 지난 환수 {won(Math.min(s.pendingOffset, s.net))} 상계 예정</span>}
      </div>
      <p>
        {s.direction === '청구' && s.gross < 0
          ? '지난달에 확정한 고정비가 확정 뒤 환불로 줄어든 내역입니다. 환불은 이미 처리되었고 추가로 결제할 금액은 없어요. TikTok똑해가 환불일 기준 마이너스(-) 수정세금계산서를 발행합니다.'
          : s.direction === '청구'
          ? '결제 완료된 고정비(환불 차감)가 공급가액이고, 결제 때 받은 부가세와 함께 TikTok똑해가 세금계산서를 발행합니다.'
          : business
            ? '사업자 수취인은 원천징수 없이 지급 대상 금액에 부가세를 더해 지급하고, 수취인이 TikTok똑해에 세금계산서를 발행합니다.'
            : '개인 수취인은 사업소득 3%와 지방소득세 0.3%를 떼고 지급하며, TikTok똑해가 원천징수 신고를 합니다.'}
        {s.invoice ? ` · 세금계산서 ${s.invoice} (${s.invoice_no})` : ''}
        {s.paid ? ` · 지급 ${databaseDay(s.paid)}` : ''}
        {s.memo ? ' · ' + s.memo : ''}
      </p>
      {admin && s.needsProfile && <p className="hint">사업자·지급 정보가 없어 확정할 수 없어요. MCN·에이전시는 사업자 정보를 받은 뒤 확정해 주세요(정보 입력 요청 알림이 갑니다).</p>}
      {admin && !s.draft && s.direction === '지급' && s.status === '확정' && !s.payeeReady && <p className="hint">지급 계좌를 관리자가 확인해야 지급 완료로 바꿀 수 있어요.</p>}
      {admin && (
        <div className="rowActions">
          {s.draft && (s.gross > 0 || (s.gross < 0 && s.lines?.some((l: Row) => l.adjust))) &&
            action('이 명세서 확정', 'statementConfirm', { month: s.month, uid: s.uid, force: true })}
          {!s.draft && s.direction === '지급' && s.status === '확정' && action('지급 완료', 'statementPaid', { id: s.id }, [['memo', '지급 메모 (선택, 예: 이체일·거래번호)']])}
          {!s.draft && business && action(s.invoice ? '세금계산서 기록 수정' : s.direction === '청구' ? '세금계산서 발행 기록' : '세금계산서 수취 기록', 'statementInvoice', { id: s.id, invoice_no: s.invoice_no }, [['invoice_no', s.invoice ? '승인번호 (선택, 비우면 기록 취소)' : '승인번호']])}
          {!s.draft && s.status === '확정' && !s.invoice && action('확정 되돌리기', 'statementReopen', { id: s.id })}
          {s.draft && !p && action('정보 입력 요청 알림', 'taxRemind', { uid: s.uid })}
        </div>
      )}
    </>
  )
}

export function Tax({ u, data, action, List, notify }: Kit) {
  const admin = u.role === 'admin'
  const [tab, pick] = useState<'list' | 'profiles' | 'export'>('list')
  const months: string[] = data.taxMonths || [thisMonth()]
  const [month, choose] = useState(months[0])
  const setup = data.taxSetup || {}
  const all: Row[] = (data.statements || []).map((s: Row) => ({ ...s, profile: s.profile ?? (s.draft ? data.taxProfiles?.find((p: Row) => p.uid === s.uid) || (s.uid === u.id ? data.taxProfile : null) : null) }))
  const list = admin ? all.filter((s) => s.month === month) : all
  const confirmed = all.filter((s) => s.month === month && !s.draft)
  const drafts = all.filter((s) => s.month === month && s.draft && (s.gross > 0 || (s.gross < 0 && s.lines?.some((l: Row) => l.adjust))))
  const company = setup.company
  const hometax = (rows: Row[], issue: boolean) => {
    const head = ['종류(01 일반)', '작성일자', '공급자 등록번호', '공급자 종사업장번호', '공급자 상호', '공급자 성명', '공급자 사업장주소', '공급자 업태', '공급자 종목', '공급자 이메일',
      '공급받는자 등록번호', '공급받는자 종사업장번호', '공급받는자 상호', '공급받는자 성명', '공급받는자 사업장주소', '공급받는자 업태', '공급받는자 종목', '공급받는자 이메일1', '공급받는자 이메일2',
      '공급가액', '세액', '비고', '일자1', '품목1', '규격1', '수량1', '단가1', '공급가액1', '세액1', '품목비고1', '영수(01)/청구(02)']
    const party = (p: Row | null) => [p?.biz_no || '', '', p?.name || '', p?.rep || '', p?.address || '', p?.biz_type || '', p?.biz_item || '']
    // 확정 뒤 줄어든 금액(조정 줄)은 한 장에 합치지 않고, 줄어든 날짜로 마이너스(-) 수정세금계산서를 따로 만듭니다(부가가치세법 시행령 제70조).
    const body = rows.flatMap((s) => {
      const from = issue ? company : s.profile
      const to = issue ? s.profile : company
      const lines: Row[] = s.lines || []
      const vatOf = (amount: number, l?: Row) =>
        s.direction === '청구' ? (l ? l.vat || 0 : 0) : s.profile?.vat === '면세' ? 0 : Math.round(amount / 10)
      const own = lines.filter((l) => !l.adjust && !l.reference && !l.offset)
      const supply = own.reduce((a, l) => a + l.amount, 0)
      const vat = s.direction === '청구' ? own.reduce((a, l) => a + (l.vat || 0), 0) : vatOf(supply)
      const item = issue ? `라이브 방송 고정비 (${s.month})` : `크리에이터 정산 (${s.month})`
      const row = (day: string, amount: number, tax: number, note: string, name: string) =>
        ['01', day, ...party(from), from?.email || '', ...party(to), to?.email || '', '', amount, tax, note, day.slice(6), name, '', 1, amount, amount, tax, '', '02']
      const out = supply ? [row(lastDay(s.month), supply, vat, `${s.month} ${s.name}`, item)] : []
      // 늘어난 조정(늦게 확정된 수수료)은 이번 달 공급분과 같이 다루고, 줄어든 조정만 수정세금계산서로 뺍니다.
      for (const l of lines.filter((l) => l.adjust && l.amount > 0)) out.push(row(lastDay(s.month), l.amount, vatOf(l.amount, l), `${s.month} ${s.name} · ${l.adjust} 조정`, item))
      for (const l of lines.filter((l) => l.adjust && l.amount < 0)) {
        const day = (l.when || lastDay(s.month)).replaceAll('-', '')
        out.push(row(day, l.amount, vatOf(l.amount, l), `수정세금계산서(공급가액 감소) · 당초 작성일 ${lastDay(l.adjust)}`, `${item} 감액`))
      }
      return out
    })
    return [head, ...body]
  }
  const exports = [
    {
      title: '브랜드 세금계산서 (TikTok똑해 발행)',
      note: '결제 완료된 고정비. 확정 뒤 환불된 금액은 환불일을 작성일로 한 마이너스(-) 수정세금계산서 줄로 함께 들어가니, 환불 다음 달 10일까지 일괄 발행해 주세요. 홈택스 전자세금계산서 일괄 발행 양식의 주요 항목 순서로 정리했어요.',
      rows: confirmed.filter((s) => s.direction === '청구'),
      file: `홈택스_발행_${month}.csv`,
      make: (r: Row[]) => hometax(r, true),
    },
    {
      title: '사업자 수취인 세금계산서 (받을 목록)',
      note: '사업자 크리에이터·에이전시가 TikTok똑해에 발행할 내역. 확정 뒤 줄어든 금액은 마이너스(-) 수정세금계산서 줄로 따로 들어갑니다. 역발행 요청에도 씁니다.',
      rows: confirmed.filter((s) => ['지급', '입금'].includes(s.direction) && s.profile && s.profile.kind !== '개인'),
      file: `세금계산서_수취_${month}.csv`,
      make: (r: Row[]) => hometax(r, false),
    },
    {
      title: '원천징수 신고 자료 (개인 수취인)',
      note: `사업소득 간이지급명세서·원천세 신고용. 업종코드 ${setup.rates?.industry || '940306'}(1인 미디어 창작자). 주민등록번호는 신고할 때 입력해 주세요. 확정 뒤 차감·환수분을 원천세 신고에 어떻게 반영할지는 세무사 확인이 필요합니다(차감 줄은 '정산 조정' 열에 표시).`,
      rows: confirmed.filter((s) => ['지급', '입금'].includes(s.direction) && (!s.profile || s.profile.kind === '개인')),
      file: `원천징수_${month}.csv`,
      make: (r: Row[]) => [
        ['귀속연월', '지급연월', '성명', '생년월일', '업종코드', '지급액', '세율(%)', '소득세', '지방소득세', '실지급액', '은행', '계좌번호', '예금주', '지급 상태', '정산 조정'],
        ...r.map((s) => [s.month, s.paid ? databaseDay(s.paid).slice(0, 7) : '', s.profile?.name || s.name, s.profile?.birth || '', setup.rates?.industry || '940306', s.direction === '입금' ? 0 : s.gross, setup.rates?.income || 3, s.income_tax, s.local_tax, s.direction === '입금' ? -s.net : s.net,
          s.profile?.bank || '', s.profile?.account || '', s.profile?.holder || '', s.status,
          (s.lines || []).filter((l: Row) => l.adjust).reduce((a: number, l: Row) => a + l.amount, 0)]),
      ],
    },
  ]
  return (
    <>
      <p className="hint">
        {admin
          ? 'TikTok똑해가 지급·청구하는 금액을 월별 명세서로 만듭니다. 확정하면 금액이 고정되고 수취인에게 알림이 가요. 개인은 3.3% 원천징수, 사업자는 세금계산서로 처리합니다.'
          : 'TikTok똑해가 지급하는 정산금(고정비 방송 정산, 별도 계약 커미션' + (u.role === 'agency' ? ', 관리 수수료' : '') + ')과 세금 내역입니다. TikTok이 직접 지급하는 커미션은 참고로만 표시해요.'}
        {u.role === 'brand' && ' 브랜드는 결제한 고정비에 대한 세금계산서 내역을 봅니다.'}
      </p>
      {admin && (
        <div className="boardTools">
          <div className="roomOptions">
            {(['list', 'profiles', 'export'] as const).map((k) => (
              <button key={k} aria-pressed={tab === k} onClick={() => pick(k)}>
                {{ list: '정산 명세서', profiles: '사업자 정보', export: '신고·발행 자료' }[k]}
              </button>
            ))}
          </div>
          {tab !== 'profiles' && (months.length > 4 ?
            <Picker label="정산 월" options={months} value={month} onChange={choose} className="compact" /> :
            <div className="roomOptions">
              {months.map((m) => (
                <button key={m} aria-pressed={m === month} onClick={() => choose(m)}>
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {(!admin || tab === 'profiles') && <ProfileCard p={data.taxProfile} action={action} />}
      {admin && tab === 'profiles' && (
        <>
          {!company && <p className="hint">TikTok똑해(공급자) 사업자 정보가 없습니다. 위에서 구분을 법인 또는 개인사업자로 입력하면 홈택스 자료의 공급자 칸에 들어가요.</p>}
          <List
            data={(data.taxProfiles || []).filter((p: Row) => p.uid !== u.id).map((p: Row) => ({ ...p, id: p.uid, status: p.verified ? '확인' : '확인 전' }))}
            render={(p) => (
              <>
                <strong>{p.userName}</strong>
                <span>{p.kind} · {p.name}</span>
                <Badge s={p.status} />
                <span>{p.biz_no ? bizText(p.biz_no) : p.birth || '생년월일 미입력'} · 갱신 {p.updated?.slice(0, 10)}</span>
              </>
            )}
            details={(p) => (
              <>
                <p>
                  {p.rep && `대표 ${p.rep} · `}
                  {p.address} {p.biz_type && `· ${p.biz_type}/${p.biz_item}`} {p.email && `· ${p.email}`} · {p.vat}
                </p>
                <p>{p.account ? `${p.bank} ${p.account} (${p.holder})` : '지급 계좌 미입력'}</p>
                <div className="rowActions">
                  {action(p.verified ? '확인 취소' : '확인 완료', 'taxVerify', { uid: p.uid, verified: !p.verified })}
                  {action('대신 수정', 'taxProfile', { ...p, uid: p.uid }, profileFields(p))}
                </div>
              </>
            )}
          />
        </>
      )}
      {(!admin || tab === 'list') && (
        <>
          {admin && (
            <div className="feeTotals">
              <span>확정 {confirmed.length}건</span>
              <span>확정 전 {drafts.length}건</span>
              <span>지급 예정 {won(confirmed.filter((s) => s.direction === '지급' && s.status === '확정').reduce((a, s) => a + s.net, 0))}</span>
              <span>원천징수 {won(confirmed.reduce((a, s) => a + (s.income_tax || 0) + (s.local_tax || 0), 0))}</span>
              {confirmed.some((s) => s.direction === '입금') && <span>환수 입금 대기 {won(confirmed.filter((s) => s.direction === '입금' && s.status !== '입금 완료').reduce((a, s) => a + s.net, 0))}</span>}
              {drafts.length > 0 && action(month >= thisMonth() ? '이 달 모두 확정 (월 마감 전)' : '이 달 모두 확정', 'statementConfirm', { month, force: true })}
            </div>
          )}
          <List
            data={list.map((s) => ({ ...s, status: s.status }))}
            render={(s) => (
              <>
                <strong>{admin ? s.name : s.month}</strong>
                <span>{s.direction === '입금' ? '환수 입금 요청' : admin ? `${s.direction === '청구' ? '브랜드 청구' : s.role === 'agency' ? '에이전시 지급' : '크리에이터 지급'}` : s.direction === '청구' ? '세금계산서 발행 내역' : '정산 명세서'}</span>
                <Badge s={s.status} />
                <span>{s.direction === '입금' ? (s.draft ? '입금 요청 예정 ' : '입금 요청 ') + won(s.net) + (s.due && s.status === '입금 요청' ? ' · 기한 ' + kstTime(s.due) : '') : s.direction === '청구' ? (s.net < 0 ? '환불 감액 ' : '청구 ') + won(s.net) : '실지급 ' + won(s.net)}{s.gross === 0 && s.reference ? ' · 참고 금액만 있음' : ''}</span>
              </>
            )}
            details={(s) => <StatementBody s={s} admin={admin} action={action} setup={setup} />}
          />
        </>
      )}
      {admin && tab === 'export' && (
        <>
          <p className="hint">
            확정된 명세서만 들어갑니다{drafts.length ? ` (확정 전 ${drafts.length}건은 빠져요)` : ''}. 내려받은 CSV를 엑셀로 열어 홈택스 양식에 붙여 넣거나 세무 대리인에게 전달하세요.
            {setup.invoiceReady ? ' 발행 대행사 키가 등록되었습니다.' : ''} 자동 발행은 준비 중입니다. 발행 후 명세서에 승인번호를 기록해 주세요.
          </p>
          {exports.map((x) => (
            <section key={x.title} className="taxExport">
              <h3>{x.title}</h3>
              <p>
                {x.note} · {x.rows.length}건
              </p>
              <button
                className="btn"
                disabled={!x.rows.length}
                onClick={() => {
                  download(x.file, x.make(x.rows))
                  notify(x.file + ' 파일을 내려받았습니다.')
                }}
              >
                <Download size={16} /> CSV 내려받기
              </button>
            </section>
          ))}
        </>
      )}
    </>
  )
}
