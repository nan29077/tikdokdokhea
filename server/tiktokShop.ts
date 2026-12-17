// TikTok Shop·Partner Center 공식 API 2단계 연동 자리.
// 지금(1단계)은 관리자가 Partner Center 상태를 직접 기록하고 CSV를 올립니다. 한국 TikTok Shop 파트너 승인과 앱 키를 받은 뒤
// 아래 표의 각 항목을 실제 호출로 채우면, 이미 있는 표(칸)에 그대로 값이 들어가도록 설계했습니다.
// 공식 문서의 권한명·서명 방식·웹훅 규격은 승인 후 받은 자료로 확인해야 하며, 추정 웹훅은 열지 않습니다.
import type { Row } from '../web/src/catalog.ts'

/** 앱 키가 준비됐는지(실제 호출은 아직 없음). */
export const shopApiReady = () => !!(process.env.TIKTOK_SHOP_APP_KEY && process.env.TIKTOK_SHOP_APP_SECRET)

/** [영역, 공식 API에서 받을 것, 지금 저장하는 곳, 지금 방식] */
export const shopApiPlan: [string, string, string, string][] = [
  ['TSP 샵 위임', '샵 인가(Shop Authorization) 토큰·만료일·권한 범위', 'shops.external · auth_status · auth_expires · shop_scopes · synced', '관리자가 위임 상태와 만료일을 기록'],
  ['주문·제휴 주문', '제휴 주문(주문번호·주문일·SKU·크리에이터·상태·확정 수수료)', 'orders.external · created / items.status · actual · channel', '주문 CSV 업로드(주문일 열 반영)'],
  ['TAP 파트너 캠페인', '파트너 캠페인 ID·상품·크리에이터 참여 상태', 'tap_campaigns.external · synced / tap_products.external / tap_creators.status', '관리자가 캠페인 ID와 참여 상태를 기록'],
  ['CAP 소속 연결', '크리에이터 연결(바인딩) ID·상태·기간·수수료율', 'agency_links.external · tiktok · synced', '관리자·MCN이 Partner Center 상태를 기록'],
  ['CAP 정산', 'Creator Service 정산 리포트(주문별 관리 수수료)', 'cap_settlements', 'CAP 정산 CSV 업로드·대사'],
  ['크리에이터 자격', '팔로워 수·쇼케이스·제휴 자격', 'tiktok_accounts.followers · showcase · affiliate', '본인·관리자 입력(관리자 확인 전에는 자동 승인에 쓰지 않음)'],
]

/** 관리자 화면에 보여 줄 연동 준비 상태 */
export function shopApiStatus(): Row {
  return { ready: shopApiReady(), plan: shopApiPlan }
}
