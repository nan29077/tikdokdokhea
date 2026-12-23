import { useEffect, useRef, type ReactNode } from 'react'
import { X, Play } from 'lucide-react'
import type { Row } from './catalog'
import { noticeBox } from './ui'
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export async function api(path: string, body?: Row | File) {
  const r = await fetch(
    '/api/' + path,
    body instanceof File
      ? { method: 'POST', body }
      : body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {},
  ).catch(() => {
    throw new ApiError(0, '연결할 수 없습니다. 인터넷 연결을 확인해 주세요.')
  })
  const data = await r.json().catch(() => null)
  if (!r.ok || !data) throw new ApiError(r.status, data?.error ||
    (r.status === 429 ? '요청이 많습니다. 잠시 후 다시 시도해 주세요.' : '응답을 받지 못했습니다. 잠시 후 다시 시도해 주세요.'))
  return data
}
/** 화면에 보여 줄 오류 문구('Error: ' 머리말 없이). */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export async function logout() {
  try {
    await api('logout', {})
    location.assign('/')
  } catch {
    await noticeBox('로그아웃하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.')
  }
}
export const money = (n: number) => Number(n || 0).toLocaleString('ko-KR') + '원'
export const avatar = (u: Row) => u.custom || '/img/a' + u.avatar + '.webp'
export const thumbnail = (src: string) =>
  /^\/(img|uploads)\/[\w-]+\.webp$/.test(src) ? '/thumb' + src : src
export function Logo({ href = '/', inverse = false }: { href?: string; inverse?: boolean }) {
  return (
    <a href={href} aria-label="TikTok똑해" className="logo">
      <img src={inverse ? '/mark.svg#inverse' : '/mark.svg'} alt="" />
      <svg viewBox="51 0 217 48" aria-hidden="true">
        <use href="/wordmark.svg#wordmark" />
      </svg>
    </a>
  )
}
export function Glyph() {
  return (
    <span className="glyph">
      <Play size={20} fill="currentColor" />
    </span>
  )
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    const d = ref.current
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="between">
          <h2>{title}</h2>
          <button type="button" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export const labels: Record<string, string> = {
  company: '회사명',
  manager: '담당자',
  contact: '연락처',
  link: '상품 링크',
  quantity: '공급 가능 수량',
  size: '소속 크리에이터 수',
  channel: '대표 채널',
  handle: '틱톡 계정 (@아이디)',
  field: '활동 분야',
  experience: '라이브 경험',
  agency: '소속 MCN·에이전시',
  code: '추천 코드',
  agencyId: 'MCN·에이전시 번호',
  category: '문의 유형',
  message: '내용',
  consent: '개인정보 동의',
  kind: '구분',
  via: '등록 경로',
  by: '등록한 곳',
  tiktokSignup: 'TikTok 가입',
  agreed: '약관 동의 버전',
  name: '활동명',
}
