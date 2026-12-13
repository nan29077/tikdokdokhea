import { useEffect, useState } from 'react'
import { BadgeCheck, Check, Clapperboard, ExternalLink, Eye, EyeOff, Link2, Radio, RefreshCw, Trash2, X } from 'lucide-react'
import { api } from './shared'
import type { PublicData, Row } from './catalog'
import './tiktok.css'
import { confirmBox } from './ui'

// 공식 API로 가능한 범위. 화면 안내와 README 설명을 같게 유지합니다.
const scope: [string, string, boolean][] = [
  ['계정 등록', '가입 신청서의 @아이디를 기본값으로 쓰고, TikTok 연결 시 공식 아이디로 확정합니다.', true],
  ['숏폼 자동 불러오기', 'Login Kit + Display API(video.list)로 최근 공개 영상을 가져와 공식 플레이어에 표시합니다. TikTok 앱 심사가 필요합니다.', true],
  ['숏폼 직접 등록', '키가 없어도 게시물 링크를 붙여 넣으면 공식 플레이어로 재생됩니다.', true],
  ['LIVE 자동 재생', '틱톡 LIVE는 담당자가 방송 상태와 공식 링크를 등록합니다. 사이트 내 재생에는 별도 HLS 동시 송출이 필요합니다.', false],
]

