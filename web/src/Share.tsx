import { useRef, useState } from 'react'
import { Check, Link2, Share2 } from 'lucide-react'
import type { Config } from './catalog'
import { shareCard } from './shareCards'

export function Share({ config }: { config: Config }) {
  const card = shareCard(location.pathname, location.search, config)
  const url = location.origin + card.path
  const field = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')
  const native = typeof navigator.share === 'function'
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('링크를 복사했습니다.')
    } catch {
      field.current?.focus()
      field.current?.select()
      setStatus('주소를 선택했습니다. 직접 복사해 주세요.')
    }
  }
  async function share() {
    try {
      await navigator.share({ title: card.title, url })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setStatus('공유 메뉴를 열 수 없습니다. 링크를 복사해 주세요.')
    }
  }
  return (
    <div className="sharePanel">
      <article>
        <img src={card.image} width={1200} height={630} alt={card.alt} />
        <div>
          <strong>{card.title}</strong>
          <p>{card.description}</p>
          <small>{location.host}</small>
        </div>
      </article>
      <input
        ref={field}
        aria-label="공유할 주소"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="shareControls">
        <button onClick={copy}>
          {status === '링크를 복사했습니다.' ? <Check size={18} /> : <Link2 size={18} />}링크 복사
        </button>
        {native && (
          <button onClick={share}>
            <Share2 size={17} />
            공유하기
          </button>
        )}
      </div>
      <p role="status">{status}</p>
      {['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && (
        <small>로컬 미리보기입니다. 카카오톡에서 카드를 보려면 공개 주소가 필요합니다.</small>
      )}
    </div>
  )
}
