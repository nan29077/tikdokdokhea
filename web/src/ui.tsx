// 앱 공통 선택창·알림창. 브라우저 기본 select, confirm, alert 대신 사용합니다.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, ChevronDown, X } from 'lucide-react'
import './ui.css'

export type Choice = string | readonly [string | number, string]
const pair = (o: Choice): [string, string] => (Array.isArray(o) ? [String(o[0]), o[1]] : [o as string, o as string])

// 화면 위에 뜨는 시트. PC는 가운데 작은 창, 모바일은 아래에서 올라오는 창입니다.
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheetHead">
        <strong>{title}</strong>
        <button type="button" aria-label="닫기" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Picker({
  name,
  value,
  defaultValue,
  onChange,
  options,
  label,
  placeholder = '선택해 주세요',
  required,
  className = '',
}: {
  name?: string
  value?: string | number
  defaultValue?: string | number
  onChange?: (v: string) => void
  options: readonly Choice[]
  label: string
  placeholder?: string
  required?: boolean
  className?: string
}) {
  const list = options.map(pair)
  const [inner, setInner] = useState(String(defaultValue ?? (required && list[0] ? list[0][0] : '')))
  const current = value === undefined ? inner : String(value)
  const [open, setOpen] = useState(false)
  const chosen = list.find(([v]) => v === current)
  const pick = (v: string) => {
    if (value === undefined) setInner(v)
    onChange?.(v)
    setOpen(false)
  }
  return (
    <span className={'picker ' + className}>
      {name && (
        <input
          className="pickerValue"
          name={name}
          value={current}
          required={required}
          onChange={() => {}}
          tabIndex={-1}
          aria-hidden="true"
        />
      )}
      <button
        type="button"
        className="pickerButton"
        aria-haspopup="dialog"
        aria-label={label + ' · ' + (chosen ? chosen[1] : placeholder)}
        disabled={!list.length}
        onClick={() => setOpen(true)}
      >
        <span className={chosen ? '' : 'placeholder'}>{chosen ? chosen[1] : list.length ? placeholder : '선택할 항목이 없습니다'}</span>
        <ChevronDown size={17} />
      </button>
      {open && (
        <Sheet title={label} close={() => setOpen(false)}>
          <div className="options" role="listbox" aria-label={label}>
            {list.map(([v, l]) => (
              <button
                type="button"
                role="option"
                aria-selected={v === current}
                key={v}
                onClick={() => pick(v)}
              >
                <span>{l}</span>
                {v === current && <Check size={17} />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </span>
  )
}

// 칩 선택. multiple이면 여러 개, other가 있으면 '기타' 선택 시 직접 입력칸이 나옵니다.
export function Chips({
  name,
  options,
  multiple,
  other = '기타',
  required,
  label,
}: {
  name: string
  options: readonly string[]
  multiple?: boolean
  other?: string
  required?: boolean
  label: string
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [extra, setExtra] = useState('')
  const all = [...options, other]
  const toggle = (o: string) =>
    setPicked((p) => (multiple ? (p.includes(o) ? p.filter((x) => x !== o) : [...p, o]) : [o]))
  const value = picked
    .map((p) => (p === other ? (extra.trim() ? other + '(' + extra.trim() + ')' : '') : p))
    .filter(Boolean)
    .join(', ')
  return (
    <div className="chips" role="group" aria-label={label}>
      <input className="pickerValue" name={name} value={value} required={required} onChange={() => {}} tabIndex={-1} aria-hidden="true" />
      {all.map((o) => (
        <button type="button" key={o} aria-pressed={picked.includes(o)} onClick={() => toggle(o)}>
          {o}
        </button>
      ))}
      {picked.includes(other) && (
        <input
          className="chipOther"
          aria-label={label + ' 직접 입력'}
          placeholder="직접 입력해 주세요"
          maxLength={60}
          required
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
        />
      )}
    </div>
  )
}

function mount(render: (done: (v: boolean) => void) => ReactNode) {
  return new Promise<boolean>((resolve) => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const done = (v: boolean) => {
      root.unmount()
      host.remove()
      resolve(v)
    }
    root.render(render(done))
  })
}
function Box({ message, ok, cancel, done, danger }: { message: string; ok: string; cancel?: string; done: (v: boolean) => void; danger?: boolean }) {
  return (
    <Sheet title={cancel ? '확인해 주세요' : '알림'} close={() => done(false)}>
      <p className="boxMessage">{message}</p>
      <div className="boxActions">
        {cancel && (
          <button type="button" onClick={() => done(false)}>
            {cancel}
          </button>
        )}
        <button type="button" className={danger ? 'danger' : 'primary'} autoFocus onClick={() => done(true)}>
          {ok}
        </button>
      </div>
    </Sheet>
  )
}
export const confirmBox = (message: string, ok = '확인', danger = false) =>
  mount((done) => <Box message={message} ok={ok} cancel="취소" danger={danger} done={done} />)
export const noticeBox = (message: string) => mount((done) => <Box message={message} ok="확인" done={done} />)
