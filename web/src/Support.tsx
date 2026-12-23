import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, ChevronLeft, ChevronRight, Clock3, MessageCircle, Send, X } from 'lucide-react'
import { api, errorText } from './shared'
import type { Row } from './catalog'
import './support.css'

export function useSupport(path: string, polling = true) {
  const [data, set] = useState<Row>(),
    [error, fail] = useState(''),
    [version, bump] = useState(0)
  useEffect(() => {
    let active = true,
      loading = false
    const read = async () => {
      if (!active || loading || document.hidden) return
      loading = true
      try {
        const result = await api(path)
        if (active) {
          set(result)
          fail('')
        }
      } catch (e) {
        if (active) {
          set(undefined)
          fail(errorText(e))
        }
      } finally {
        loading = false
      }
    }
    void read()
    const timer = polling ? setInterval(read, 4000) : undefined
    document.addEventListener('visibilitychange', read)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
    }
  }, [path, version, polling])
  return { data, error, refresh: () => bump((v) => v + 1) }
}
export function Conversation({
  id,
  admin = false,
  changed,
}: {
  id: number
  admin?: boolean
  changed: () => void
}) {
  const path = (admin ? 'support/manage' : 'support') + '/thread/' + id
  const { data, error, refresh } = useSupport(path)
  const [busy, wait] = useState(false),
    [issue, fail] = useState(''),
    [text, write] = useState('')
  const history = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = history.current
    if (el) el.scrollTop = el.scrollHeight
  }, [data?.messages.length])
  const messages: Row[] = data
    ? [{ id: 0, staff: 0, message: data.message, created: data.created }, ...data.messages]
    : []
  return (
    <div className="conversation">
      <div className="ticketMeta">
        상담 #{id} · {data?.status || '불러오는 중'}
      </div>
      <div ref={history} role="log" aria-label="상담 대화" className="chatHistory">
        {messages.map((m) => (
          <div key={m.id} className={!!m.staff === admin ? 'mine' : ''}>
            <small>
              {m.staff ? 'TikTok똑해 상담팀' : admin ? '문의자' : '나'} ·{' '}
              {new Date(m.created.replace(' ', 'T') + 'Z').toLocaleString('ko-KR', {
                month: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Seoul',
              })}
            </small>
            <div>{m.message}</div>
          </div>
        ))}
      </div>
      {(issue || error) && <p role="alert">{issue || error}</p>}
      <form
        className="compose"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || !text.trim()) return
          wait(true)
          fail('')
          try {
            await api(path, { message: text })
            write('')
            refresh()
            changed()
          } catch (e) {
            fail(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        <textarea
          required
          disabled={busy}
          aria-label="메시지"
          maxLength={2500}
          rows={2}
          placeholder={admin ? '답변을 입력하세요' : '추가 문의를 남겨 주세요'}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
        <button
          aria-label={admin ? '답변 보내기' : '메시지 보내기'}
          disabled={busy || !text.trim()}
        >
          <Send size={18} />
        </button>
      </form>
    </div>
  )
}
function FAQ({ items, chat }: { items: Row[]; chat: () => void }) {
  const [search, find] = useState(''),
    [chosen, select] = useState<number>()
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = items
    .map((item) => ({
      item,
      score: words.filter((w) => (item.question + ' ' + item.answer).toLowerCase().includes(w))
        .length,
    }))
    .filter((x) => !words.length || x.score)
    .sort((a, b) => b.score - a.score)
  const active = matches.find((x) => x.item.id === chosen)?.item
  return (
    <div className="faqBot">
      <div className="botSpeech">
        <Bot size={20} />
        어떤 도움이 필요하신가요?
      </div>
      <input
        type="search"
        value={search}
        onChange={(e) => {
          find(e.target.value)
          select(undefined)
        }}
        placeholder="입점, 방송, 배송 등으로 검색"
        aria-label="FAQ 검색"
      />
      {active ? (
        <>
          <strong>{active.question}</strong>
          <div className="botSpeech">{active.answer}</div>
          <button onClick={() => select(undefined)}>다른 질문 보기</button>
        </>
      ) : matches.length ? (
        matches.map(({ item }) => (
          <button key={item.id} onClick={() => select(item.id)}>
            {item.question}
            <ChevronRight size={15} />
          </button>
        ))
      ) : (
        <p>등록된 답변이 없어요. 상담팀에 직접 문의해 주세요.</p>
      )}
      <button className="chatHandoff" onClick={chat}>
        1:1 채팅 상담 <MessageCircle size={16} />
      </button>
    </div>
  )
}
export function Help({
  close,
  form,
  initial = 'menu',
}: {
  close: () => void
  form: (onTicket: (id: number) => void) => ReactNode
  initial?: 'menu' | 'list'
}) {
  const [view, show] = useState<'menu' | 'faq' | 'list' | 'new' | 'thread'>(initial)
  const [id, choose] = useState(0)
  const { data, error, refresh } = useSupport('support', view === 'list')
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    const trigger = document.querySelector('.actions')
    function position() {
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const gap = innerHeight - rect.top + 12
      box.style.bottom = (gap < innerHeight - box.offsetHeight - 12 ? Math.max(16, gap) : 14) + 'px'
      box.style.right = Math.max(12, innerWidth - rect.right) + 'px'
    }
    box.showModal()
    const watcher = new ResizeObserver(position)
    watcher.observe(box)
    position()
    window.addEventListener('resize', position)
    return () => {
      watcher.disconnect()
      window.removeEventListener('resize', position)
      box.close()
    }
  }, [])
  function enter(ticket: number) {
    choose(ticket)
    show('thread')
    refresh()
  }
  const list: Row[] = data?.tickets || []
  const start = () => show(list.length ? 'list' : 'new')
  const title = {
    menu: '문의하기',
    faq: '챗봇 FAQ',
    list: '1:1 채팅 상담',
    new: '새 문의',
    thread: '1:1 채팅 상담',
  }[view]
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'helpBox ' + (view === 'menu' ? 'compact' : '')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="supportInner">
        <div className="helpTitle">
          {view !== 'menu' && (
            <button
              aria-label="뒤로"
              onClick={() => {
                refresh()
                show(view === 'thread' || (view === 'new' && list.length) ? 'list' : 'menu')
              }}
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <h2>{title}</h2>
          <button aria-label="닫기" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {error && (
          <p role="alert">
            {error} <button onClick={refresh}>다시 시도</button>
          </p>
        )}
        {view === 'menu' && (
          <>
            <button className="helpChoice" onClick={() => show('faq')}>
              <i>
                <Bot size={22} />
              </i>
              <span>
                챗봇 FAQ<small>자주 묻는 질문</small>
              </span>
              <ChevronRight size={16} />
            </button>
            <button className="helpChoice" disabled={!data} onClick={start}>
              <i>
                <MessageCircle size={21} />
              </i>
              <span>
                1:1 채팅 상담<small>{list.length ? '상담 내역 · 새 문의' : '문의 남기기'}</small>
              </span>
              <ChevronRight size={16} />
            </button>
            <div className="hours">
              <Clock3 size={14} />
              {data?.hours || '상담 시간 확인 중'}
            </div>
          </>
        )}
        {view === 'faq' && <FAQ items={data?.faq || []} chat={start} />}
        {view === 'list' && (
          <div className="myTickets">
            <button className="btn" onClick={() => show('new')}>
              새 문의 남기기
            </button>
            {list.map((t) => (
              <button key={t.id} onClick={() => enter(t.id)}>
                <small>
                  #{t.id} · {t.category} · {t.status}
                </small>
                <strong>{t.latest || t.message}</strong>
              </button>
            ))}
          </div>
        )}
        {view === 'new' && (
          <>
            <p className="ticketHint">
              문의하기에서 답변을 확인하세요. 비회원은 같은 브라우저에서 7일간 확인할 수 있습니다.
            </p>
            {form(enter)}
          </>
        )}
        {view === 'thread' && <Conversation key={id} id={id} changed={refresh} />}
      </div>
    </dialog>
  )
}
