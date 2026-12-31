import { useState } from 'react'
import type { Row } from './catalog'
import { databaseDay } from './adminStats'
import { api, errorText } from './shared'
import { Badge, type Kit } from './partner'
import { Recommend } from './growth'

export function MatchDesk(kit: Kit) {
  const { u, data, List, action, notify } = kit
  const [selected, select] = useState<number>()
  const [candidates, show] = useState<Row[]>()
  const [loading, wait] = useState(false)
  const admin = u.role === 'admin',
    seller = u.role === 'creator'
  const ask = (product: number, creator: number) => {
    if (data.matches.some((m: Row) => m.product === product && m.creator === creator && m.status === '검토 대기'))
      return <Badge s="검토 대기" />
    if (data.campaigns.some((c: Row) => c.product === product && c.creator === creator)) return <Badge s="제휴 연결" />
    return action('제휴 요청', 'matchRequest', { product, creator }, [['note', '관리자에게 보낼 요청 내용 (선택)', 'textarea']])
  }
  const load = async (id: number) => {
    select(id)
    wait(true)
    show(undefined)
    try {
      show((await api('action/matchCandidates', { product: id })).list)
    } catch (e) {
      notify(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      {admin ? (
        <>
          <p className="hint">요청을 승인하면 지정 제휴를 제안합니다. 셀러 수락과 Shop 확인은 별도로 진행합니다.</p>
          {!data.focus && <Recommend {...kit} />}
        </>
      ) : (
        <>
          <p className="hint">
            {seller
              ? '내 활동 분야와 일치하는 공개 상품을 먼저 표시합니다.'
              : u.role === 'agency'
                ? '공개 상품을 선택하면 소속 셀러 중 추천 후보를 확인할 수 있습니다.'
                : '자사 상품을 선택하면 쇼룸 공개 셀러 중 추천 후보를 확인할 수 있습니다.'}{' '}
            관리자가 검토한 뒤 셀러에게 지정 제휴를 제안합니다.
          </p>
          <section className="partnerSection">
            <h3>{seller ? '제휴 가능한 상품' : '상품별 추천 셀러'}</h3>
            <List
              data={data.matchProducts}
              tag=""
              render={(p) => (
                <>
                  <strong>{p.name}</strong>
                  <span>{p.category || '기타'}</span>
                  {p.matched && <mark>내 분야</mark>}
                </>
              )}
              details={(p) =>
                seller ? (
                  ask(p.id, u.id)
                ) : (
                  <>
                    <button disabled={loading} onClick={() => load(p.id)}>
                      추천 셀러 보기
                    </button>
                    {selected === p.id &&
                      candidates &&
                      (candidates.length ? (
                        candidates.map((c, i) => (
                          <div className="opsEvent" key={c.id}>
                            <div>
                              {i + 1}. {c.name}
                              {c.matched ? ' · 분야 일치' : ''}
                            </div>
                            {ask(p.id, c.id)}
                          </div>
                        ))
                      ) : (
                        <p>새로 제안할 수 있는 셀러가 없습니다.</p>
                      ))}
                  </>
                )
              }
            />
          </section>
        </>
      )}
      <h3>제휴 요청 내역</h3>
      <List
        data={data.matches}
        render={(x) => (
          <>
            <strong>{x.name}</strong>
            <span>{x.person}</span>
            <Badge s={x.status} />
            <span>
              {admin ? x.requester + ' · ' : ''}
              {databaseDay(x.created)}
            </span>
          </>
        )}
        details={(x) => (
          <>
            <p>
              요청자 {x.requester} · {x.note || '추가 요청 없음'}
            </p>
            {x.reply && <p>검토 의견 · {x.reply}</p>}
            {x.status === '검토 대기' &&
              (admin ? (
                <div className="rowActions">
                  {action('승인 후 제안', 'matchReview', { id: x.id, status: '제안 완료' }, [
                    ['reply', '검토 의견 (선택)'],
                  ])}
                  {action('요청 반려', 'matchReview', { id: x.id, status: '반려' }, [['reply', '반려 사유']])}
                </div>
              ) : (
                action('요청 취소', 'matchCancel', { id: x.id })
              ))}
            {x.status === '제안 완료' && <a href="#offers">지정 제휴 보기</a>}
          </>
        )}
      />
    </>
  )
}
