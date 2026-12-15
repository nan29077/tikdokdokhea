// 메인 사이트 공개 순위(이달의 크리에이터 TOP 10)와 쇼룸 프로필 배지. 금액은 보내지도 보이지도 않습니다.
import { useState } from 'react'
import { avatar } from './shared'
import './ranking.css'
import type { PublicData } from './catalog'
const monthLabel = (m: string) => (m ? Number(m.slice(5)) + '월' : '')
/** 메인 사이트 공개 순위(TOP 10, 금액 없음) */
export function PublicRanking({ d }: { d: PublicData }) {
  const r = d.ranking
  const [tab, choose] = useState<'sales' | 'live' | 'rookie'>('sales')
  if (!r) return <p>순위를 준비 중입니다.</p>
  const list = r[tab]
  return (
    <div className="publicRanking">
      <p>{monthLabel(r.month)} TikTok똑해 크리에이터 TOP 10</p>
      <div className="roomOptions">
        {(
          [
            ['sales', '판매'],
            ['live', '라이브'],
            ['rookie', '신인'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => choose(k)}>
            {label}
          </button>
        ))}
      </div>
      <ol>
        {list.map((x) => (
          <li key={x.id}>
            <b>{x.rank}</b>
            <img src={avatar(x)} alt="" />
            <span>{x.name}</span>
            {x.handle && (
              <a href={'https://www.tiktok.com/@' + x.handle} target="_blank" rel="noreferrer">
                @{x.handle}
              </a>
            )}
          </li>
        ))}
      </ol>
      {!list.length && <p>이번 달 순위를 집계하고 있어요.</p>}
    </div>
  )
}
/** 쇼룸 프로필 배지: 이달 판매 순위 TOP 10 */
export function rankBadge(d: PublicData, creatorId: number) {
  const hit = d.ranking?.sales.find((x) => x.id === creatorId)
  return hit ? `${monthLabel(d.ranking!.month)} 판매 ${hit.rank}위` : ''
}

