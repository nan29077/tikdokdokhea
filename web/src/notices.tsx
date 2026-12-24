// 앱 안 알림함과 알림톡 수신 설정, 최고 관리자의 알림 문구 관리.
import { Bell } from 'lucide-react'
import { api, errorText } from './shared'
import { Badge, type Kit } from './partner'
import type { Row } from './catalog'

const when = (s: string) => {
  const d = new Date(s.replace(' ', 'T') + 'Z')
  return isNaN(+d) ? s : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function Notices({ data, action, refresh, notify }: Kit) {
  const list: Row[] = data.notices || []
  const pref = data.noticePref || {}
  const open = async (n: Row) => {
    try {
      if (!n.read) await api('action/noticeRead', { id: n.id })
      await refresh()
      // '/'로 시작하는 연결은 대시보드 밖 화면(예: 문의하기 상담 목록)입니다.
      if (n.link?.startsWith('/')) location.href = n.link
      else if (n.link) location.hash = n.link
    } catch (e) {
      notify(errorText(e))
    }
  }
  return (
    <>
      <p className="hint">
        제휴 제안, 소속 계약, 방송 일정, 결제 기한, 광고 코드, 정산 소식이 여기에 모입니다. 알림을 누르면 해당 메뉴로 이동해요.
      </p>
      <div className="rowActions">
        {data.unread > 0 && action('모두 읽음', 'noticeRead', { all: true })}
        {list.some((n) => n.read) && action('읽은 알림 지우기', 'noticeClear', {})}
      </div>
      <ul className="noticeList">
        {list.map((n) => (
          <li key={n.id} className={n.read ? '' : 'unread'}>
            <button onClick={() => open(n)}>
              <Bell size={16} aria-hidden />
              <span>
                <strong>{n.title}</strong>
                <small>{n.body}</small>
              </span>
              <time>{when(n.created)}</time>
            </button>
          </li>
        ))}
        {!list.length && <li className="noData">새 알림이 없습니다.</li>}
      </ul>
      <section className="taxProfile">
        <h3>카카오 알림톡 받기</h3>
        <p>
          {pref.kakao
            ? `수신 동의함 · ${pref.phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-****-$3')}`
            : '앱 알림만 받고 있어요. 휴대폰 번호와 수신 동의를 남기면 알림톡 발송이 시작될 때 함께 받아요.'}
        </p>
        {action('수신 설정', 'noticePref', { phone: pref.phone, kakao: pref.kakao }, [
          ['phone', '휴대폰 번호 (선택)', 'tel', pref.phone],
          ['kakao', '정산·제휴 알림을 카카오 알림톡으로 받는 데 동의합니다', 'checkbox', pref.kakao],
        ])}
      </section>
    </>
  )
}

export function NoticeSettings({ data, action, List }: Kit) {
  const setup = data.noticeSetup
  if (!setup) return null
  const stats: Row[] = setup.stats || []
  return (
    <>
      <p className="hint">
        알림 종류별 제목과 본문을 바꿉니다. {'{이름}'}처럼 중괄호로 쓴 말은 보낼 때 실제 값으로 바뀌어요. 알림톡은 카카오 비즈니스 채널 개설과 템플릿 심사를 마친 뒤,
        심사 승인된 템플릿 코드를 등록할 수 있습니다. 현재는 앱 알림만 발송하며, 알림톡은 대행사 연동 전까지 발송 대기로 기록합니다.
      </p>
      <div className="feeTotals">
        <span>알림톡 발송 키 {setup.kakaoReady ? `연결됨${setup.provider ? ' · ' + setup.provider : ''}` : '없음 (앱 알림만 발송)'}</span>
        {stats.map((s) => (
          <span key={s.kakao}>
            {s.kakao} {s.n}건
          </span>
        ))}
      </div>
      <List
        data={setup.templates.map((t: Row) => ({ ...t, id: t.kind, status: !t.enabled ? '끔' : t.kakao ? '앱+알림톡' : '앱 알림' }))}
        render={(t) => (
          <>
            <strong>{t.label}</strong>
            <span>{t.title}</span>
            <Badge s={t.status} />
            <span>{t.template_code ? '템플릿 ' + t.template_code : '템플릿 코드 없음'}</span>
          </>
        )}
        details={(t) => (
          <>
            <p>{t.body}</p>
            <p>쓸 수 있는 값: {['{이름}', ...t.vars.filter((v: string) => v !== '{이름}')].join(' ')}</p>
            {(t.title !== t.defaultTitle || t.body !== t.defaultBody) && <p>기본 문구: {t.defaultTitle} / {t.defaultBody}</p>}
            <div className="rowActions">
              {action('문구 수정', 'noticeTemplate', { kind: t.kind }, [
                ['title', '제목', 'text', t.title],
                ['body', '본문', 'textarea', t.body],
                ['template_code', '알림톡 템플릿 코드 (선택, 심사 승인 후)', 'text', t.template_code],
                ['enabled', '이 알림 보내기', 'checkbox', !!t.enabled],
                ['kakao', '알림톡으로도 보내기 (수신 동의한 사람만)', 'checkbox', !!t.kakao],
              ])}
              {(t.title !== t.defaultTitle || t.body !== t.defaultBody) && action('기본 문구로 되돌리기', 'noticeTemplate', { kind: t.kind, reset: true })}
              {action('나에게 시험 알림', 'noticeTest', { kind: t.kind })}
            </div>
          </>
        )}
      />
    </>
  )
}
