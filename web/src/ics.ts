// 예정 방송을 구글·애플·아웃룩 캘린더에 넣는 .ics 파일(RFC 5545)을 만듭니다. 방송 시각은 한국 시간으로 저장돼 있어 UTC로 바꿉니다.
import type { Row } from './catalog'

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '')
const text = (s: unknown) =>
  String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
/** 한 줄은 UTF-8 75바이트까지라 긴 줄은 글자가 잘리지 않게 나눕니다. */
function fold(line: string) {
  let out = '',
    size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > 74) {
      out += '\r\n '
      size = 1
    }
    out += ch
    size += n
  }
  return out
}

export function liveCalendar(lives: Row[], now = new Date()) {
  const events = lives.flatMap((x) => {
    const start = new Date(String(x.at).replace(' ', 'T').slice(0, 16) + ':00+09:00')
    if (isNaN(+start)) return []
    return [
      'BEGIN:VEVENT',
      `UID:live-${x.id}@tiktokdokhae`,
      'DTSTAMP:' + stamp(now),
      'DTSTART:' + stamp(start),
      'DTEND:' + stamp(new Date(+start + 3600000)),
      'SUMMARY:' + text(x.title),
      'DESCRIPTION:' + text([x.person, x.visible ? '공개' : '공개 전 편성'].filter(Boolean).join(' · ')),
      // 주소에 줄바꿈이 섞여 다른 항목이 끼어들지 않게 https 주소만 넣습니다.
      ...(/^https:\/\/\S+$/.test(x.link || '') ? ['URL:' + x.link] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + text(x.title),
      'TRIGGER:-PT1H',
      'END:VALARM',
      'END:VEVENT',
    ]
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TikTokDokhae//Live//KO', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR']
    .map(fold)
    .join('\r\n') + '\r\n'
}
