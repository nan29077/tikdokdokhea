# 틱+똑똑해 개발 인수인계

2026년 12월 12일 기준. TikTok똑해가 운영하는 브랜드·MCN/에이전시·틱톡 크리에이터 파트너십과 라이브 판매 관리 프로젝트입니다. 첫 버전은 외부 키 없이 로컬에서 운영 과정을 체험할 수 있습니다.

## 시작할 때

- 작업 폴더는 `E:\프로젝트\틱똑똑해`, 원격은 [nan29077/tikdokdokhea](https://github.com/nan29077/tikdokdokhea)입니다. 사용자는 **main만 사용**합니다. GitHub에 푸시하는 새 커밋의 제목과 본문은 한글입니다. 동시 작업 전 `git status -sb`와 `git fetch origin`으로 차이를 확인하고 다른 개발자의 작업을 보존하세요.
- [README](README.md)에 설치, 환경변수, 최초 관리자, 역할 체험 순서가 있습니다. `http://localhost:3098`이 살아 있으면 중복 실행하지 마세요. 새 환경에서는 Node 24.12 이상에서 `npm ci`, `npm run dev` 순입니다. 서버 TypeScript 변경 시 `서버종료.bat`과 `서버시작.bat`으로 재시작합니다.
- `npm run build`, `npm test`, `npm run test:ui` 순으로 확인합니다. Chrome이 필요합니다. 브라우저 자동화는 13098, 운영 격리 검사는 13099에서 독립 실행합니다. `tmp/browser-*/`에 관리자 화면 캡처가 남습니다.
- `data`, `tmp`, `.env`는 추적하지 않습니다. 시연 DB를 지우지 않고 테스트할 때는 다른 DATA_DIR을 지정하세요. 초기값 변경은 기존 DB에 자동으로 적용되지 않습니다. 게시 설정은 revisions에 보관됩니다.

## 디자인 합의

사용자가 초기에 요청한 V1 여섯 장은 이후 요청에 따라 첫 화면과 8개 주제를 합친 **9장**으로 확장했습니다. V1만 검정 배경에 핑크·민트, 촬영 현장 사진, 화면 단위 스크롤을 강하게 사용합니다. 건물형은 아이보리와 테마색을 유지하고 LIVE 라벨, 선택한 층의 빛과 재생 아이콘에 틱톡 색을 소량 더합니다. 로고와 화면 제목에는 **TikTok똑해**를 붙여 씁니다. 공통 Logo에는 사용자가 선택한 2번 쇼핑 플레이 심벌(web/public/mark.svg)을 사용합니다. 어두운 배경에서는 inverse 속성으로 흰색 쇼핑백을 표시합니다. 글자 사이에는 플러스를 넣지 않습니다. 글자는 web/public/wordmark.svg에서 불러옵니다. 둥근 3번 TikTok의 i 위에는 핑크색 재생 삼각형을 두고, 4번 똑해 배지와 결합합니다. 어두운 배경에서는 영문을 흰색으로 표시합니다. 약관·사업자정보에 저장된 서비스명은 별도로 관리합니다.

V1 헤더와 모바일 메뉴에는 공간 둘러보기를 표시하지 않습니다. V1과 건물 각 층은 공통 Actions 컴포넌트로 LIVE와 문의 원형 버튼을 오른쪽 아래에 둡니다. V2 메인은 모바일 오른쪽 아래에 원형 LIVE와 문의 버튼만 한 줄로 두고, 이용약관 등은 그림 위에 텍스트로 배치합니다. PC는 왼쪽에 플레이어를 상시 표시합니다. 모바일 플레이어는 수직 스와이프로 앞뒤 영상을 선택합니다.

기존 건물 15종에 사용자 참고 화면을 반영한 일체형 파노라마 15종을 추가했습니다. PC 중앙 건물의 양쪽 외벽을 기준으로 플레이어와 메뉴를 놓습니다. 새 모바일 시안은 개별 세로 그림과 독립된 층 좌표를 씁니다. 층을 누르면 /floor/0부터 /floor/7까지 각각의 주소로 이동합니다. 8개 주소에 게시된 테마 번호를 적용해 120개 실내 이미지 중 하나를 표시합니다. 층마다 배치, 실제로 조작할 수 있는 콘텐츠, 문답과 신청 동선이 다릅니다. 층수는 유지합니다.

| V1 주소 | V2 주소 | 주제 |
|---|---|---|
| /v1#slide0 | /v2 | 첫 화면, 전체 건물 |
| /v1#slide1 | /floor/7 · 1F | TikTok똑해 소개와 규모 |
| /v1#slide2 | /floor/1 · 7F | 브랜드 입점 |
| /v1#slide3 | /floor/2 · 6F | MCN·에이전시 제휴 |
| /v1#slide4 | /floor/0 · RF | 크리에이터 시작 |
| /v1#slide5 | /floor/3 · 5F | 브랜드·크리에이터 쇼룸 |
| /v1#slide6 | /floor/4 · 4F | 상품 편집숍 |
| /v1#slide7 | /floor/5 · 3F | 아카데미 |
| /v1#slide8 | /floor/6 · 2F | 라이브·숏폼 |

## 파일 지도

| 경로 | 책임 |
|---|---|
| web/src/subpages.tsx, subpages.css | V1 10개 시안의 메뉴 구성과 V2 30개 건물의 실내 마감, 전경 전환, 층별 안내. V1은 .look1~10, V2는 data-finish와 .theme 번호로 구분 |
| web/src/studio.ts, studio.css | V1 시안 10개, 두 버전 공통 메뉴·주소. /v1?design=1~10, /v2?theme=1~30으로 게시 없이 보기 |
| web/src/panoramas.ts | 16~30번 테마의 PC 외벽과 모바일 좌표, 색상, 기존 실내 세트 연결. [제작 기록](THEME_PROMPTS.md) |
| web/src/catalog.ts | 공개 기본 설정, 테마색, 8개 층 정보, 약관, 수치, 층 경계 |
| web/src/main.tsx, shared.tsx | 경로 선택, 공통 헤더, 로그인, 신청·문의·알림, 대화상자 |
| web/src/public.tsx, guide.tsx | V1 진행 점, V2 건물과 LIVE, 각 층의 프로그램과 문답 |
| web/src/spaces.tsx, spaces.css | 8개 층의 독립 페이지와 5층 검색·탭. /floor/3?view=creators#visit은 크리에이터 탭으로 이동 |
| web/public/rooms | 테마 번호-층 인덱스.webp 120장. [제작 기록](ROOM-ART.md) 참고 |
| web/src/Support.tsx, SupportDesk.tsx, support.css | 문의하기 팝업, FAQ, 상담 이력과 최고 관리자 문의 관리 화면 |
| server/support.ts | 상담 소유자 확인, 관리자 답변(회원 문의는 support_reply 알림, 누르면 /?help=list로 내 상담 목록), FAQ와 운영 시간 저장 |
| web/src/Player.tsx, player.css | LIVE와 숏폼 탭, 게시물 플레이어, 제휴 상품 연결, 좌우 탐색 |
| web/src/style.css, media.css | 공개 페이지와 760px 이하 전용 배치, 동작 줄이기 |
| web/src/dashboard.tsx, dashboard.css | 역할별 메뉴, 검색, 요약과 상세, 양식. 경로는 /dashboard#메뉴키 |
| web/src/navigation.css, dashboard-mobile.css | 모든 계정에서 왼쪽 운영 메뉴를 공유합니다. 모바일은 상단 메뉴 버튼으로 열고, 프로필과 메인·로그아웃은 고정한 채 가운데 목록만 스크롤합니다. |
| web/src/tiktok.tsx, tiktok.css, server/tiktok.ts | 계정 확인, 공개 게시물 등록·불러오기·숨김. 아이디를 다른 계정으로 바꾸면 팔로워 확인·제휴 자격·인증을 초기화 |
| web/src/editor.tsx | 데스크톱은 /preview 프레임에 postMessage로 초안 전달(PC 1440×840, 모바일 390×844). 좁은 화면과 터치 기기는 요청 시 새 탭을 열고 해당 탭의 sessionStorage로 초안을 한 번 전달 |
| web/public/img | t1~t30 건물, -m 세로, -small 미리보기, a1~a50 캐릭터, hero와 s2~s9 소개 사진. 원본 프롬프트는 IMAGE-PROMPTS.md |
| server/index.ts | Express, Vite 연결, robots.txt·sitemap.xml, 없는 주소 404(화면이 있는 주소는 studio.ts의 isPage), 대시보드 응답 gzip, 입력 검증, 업로드 재인코딩, 요청 출처 검사 |
| server/auth.ts | OAuth state·콜백, 계정 연결과 철회, 서버 세션. server/admin.ts는 최초 관리자 지정 |
| server/account.ts, web/src/account.tsx | 일반 회원가입(계정 먼저, 약관 동의, 중복 확인), 비밀번호 변경·재설정 링크, 에이전시 직접 등록과 계정 전달(/welcome), 탈퇴, 링크 복사·카카오톡 공유 |
| server/partner.ts, web/src/partner.tsx | 크리에이터·에이전시가 직접 고친 팔로워 수는 tiktok_accounts.followers_checked=0이 되어 관리자가 기록하기 전까지 오픈 제휴·샘플 자동 승인에 쓰지 않음. TSP·TAP 1단계: 샵 위임·계약, 지정 제휴 조건, TAP 캠페인(승인 시 campaigns로 연결, 종료일이 지나면 tapOver로 새 상품·승인·참여 차단, 브랜드가 승인된 TAP 상품의 조건을 바꾸면 tap_products.next_rate·next_samples에 두고 tapChangeReview 승인 뒤 적용, 자격 없음 크리에이터는 affiliateOk가 모든 참여 경로에서 차단, 수락한 제휴의 조건 변경·종료는 syncTap이 알림), 제휴 자격, 샘플 단계, 주문 CSV 업로드 |
| server/cap.ts, web/src/cap.tsx | CAP·MCN 소속 계약과 소속 해제(agency_leaves: 크리에이터 신청→관리자 승인, 관리자 직접 해제, 계약 해지·만료 시 linkClosed로 자동 해제. 소속이 바뀐 뒤의 계약 연결은 fits가, 다른 소속 계약이 있는 초대 수락은 join이 막음. fits는 만료일이 지난 계약의 수락·승인·연결도 막음. linkEdit으로 수수료·기간·상태를 고치면 두 당사자에게 알림)· 1단계: TikTok똑해 직속·MCN 공통 소속 계약(요청→크리에이터 동의→MCN은 관리자 승인), 수수료 변경·연장(크리에이터 동의), 만료 알림, TikTok 쪽 상태, 주문별 관리 수수료율 기록(items.link·mgmt_rate·channel)과 월별 정산(별도 계약으로 확정한 몫 fees.statement는 정산 명세서로만 지급하고 여기서 지급할 금액은 fees.due), CAP 정산 CSV(같은 주문의 여러 줄은 합산, 등록된 주문은 그 주문의 달·소속사 기준), 영입 리드, 위반 기록(고쳐도 발생 당시 소속사 유지, 재교육은 새로 체크했을 때만 교육을 되돌림). 기간·기한 숫자는 CAP 상수 |
| server/growth.ts, web/src/growth.tsx, web/src/ranking.tsx | 성장 기능: 소속 성과 보드, 관리 수수료 수령 확인·이의 제기, 일괄 소속 요청·연장, 상품별 추천 크리에이터, 샘플 자동 승인 규칙(sample_rules), 정산 이상 알림, 순위·챌린지(메인 TOP 10은 금액 없이 publicRanking), 메시지 템플릿(복사·카카오톡 공유), 콘텐츠 브리프·검수(브리프 내용이 바뀌면 brief 알림, 끝난 제휴는 수정 요청 불가·복사 제외) |
| server/billing.ts | 정산 방식(커미션형/고정비+커미션형/고정비형, products·campaigns.pricing·fixed_fee), 방송별 고정비 청구(charges, 생성 시 중개·관리 수수료율 고정), 계좌 이체·카드 결제(결제사별 pgCall: 토스 구현, CJ PG는 규격 적용 전), /api/pay/card·/pay/success·/api/pay/cancel. 고정비 방송은 관리자 편성 포함 브랜드(또는 관리자) 승인(lives.brand_ok) 뒤에만 청구·공개·방송 시작. 청구 취소(charges.cancelled_at) 시 승인이 풀리고 다시 승인하면 새 청구. 방송일 지난 편성은 관리자가 liveClose로 종료·노쇼 정리. 카드 처리 중 잠금은 reconcileCard(토스 주문번호 조회)와 /api/pay/check로 복구. 제휴 종료·종료일 단축·TAP 참여 종료·크리에이터 탈퇴로 열 수 없게 된 예정 방송은 dropEndedLives가 작업 뒤·서버 시작·하루 한 번 정리(비공개, 승인 대기 반려, 결제 전 청구 취소, 계좌 이체 결제분 환불 대기, 카드·입금 확인 중은 관리자 할 일). 방송 예정은 제휴 기간 안에만, 크리에이터·에이전시는 지난 시각 불가. dropEndedLives는 먼저 closeLeftMembers로 탈퇴 회원의 제휴·TAP 참여·TAP 상품·신청 개인정보를 정리(탈퇴 회원이 낀 제휴 요청은 검토 종료, 브랜드 탈퇴는 '브랜드 취소' 환불 규칙). 취소 전 환불액은 charges.refundPreview. 브랜드가 직접 취소할 수 없는 청구(방송과 무관, 방송 시작·종료·노쇼·방송일 지남, 결제 전 임박)는 brandCancelBlock이 막고 이유를 cancelBlock으로 화면에 보냄. '환불 없음' 취소는 결제 완료+cancelled_at으로 남으며 재취소 불가. 제휴의 정산 방식이 바뀌면 repriceLives가 예정 방송을 맞춤(고정비로 바뀌면 비공개·승인 대기, 커미션형으로 바뀌면 결제 전 청구 취소). 끝났거나 노쇼로 정리한 방송은 기록을 고쳐도 liveCharge가 새로 청구하지 않음. 노쇼·하이라이트·청구 없이 끝난 방송을 예정으로 바꾸면 브랜드 승인부터 받음. 크리에이터 지급 기록은 정산 명세서에만 남김(creatorPaid는 예전 기록 취소만, charges.paid_outside=1은 명세서 지급액에서 제외, 화면 표시는 tax.ts의 withPayouts). 정리된 방송은 대시보드 lives.ended=1('제휴 종료' 표시, 승인 버튼·지난 편성 할 일 제외) |
| server/fees.ts, web/src/fees.tsx | 수수료 관리: 종류(feeKinds)별 관리자 일괄 기본값 + 브랜드·에이전시·셀러 개별 지정, 에이전시는 소속 셀러 관리 수수료 일괄·개별. feeFor 적용 순서: 관리자→셀러, 에이전시→셀러, 에이전시 일괄, 관리자→에이전시, 관리자→브랜드, 관리자 일괄, 기본값. 환불 규칙·카드 결제사 선택(fee_settings). 주문(items.platform_rate·mgmt_agency·mgmt_rate)과 청구에 당시 비율 기록 |
| server/open.ts, web/src/open.tsx | 오픈 제휴(open_offers·open_applications, 신청 뒤 조건이 바뀌면 open_applications.terms와 비교해 승인해도 셀러가 다시 수락, 승인 시 campaigns.origin='오픈 제휴'로 수락된 제휴 생성, TikTok Shop 제휴 자격 없음 계정은 affiliateOk가 오픈·지정 제휴의 신청·제안·수락을 모두 차단)와 광고 코드(ad_codes: 요청→제출→사용 중/반려/종료, 만료 3일 전 알림) |
| server/tax.ts, web/src/tax.tsx | 사업자·지급 정보(tax_profiles), 월별 정산 명세서(statements, 확정 시 금액·수취인 정보 고정), 3.3% 원천징수, 부가세 별도 10%(TAX 상수, 고정비 청구는 charges.vat로 고정비+부가세 결제), 홈택스·원천징수 CSV. openMonths는 확정하지 않은 금액이 남은 오래된 달도 명세서에 보여 줌. 확정 뒤 생긴 환불·반품·수수료 확정은 지난 명세서를 바꾸지 않고 지난달·이번 달 중 아직 확정하지 않은 명세서에 '지난 정산 조정' 줄(lines.adjust)로 한 번만 넣음. 돌려받을 금액은 미지급 확정 명세서(지급 완료 직전 포함, deductCarry) → 다음 명세서 순으로 차감하고, 남으면 direction='입금' 환수 입금 요청(개인은 원천징수 뗀 실수령액, 사업자는 부가세 포함. 기한 REPAY_DAYS=1일, 지나면 관리자 알림, 입금자명 → 관리자 입금 확인 또는 입금 미확인(statementDepositReject, 입금 요청으로 되돌림). 기한 지난 요청은 같은 사람의 다음 지급 완료 때 offsetRepay로 실지급액(net)에서 상계, 상계 줄은 lines.offset이며 공급가액·원천세는 그대로). 지급 정보 없이 개인 3.3%로 확정한 명세서는 지급 완료 때 개인 정보를 profile에 남기고, 그 사이 사업자로 등록했으면 확정 되돌리기 후 재확정을 요구함. 홈택스 자료는 줄어든 조정을 환불일 작성의 마이너스 수정세금계산서 줄로 따로 만듦 |
| server/notify.ts, web/src/notices.tsx | 알림함(notices), 알림 종류별 문구(notice_templates, 관리자 수정), 알림톡 수신 동의(notice_prefs)와 발송 자리(deliverKakao, 대행사 키 필요). 다른 모듈은 notify()로 알림을 남김. 제휴 단위 상대편 알림은 campaignNotice(크리에이터·소속사/브랜드, 처리한 본인 제외). 소속 계약·해제, 고정비 청구·환불, 샘플·콘텐츠, 제휴 수락, 제휴 요청 결과, 브리프, 환수 입금 확인, 관리 수수료 이의 처리도 알림 |
| server/reminders.ts | 일정 알림(runReminders): 시작할 때와 한 시간마다 index.ts가 실행. 방송 하루 전·결제 기한·계약·제휴·샵 위임 만료·콘텐츠 마감·장시간 방송 중. dedupe 키에 날짜를 넣어 일정이 바뀌면 다시 알림. 관리자 할 일 알림은 notify.ts의 todo(메뉴, 업무, 내용) |
| web/src/LiveCalendar.tsx, ics.ts, csv.ts | 라이브·숏폼의 월별 방송 달력, 캘린더(.ics) 파일, 공용 CSV 내려받기(주문·세금 자료). 주문 CSV는 화면에서 좁힌 목록과 역할별로 보이는 금액만 담음. UTC로 저장한 시각은 adminStats.ts의 koreanTime·databaseDay로 한국 시간에 맞춰 표시 |
| server/db.ts | SQLite 스키마와 최초 시연 데이터. WAL 및 트랜잭션 |
| server/commerce.ts | 공개 데이터와 역할별 조회 분리, 승인·거래·게시 동작. 상품 정보 수정(productEdit): 브랜드가 승인 상품의 공개 내용을 고치면 편집숍에서만 내려가고(products.edited=1) 제휴·주문은 유지, 보류 상품은 다시 검토로. 외부 ID는 승인 뒤 관리자만 변경. 보류 사유는 products.review_note. 상품 삭제는 진행 중 캠페인의 심사·승인 TAP 상품만 막고, 반려·끝난 캠페인의 tap_products는 함께 지움 |
| tests | DB 시나리오, 운영 모드 격리, 브라우저 회귀 검사 |

건물 번호는 1부터, 층 배열은 옥상 인덱스 0부터 시작합니다. 신규 테마는 panoramas의 walls, levels와 phoneLayouts, catalog의 positions 9개 경계와 서버 configSchema 길이를 함께 확인합니다. 기존 1~15번은 panoramas.ts의 widths를 씁니다. 이전 게시본은 읽을 때 추가 좌표를 보충합니다. 새 설치와 편집 전 데모의 기본 건물은 30번 남산입니다. 관리자 저장본은 유지합니다. 실사형 11·12는 생성형 건축 이미지이며 실제 보유 건물의 사진이 아닙니다. 서브페이지는 public.tsx의 Floor에서 공통 콘텐츠를 연결합니다. 층별 안내와 가이드 그림은 동일한 PC 외벽 좌표와 관리자 층 경계를 사용합니다. 실내 사진은 spaces.tsx의 roomTheme으로 연결하며 23번 경주와 29번 북촌은 야경과 계절에 맞춰 일부 층을 따로 지정했습니다. 캐릭터는 한 장의 생성 시트를 정사각형 50개로 분리했습니다. 원본 PNG와 작업 중간물은 배포하지 않습니다.

## 데이터와 권한

- 공개 GET /api/public은 게시본만 반환합니다. 조회는 GET /api/dashboard, 변경은 POST /api/action/:action입니다. 화면 메뉴를 숨겨도 서버의 role·본인·소속·상품 검사를 유지하세요.
- 명의 상점 → 상품 → SKU → 조건 이력, 상품 → 크리에이터별 캠페인 → 방송으로 연결됩니다. orders와 items는 판매 항목마다 당시 terms ID를 참조합니다. 가격을 수정할 때 기존 조건은 갱신하지 않습니다.
- 사이트 제안 수락과 Shop 확인은 독립 플래그입니다. 수동 주문은 두 상태가 모두 충족된 경우에만 가능합니다. 주문 중복 기준은 상점과 외부 주문 번호입니다. 다중 항목 API는 같은 제휴 상품 내 여러 SKU를 지원합니다. UI는 주문당 한 항목을 입력합니다.
- 반품은 행 전체 기준이며 재입고합니다. 정산 자료의 지급 주체는 플랫폼 또는 별도 계약 중 하나입니다. 확정 후 반품은 settlement_log에 음수 조정으로 남습니다. 별도 회계 원장이나 실제 송금을 수행하지 않습니다.
- 데모 회원 1은 관리자, 2는 MCN, 3은 하린, 4는 로지랩, 5는 윤슬입니다. 하린만 2번에 소속되어 있습니다. 5번은 비교용으로 테스트에서 접근합니다. 데모 신청은 가상 대기 계정을 생성합니다. 운영 로그인은 제공자와 subject 쌍으로만 연결하며 이메일 병합을 금지합니다.
- 공개 신청·문의에 실제 사용자 데이터를 넣기 전 개인정보 안내와 보유기간을 확정해야 합니다. 구매자 주소는 현재 수집하지 않습니다. 공급 조건 증빙은 비공개 텍스트로 보관합니다. 이미지 URL은 공개 자료에만 사용하세요.

## 방송과 쇼룸 검수

- 크리에이터·소속 에이전시가 수락된 제휴로 편성을 등록합니다. 관리자가 공개하면 담당자가 라이브·숏폼 메뉴에서 LIVE 링크 입력을 누릅니다. 기존 링크가 없고 공식 연결로 확인된 아이디가 있으면 주소를 제안합니다. 담당자가 실제 방송 시작과 종료를 확인합니다. 크리에이터·에이전시는 비공개 상태의 방송 예정·하이라이트만 고치거나 지울 수 있고, 끝난 방송·노쇼 기록은 관리자만 다룹니다. 공개 응답(publicLives)에는 승인 메모 등 내부 값을 넣지 않고, 시각이 3시간 넘게 지난 예정 방송은 뺍니다(시연 방송 제외). 공개 화면은 GET /api/lives의 lives와 clips를 15초 간격과 창 복귀 시 다시 받아 옵니다. TikTok LIVE 링크는 TikTok에서 엽니다. 별도 동시 송출을 사용하는 경우 README의 LIVE_MEDIA_ORIGINS 설정을 참고하세요. live_streams에는 공개 가능한 재생 주소만 저장하고 방송 중에만 노출합니다.
- 일반 숏폼은 TikTok 연동에서 등록합니다. 숏폼 커머스는 라이브·숏폼에서 제휴와 게시물을 연결하고 관리자가 공개합니다. 같은 게시물은 상품 연결을 우선합니다. web/public/samples의 시연용 숏폼은 실제 게시물이 없을 때만 표시합니다. 시연 예고편과 숏폼은 운영 화면에서 제외합니다.
- 최고 관리자 /dashboard#ask에서 문의 답변, 상태 변경, FAQ 공개·수정·삭제, 상담 시간 변경을 지원합니다. requests의 문의를 첫 메시지로 사용하고 후속 메시지는 support_messages에 저장합니다. 계정 또는 비회원 claim 쿠키의 해시로 조회 범위를 제한합니다. 대화창과 상담 목록은 열린 동안 4초마다 갱신합니다.
- 5층은 기존 브랜드 쇼룸에 크리에이터 검색을 합쳤습니다. 소개를 바꾸면 다시 공개 승인을 받아야 합니다. tests/broadcast.test.ts는 승인·소속·중복을, tests/tiktok.test.ts는 계정·게시물 처리를, tests/browser.mjs는 해상도별 주요 흐름과 고정 메뉴를 검사합니다.
- 이번 공동 작업은 사용자 승인 후 두 개발자의 변경분을 함께 검토해 main에 한 번에 커밋하고 푸시합니다. 검증용 캡처와 로컬 데이터는 제외합니다.

## 다음 개발 우선순위

1. **실제 인증 검증** — HTTPS 개발 도메인과 제공자 앱 4개를 연결해 로그인, 비로그인 신청 귀속, 관리자 승인, 만료·재연결·철회와 중복 식별자 거부를 확인합니다. TikTok 토큰은 암호화해 저장하고 필요 시 갱신합니다. 계정 연결 해제 시 인증 표시를 해제하고 API로 가져온 영상을 비공개 처리합니다.
2. **Shop Partner 승인 후 연결** — Partner Center에서 한국 시장 승인 내역, 공식 OAuth, 권한명과 이벤트별 서명 규격을 확보합니다. 승인 범위 UI는 현재 수동 기록입니다. 상점별 토큰 교환·회전, 범위별 실행 차단, 서명 검증 후 이벤트 ID 중복 제거, 마지막 정상 동기화 보존, 오류 재시도를 구현합니다. 공식 계약을 확인할 수 없어 추정 웹훅을 열지 않았습니다. TikTok LIVE 자동 감지와 공식 인앱 송출은 파트너 승인 범위를 확인한 뒤 별도로 연결합니다.
3. **운영 준비** — 도메인·프록시·백업, 민감 정보 파기와 삭제 요청 처리, 약관과 사업자번호, 계약별 에이전시 정산 노출, 부분 반품과 재입고 판정, 사용자 역할 회수, 외부 업로드 저장소와 모니터링을 확정합니다. 현재 에이전시의 소속 수락은 해당 팀 성과 제공에 동의한 것으로 가정합니다. 출시 전 별도 계약 설정이 필요합니다.
4. **확장** — 목록은 현재 서버에서 접근 가능한 행을 가져와 브라우저에서 검색하고 10개씩 표시합니다. 데이터가 커지면 서버 페이지네이션으로 전환하세요. 운영 데이터 스키마 변경은 별도 마이그레이션을 추가합니다.

커밋 전 `git diff --cached --check`로 검토하고 .env, 실제 DB, 개인 이미지와 테스트 결과가 포함되지 않았는지 확인하세요.