export function TikTokPanel({ d, notify }: { d: PublicData; notify: (m: string) => void }) {
  const [data, set] = useState<Row>()
  const [handle, edit] = useState('')
  const [url, paste] = useState('')
  const [busy, wait] = useState('')
  const load = (r: Row) => {
    set(r)
    edit(r.account?.handle ? '@' + r.account.handle : '')
  }
  useEffect(() => {
    api('tiktok').then(load).catch((e) => notify(String(e.message || e)))
  }, [])
  async function run(action: string, body: Row, done: string) {
    wait(action)
    try {
      const r = await api('tiktok/' + action, body)
      load(r)
      if (action === 'clip') paste('')
      notify(action === 'sync' ? `TikTok 영상 ${r.added}개를 확인했습니다.` : done)
    } catch (e) {
      notify(String((e as Error).message || e))
    } finally {
      wait('')
    }
  }
  if (!data) return <p>TikTok 연동 정보를 불러오는 중…</p>
  const a = data.account
  const admin = d.user?.role === 'admin'
  const official = data.official
  const identity = (data.identity as Row | undefined) ?? null
  return (
    <div className="tiktokPanel">
      <section className="tkCard">
        <div className="tkHead">
          <h3>틱톡 계정</h3>
          {a?.verified ? (
            <mark className="ok">
              <BadgeCheck size={15} /> TikTok 확인
            </mark>
          ) : a?.handle && !a.suggested ? (
            <mark>직접 등록</mark>
          ) : (
            <mark>등록 전</mark>
          )}
        </div>
        <form
          className="tkRow"
          onSubmit={(e) => {
            e.preventDefault()
            run('handle', { handle }, '틱톡 계정을 저장했습니다.')
          }}
        >
          <input
            aria-label="틱톡 아이디"
            placeholder="@아이디"
            value={handle}
            onChange={(e) => edit(e.target.value)}
            disabled={!!a?.verified}
            required
          />
          {!a?.verified && (
            <button className="solid" disabled={!!busy}>
              {a?.suggested ? '신청서 계정으로 등록' : '저장'}
            </button>
          )}
        </form>
        {a?.suggested && <p>가입 신청서에 적은 계정입니다. 맞으면 등록해 주세요.</p>}
        {a?.handle && !a.suggested && (
          <div className="tkLinks">
            <a href={'https://www.tiktok.com/@' + a.handle} target="_blank" rel="noreferrer">
              프로필 <ExternalLink size={14} />
            </a>
            <a href={'https://www.tiktok.com/@' + a.handle + '/live'} target="_blank" rel="noreferrer">
              <Radio size={14} /> LIVE 링크
            </a>
          </div>
        )}
        <div className="tkOfficial">
          <strong>공식 연결 (TikTok Login Kit)</strong>
          {official ? (
            <>
              <p>연결하면 공식 아이디가 확정되고 최근 숏폼을 불러올 수 있습니다.</p>
              <a className="tkButton" href="/auth/tiktok?link=1">
                <Link2 size={16} /> {identity ? '다시 연결' : 'TikTok 연결'}
              </a>
            </>
          ) : (
            <p>
              앱 키가 설정되지 않은 시연·로컬 환경입니다. 계정 등록과 게시물 링크 등록으로 동일하게
              체험할 수 있습니다.
            </p>
          )}
        </div>
      </section>

      <section className="tkCard">
        <div className="tkHead">
          <h3>
            <Clapperboard size={18} /> 숏폼
          </h3>
          {official && (
            <button disabled={!!busy} onClick={() => run('sync', {}, '')}>
              <RefreshCw size={15} className={busy === 'sync' ? 'spin' : ''} /> TikTok에서 불러오기
            </button>
          )}
        </div>
        {a?.synced && <small>마지막 불러오기 {a.synced}</small>}
        <form
          className="tkRow"
          onSubmit={(e) => {
            e.preventDefault()
            run('clip', { url }, '숏폼을 등록했습니다. 공개 화면 플레이어에 표시됩니다.')
          }}
        >
          <input
            type="url"
            aria-label="TikTok 게시물 링크"
            placeholder="https://www.tiktok.com/@아이디/video/…"
            value={url}
            onChange={(e) => paste(e.target.value)}
            required
          />
          <button className="solid" disabled={!!busy}>
            등록
          </button>
        </form>
        <div className="tkClips">
          {data.clips.map((k: Row) => (
            <article key={k.id} className={k.visible ? '' : 'hidden'}>
              <a
                className="cover"
                href={'https://www.tiktok.com/player/v1/' + k.post}
                target="_blank"
                rel="noreferrer"
                aria-label={k.title + ' 재생'}
              >
                {k.cover ? <img src={k.cover} alt="" loading="lazy" /> : <Clapperboard size={28} />}
              </a>
              <div>
                <strong>{k.title}</strong>
                <small>
                  {admin && k.person + ' · '}
                  {k.source} · {String(k.created || '').slice(0, 16)}
                  {!k.visible && ' · 숨김'}
                </small>
              </div>
              <div className="tkActions">
                <button
                  aria-label={k.visible ? '숨기기' : '공개'}
                  disabled={!!busy}
                  onClick={() => run('visible', { id: k.id, visible: !k.visible }, k.visible ? '숨겼습니다.' : '공개했습니다.')}
                >
                  {k.visible ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
                <button
                  aria-label="삭제"
                  disabled={!!busy}
                  onClick={() =>
                    void confirmBox('이 숏폼 연결을 삭제할까요?\nTikTok 원본은 그대로입니다.', '삭제', true).then(
                      (ok) => void (ok && run('remove', { id: k.id }, '삭제했습니다.')),
                    )
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </article>
          ))}
          {!data.clips.length && <p className="noData">아직 연결된 숏폼이 없습니다.</p>}
        </div>
      </section>

      <section className="tkCard">
        <div className="tkHead">
          <h3>연동 가능 범위</h3>
        </div>
        <ul className="tkScope">
          {scope.map(([t, s, ok]) => (
            <li key={t} className={ok ? 'ok' : 'no'}>
              {ok ? <Check size={16} /> : <X size={16} />}
              <div>
                <strong>{t}</strong>
                <p>{s}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {admin && data.accounts.length > 0 && (
        <section className="tkCard">
          <div className="tkHead">
            <h3>등록된 크리에이터 계정</h3>
          </div>
          <ul className="tkAccounts">
            {data.accounts.map((x: Row) => (
              <li key={x.uid}>
                <strong>{x.name}</strong>
                <a href={'https://www.tiktok.com/@' + x.handle} target="_blank" rel="noreferrer">
                  @{x.handle}
                </a>
                <mark className={x.verified ? 'ok' : ''}>{x.verified ? 'TikTok 확인' : '직접 등록'}</mark>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
