// 수수료 관리: 관리자는 수수료 종류별 기본값(일괄)과 브랜드·에이전시·셀러별 개별 값을, 에이전시는 소속 셀러의
// 관리 수수료를 일괄·개별로 정합니다. 개별 지정이 일괄 기본값보다 먼저 적용됩니다. 환불 규칙과 카드 결제사도 여기서 바꿉니다.
import { CreditCard, Percent, RotateCcw } from 'lucide-react'
import { Badge, type Kit } from './partner'
import type { Row } from './catalog'

type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
const roleName: Record<string, string> = { brand: '브랜드', agency: '에이전시', creator: '셀러' }
const order =
  '적용 순서: 관리자가 셀러에게 지정 → 에이전시가 소속 셀러에게 지정 → 에이전시 일괄 → 관리자가 에이전시에 지정 → 관리자가 브랜드에 지정 → 관리자 일괄 기본값.'

export function FeeSettings({ u, data, action, List }: Kit) {
  const admin = u.role === 'admin'
  const f = data.feeAdmin
  if (!f) return <p className="hint">수수료 관리 권한이 없습니다.</p>
  const kinds: Row[] = f.kinds
  const rules: Row[] = f.rules
  const people: Row[] = f.people
  const kindOf = (key: string) => kinds.find((k) => k.key === key)
  // 일괄 기본값: 관리자는 전체 기본값, 에이전시는 내 소속 셀러 전체
  const baseRule = (k: Row) => rules.find((r) => r.kind === k.key && (admin ? r.scope === 'global' : r.target === 0))
  const singles = rules.filter((r) => r.target !== 0)
  const targetOptions = (k?: Row): Options =>
    people
      .filter((p) => (admin ? !k || k.targets.includes(p.role) : p.role === 'creator'))
      .map((p): [number, string] => [p.id, `${p.name} · ${roleName[p.role] || p.role}`])
  const singleFields = (r: Row = {}): Field[] => [
    ['kind', '수수료 종류', kinds.map((k): [string, string] => [k.key, k.label]), r.kind ?? kinds[0]?.key],
    ['target', admin ? '대상 (브랜드·에이전시·셀러)' : '소속 셀러', targetOptions(), r.target],
    ['rate', '수수료율 %', 'number', r.value ?? ''],
    ['memo', '메모 (선택)', 'text', r.memo ?? ''],
  ]
  const refund = f.refund
  return (
    <>
      <p className="hint">
        {admin
          ? '모든 수수료는 종류별 기본값이 일괄 적용되고, 브랜드·에이전시·셀러별로 따로 정한 값이 있으면 그 값이 먼저 적용됩니다. 바꾼 비율은 이후 생기는 주문과 청구부터 반영되고, 이미 기록된 건은 그대로입니다. '
          : '소속 셀러 전체에 관리 수수료를 일괄로 정하고, 셀러마다 따로 정할 수도 있습니다. 따로 정한 값이 먼저 적용됩니다. 소속 계약이 있는 셀러는 계약 비율이 우선이고, 이 값은 새 계약 요청의 기본값이 됩니다. '}
        {order}
      </p>

      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>
              <Percent size={18} /> {admin ? '종류별 기본값 (일괄 적용)' : '소속 셀러 전체 (일괄 적용)'}
            </h3>
          </div>
        </div>
        <List
          data={kinds.map((k) => ({ ...k, id: k.key, rule: baseRule(k) }))}
          tag=""
          render={(k) => (
            <>
              <strong>{k.label}</strong>
              <span>{k.rule ? k.rule.value + '%' : admin ? k.def + '%' : `관리자 값 ${data.feeMine?.[k.key]?.value ?? k.def}%`}</span>
              <Badge s={k.rule ? (admin ? '변경됨' : '일괄 적용') : admin ? '기본값' : '관리자 값'} />
              <span>{k.help}</span>
            </>
          )}
          details={(k) => (
            <div className="rowActions">
              {action(admin ? '기본값 수정' : '일괄 수수료 정하기', 'feeRule', { kind: k.key, target: 0 }, [
                ['rate', `${k.label} % (${k.min}~${k.max})`, 'number', k.rule?.value ?? (admin ? k.def : '')],
                ['memo', '메모 (선택)', 'text', k.rule?.memo ?? ''],
              ])}
              {k.rule && action(admin ? `처음 값(${k.def}%)으로 되돌리기` : '일괄 값 지우기', 'feeRuleRemove', { id: k.rule.id })}
            </div>
          )}
        />
      </section>

      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>{admin ? '브랜드·에이전시·셀러 개별 지정' : '셀러별 개별 지정'}</h3>
            <p>개별로 정한 값이 일괄 기본값보다 먼저 적용됩니다. 지우면 다시 기본값을 따릅니다.</p>
          </div>
          {action('개별 지정 추가', 'feeRule', {}, singleFields())}
        </div>
        <List
          data={singles.map((r) => ({ ...r, status: r.scope === 'agency' ? '에이전시 지정' : '관리자 지정' }))}
          render={(r) => (
            <>
              <strong>{r.targetName}</strong>
              <span>{kindOf(r.kind)?.label || r.kind}</span>
              <Badge s={r.status} />
              <span>
                {r.value}% · {roleName[r.targetRole] || ''}
                {admin && r.scope === 'agency' ? ' · ' + r.ownerName : ''}
              </span>
            </>
          )}
          details={(r) => (
            <>
              {r.memo && <p>{r.memo}</p>}
              <div className="rowActions">
                {(admin ? r.scope !== 'agency' : true) &&
                  action('수정', 'feeRule', { kind: r.kind, target: r.target }, [
                    ['rate', '수수료율 %', 'number', r.value],
                    ['memo', '메모 (선택)', 'text', r.memo],
                  ])}
                {action('삭제', 'feeRuleRemove', { id: r.id })}
              </div>
            </>
          )}
        />
      </section>

      <section className="partnerSection">
        <div className="sectionHead">
          <div>
            <h3>대상별 적용 현황</h3>
            <p>지금 적용되는 비율과 그 비율이 어디서 왔는지 보여 줍니다.</p>
          </div>
        </div>
        <List
          data={people.map((p) => ({ ...p, status: roleName[p.role] || p.role }))}
          render={(p) => (
            <>
              <strong>{p.name}</strong>
              <span>
                개별 {Object.values(p.fees as Record<string, Row>).filter((v) => !['관리자 일괄', '기본값'].includes(v.source)).length}건
              </span>
              <Badge s={roleName[p.role] || p.role} />
              <span>
                {Object.entries(p.fees as Record<string, Row>)
                  .map(([k, v]) => `${kindOf(k)?.label || k} ${v.value}%`)
                  .join(' · ')}
              </span>
            </>
          )}
          details={(p) => (
            <ul>
              {Object.entries(p.fees as Record<string, Row>).map(([k, v]) => (
                <li key={k}>
                  {kindOf(k)?.label || k}: {v.value}% ({v.source})
                </li>
              ))}
            </ul>
          )}
        />
      </section>

      {admin && refund && (
        <section className="partnerSection">
          <div className="sectionHead">
            <div>
              <h3>
                <RotateCcw size={18} /> 취소·노쇼 환불 규칙
              </h3>
              <p>고정비 청구를 취소할 때 환불 비율입니다. 바꾸면 이후 취소부터 적용됩니다.</p>
            </div>
            {action('환불 규칙 수정', 'refundRules', {}, [
              ['days1', '브랜드 취소 1구간: 방송 며칠 전까지 (일)', 'number', refund.brandCancel[0].days],
              ['refund1', '1구간 환불 비율 %', 'number', refund.brandCancel[0].refund],
              ['days2', '브랜드 취소 2구간: 방송 며칠 전까지 (일)', 'number', refund.brandCancel[1].days],
              ['refund2', '2구간 환불 비율 %', 'number', refund.brandCancel[1].refund],
              ['refund3', '그 이후(당일) 환불 비율 %', 'number', refund.brandCancel[2].refund],
              ['creatorNoShow', '크리에이터 노쇼·사정 취소 환불 비율 %', 'number', refund.creatorNoShow],
              ['operatorCancel', 'TikTok똑해 사정 취소 환불 비율 %', 'number', refund.operatorCancel],
            ])}
          </div>
          <ul>
            {(f.refundLabels as string[]).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
      )}

      {admin && f.pg && (
        <section className="partnerSection">
          <div className="sectionHead">
            <div>
              <h3>
                <CreditCard size={18} /> 카드 결제사 (PG)
              </h3>
              <p>
                고정비 카드 결제에 쓸 결제사를 고릅니다. 고른 결제사가 준비되지 않으면 준비된 다른 결제사를 쓰고, 모두 준비되지 않으면 계좌 이체만 열립니다.
                지금 사용 중: {f.pg.list.find((p: Row) => p.key === f.pg.active)?.name || '없음 (계좌 이체만)'}
              </p>
            </div>
            {action('사용할 결제사 선택', 'pgSetting', {}, [['pg', '결제사', f.pg.list.map((p: Row): [string, string] => [p.key, p.name]), f.pg.selected]])}
          </div>
          <List
            data={f.pg.list.map((p: Row) => ({ ...p, id: p.key }))}
            tag=""
            render={(p) => (
              <>
                <strong>{p.name}</strong>
                <span>{p.key === f.pg.selected ? '선택됨' : ''}</span>
                <Badge s={!p.built ? '대기' : p.ready ? '연결됨' : '확인 전'} />
                <span>{!p.built ? '가맹 계약 후 연동 규격 적용 필요' : p.ready ? '키 설정 완료' : '키 설정 필요'}</span>
              </>
            )}
            details={(p) => <p>.env 설정: {p.keys}</p>}
          />
        </section>
      )}
    </>
  )
}
