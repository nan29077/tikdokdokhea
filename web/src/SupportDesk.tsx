import { useEffect, useState } from 'react'
import { Bot, Clock3, MessagesSquare, Plus, RefreshCw } from 'lucide-react'
import { api, errorText, Modal } from './shared'
import { Conversation, useSupport } from './Support'
import type { Row } from './catalog'
import { Picker, confirmBox } from './ui'

export function SupportDesk() {
  const [tab, switchTo] = useState('상담함'),
    [filter, choose] = useState('전체'),
    [search, find] = useState('')
  const [id, select] = useState<number>(),
    [editing, edit] = useState<Row>()
  const [issue, fail] = useState(''),
    [busy, wait] = useState(false),
    [notice, show] = useState('')
  const { data, error, refresh } = useSupport('support/manage', tab === '상담함')
  async function save(action: string, body: Row) {
    if (busy) return
    wait(true)
    fail('')
    show('')
    try {
      await api(action === 'status' ? 'action/request' : 'support/manage/' + action, body)
      refresh()
      edit(undefined)
      show('저장했습니다.')
    } catch (e) {
      fail(errorText(e))
    } finally {
      wait(false)
    }
  }
  const tickets: Row[] = data?.tickets || []
  const visible = tickets.filter(
    (t) =>
      (filter === '전체' || t.status === filter) &&
      [t.id, t.contact, t.category, t.message, t.latest]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const current = visible.find((t) => t.id === id) || visible[0]
  useEffect(() => {
    if (current?.id) select(current.id)
  }, [current?.id])
  if (!data) return <p>{error || '문의 내역을 불러오는 중…'}</p>
  return (
    <section className="supportDesk">
      <div className="deskTabs">
        <button aria-pressed={tab === '상담함'} onClick={() => switchTo('상담함')}>
          <MessagesSquare size={18} />
          1:1 상담
        </button>
        <button aria-pressed={tab === 'FAQ'} onClick={() => switchTo('FAQ')}>
          <Bot size={18} />
          챗봇 FAQ
        </button>
        <button aria-pressed={tab === '설정'} onClick={() => switchTo('설정')}>
          <Clock3 size={18} />
          상담 시간
        </button>
        <button aria-label="새로고침" onClick={refresh}>
          <RefreshCw size={16} />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!editing && issue && <p role="alert">{issue}</p>}
      {notice && <p role="status">{notice}</p>}
      {tab === '상담함' ? (
        <>
          <div className="deskFilters">
            {['전체', '접수', '검토', '답변 완료'].map((k) => (
              <button key={k} aria-pressed={k === filter} onClick={() => choose(k)}>
                {k} {tickets.filter((t) => k === '전체' || t.status === k).length}
              </button>
            ))}
          </div>
          <div className="deskSplit">
            <div>
              <input
                type="search"
                aria-label="문의 검색"
                placeholder="문의 번호, 연락처, 내용"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              <div className="deskList">
                {visible.map((t) => (
                  <button
                    key={t.id}
                    aria-pressed={current?.id === t.id}
                    onClick={() => select(t.id)}
                  >
                    <small>
                      #{t.id}　{t.category} · {t.status}
                    </small>
                    <strong>{t.contact}</strong>
                    <span>{t.latest || t.message}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              {!current ? (
                <p className="emptyDesk">표시할 문의가 없습니다.</p>
              ) : (
                <>
                  <div className="ticketHead">
                    <strong>{current.contact}</strong>
                    <Picker
                      className="compact"
                      label="처리 상태"
                      value={current.status}
                      onChange={(v) => !busy && save('status', { id: current.id, status: v })}
                      options={['접수', '검토', '답변 완료']}
                    />
                  </div>
                  <Conversation
                    key={current.id}
                    id={current.id}
                    admin
                    changed={() => {
                      refresh()
                      select(current.id)
                      choose('전체')
                      find('')
                    }}
                  />
                </>
              )}
            </div>
          </div>
        </>
      ) : tab === 'FAQ' ? (
        <>
          <div className="ticketHead">
            <h3>자주 묻는 질문</h3>
            <button
              className="solid"
              onClick={() => {
                edit({ visible: 1 })
                fail('')
              }}
            >
              <Plus size={16} />
              질문 추가
            </button>
          </div>
          {data.faq.map((f: Row) => (
            <button
              className="faqRow"
              key={f.id}
              onClick={() => {
                edit(f)
                fail('')
              }}
            >
              <span>{f.visible ? '공개' : '숨김'}</span>
              <strong>{f.question}</strong>수정
            </button>
          ))}
          {editing && (
            <Modal title={editing.id ? '질문 수정' : '질문 추가'} close={() => edit(undefined)}>
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget)
                  save('faq', {
                    ...Object.fromEntries(form),
                    id: editing.id,
                    visible: form.has('visible'),
                  })
                }}
              >
                <label>
                  질문
                  <input name="question" maxLength={120} required defaultValue={editing.question} />
                </label>
                <label>
                  답변
                  <textarea name="answer" maxLength={2500} required defaultValue={editing.answer} />
                </label>
                <label className="check">
                  <input name="visible" type="checkbox" defaultChecked={!!editing.visible} />
                  챗봇에 공개
                </label>
                {issue && <p role="alert">{issue}</p>}
                <button className="solid" disabled={busy}>
                  저장
                </button>
                {editing.id && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void confirmBox('이 질문을 삭제할까요?', '삭제', true).then(
                        (ok) => void (ok && save('remove', { id: editing.id })),
                      )
                    }}
                  >
                    질문 삭제
                  </button>
                )}
              </form>
            </Modal>
          )}
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            save('hours', { hours: new FormData(e.currentTarget).get('hours') })
          }}
        >
          <label>
            문의하기에 표시할 상담 시간
            <input name="hours" required maxLength={60} defaultValue={data.hours} />
          </label>
          <p>표시 시간 외에도 문의를 접수할 수 있습니다.</p>
          <button className="solid" disabled={busy}>
            상담 시간 저장
          </button>
        </form>
      )}
    </section>
  )
}
