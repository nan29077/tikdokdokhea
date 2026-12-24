// 라이브·숏폼 메뉴의 월별 방송 달력. 날짜를 누르면 그날의 편성을 아래에 보여 줍니다(시각은 한국 시간).
import { useState } from 'react'
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Row } from './catalog'
import { saveFile } from './csv'
import { liveCalendar } from './ics'
import './live-calendar.css'

const kst = () => new Date(Date.now() + 9 * 3600000).toISOString()
const move = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
}
const at = (x: Row) => String(x.at).replace('T', ' ')
const tone = (s: string) =>
  s === '방송 중' ? 'on' : s === '방송 예정' ? 'plan' : ['승인 대기', '정리 필요', '반려', '청구 취소'].includes(s) ? 'wait' : 'done'

export function LiveCalendar({ lives, notify }: { lives: Row[]; notify: (m: string) => void }) {
  const today = kst().slice(0, 10)
  const [month, go] = useState(today.slice(0, 7))
  const [day, pick] = useState(today)
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const byDay: Record<string, Row[]> = {}
  for (const x of [...lives].sort((a, b) => at(a).localeCompare(at(b)))) (byDay[at(x).slice(0, 10)] ||= []).push(x)
  const turn = (next: string) => {
    go(next)
    pick(next === today.slice(0, 7) ? today : next + '-01')
  }
  const upcoming = lives.filter((x) => ['방송 예정', '승인 대기'].includes(x.state) && at(x).slice(0, 16) >= kst().slice(0, 16).replace('T', ' '))
  const chosen = byDay[day] || []
  return (
    <section className="liveCalendar" aria-label="방송 달력">
      <div className="calendarHead">
        <button aria-label="이전 달" onClick={() => turn(move(month, -1))}><ChevronLeft size={18} /></button>
        <h3 aria-live="polite">{y}년 {m}월</h3>
        <button aria-label="다음 달" onClick={() => turn(move(month, 1))}><ChevronRight size={18} /></button>
        <button onClick={() => turn(today.slice(0, 7))}>오늘</button>
        <button
          className="calendarSave"
          disabled={!upcoming.length}
          onClick={() => {
            saveFile('live-schedule.ics', liveCalendar(upcoming), 'text/calendar;charset=utf-8')
            notify('캘린더 파일을 내려받았습니다. 열면 휴대폰이나 PC 캘린더에 추가할 수 있어요.')
          }}
        >
          <CalendarPlus size={16} /> 내 캘린더에 추가 ({upcoming.length})
        </button>
      </div>
      <div className="calendarGrid">
        {['일', '월', '화', '수', '목', '금', '토'].map((d) => <b key={d}>{d}</b>)}
        {Array.from({ length: first }, (_, i) => <i key={'e' + i} />)}
        {Array.from({ length: count }, (_, i) => {
          const date = month + '-' + String(i + 1).padStart(2, '0')
          const list = byDay[date] || []
          return (
            <button
              key={date}
              className={date === today ? 'today' : ''}
              aria-pressed={date === day}
              aria-label={`${m}월 ${i + 1}일, 편성 ${list.length}건`}
              onClick={() => pick(date)}
            >
              <span>{i + 1}</span>
              {list.slice(0, 2).map((x) => <em key={x.id} className={tone(x.state)}>{at(x).slice(11, 16)} {x.title}</em>)}
              {list.length > 0 && <small className={list.length > 2 ? 'more' : ''}>{list.length > 2 ? '+' + (list.length - 2) : ''}<u className={tone(list[0].state)}>{list.length}</u></small>}
            </button>
          )
        })}
      </div>
      <div className="calendarDay">
        <h4>{Number(day.slice(5, 7))}월 {Number(day.slice(8))}일 편성 {chosen.length}건</h4>
        {chosen.map((x) => (
          <p key={x.id}>
            <time>{at(x).slice(11, 16)}</time>
            <strong>{x.title}</strong>
            <span>{x.person}</span>
            <mark className={tone(x.state)}>{x.state}{x.visible ? '' : ' · 비공개'}</mark>
          </p>
        ))}
        {!chosen.length && <p className="noData">이 날짜에는 편성이 없습니다.</p>}
      </div>
    </section>
  )
}
