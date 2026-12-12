# 틱+똑똑해

셀러브릭스의 라이브커머스 파트너 모집과 운영을 위한 TypeScript 앱입니다. 주문·결제는 외부 TikTok Shop에서 진행합니다. 이 저장소는 모집·상품·편성·판매 내역을 관리합니다.

## 로컬 실행

Node.js 24.12 이상과 npm을 사용합니다. Node 24.19, Windows Chrome 환경에서 개발했습니다.

Windows에서는 패키지 설치 후 프로젝트 폴더의 배치파일을 더블클릭해 미리보기를 관리할 수 있습니다.

- `서버시작.bat`은 3098 포트에 개발 서버를 백그라운드로 실행하고 준비가 끝나면 기본 브라우저에서 [메인](http://127.0.0.1:3098/)을 엽니다. 이미 실행 중이면 기존 서버를 사용합니다. 프로젝트 폴더에서 `.\서버시작.bat --no-browser`로 실행하면 브라우저를 열지 않습니다.
- `서버종료.bat`은 이 프로젝트의 3098 개발 서버만 종료합니다. 브라우저를 닫아도 서버는 계속 실행됩니다.
- 두 파일은 `scripts/preview.ps1`을 함께 사용합니다. 배치파일로 시작한 서버의 로그는 `tmp/preview-3098.log`와 `tmp/preview-3098-error.log`에 기록됩니다.

```powershell
Set-Location 'E:\프로젝트\틱똑똑해'
npm ci
npm run dev
```

이미 3098 미리보기가 켜져 있으면 바로 [메인](http://localhost:3098/)을 엽니다. 서버는 127.0.0.1에만 바인딩합니다. 서브 도메인이나 LAN에 개발 서버를 공개하지 마세요.

| 주소 | 확인할 내용 |
|---|---|
| [기본 메인](http://localhost:3098/) | 관리자가 게시한 버전. 최초 V1 |
| [V1](http://localhost:3098/v1) | 첫 화면과 8개 주제, 상단 메뉴의 독립 페이지. [시안 1~10](http://localhost:3098/v1?design=1) |
| [V2](http://localhost:3098/v2) | 30개 테마와 8개 층. [남산](http://localhost:3098/v2?theme=30) · [경복궁](http://localhost:3098/v2?theme=17) · [잠실](http://localhost:3098/v2?theme=25) |
| [옥상](http://localhost:3098/floor/0) ~ [1층](http://localhost:3098/floor/7) | 크리에이터, 브랜드, MCN, 쇼룸, 편집숍, 아카데미, 스튜디오, 회사 소개 순 |
| [5층 쇼룸](http://localhost:3098/floor/3?view=creators#visit) | 승인된 브랜드와 크리에이터 검색 |
| [로그인](http://localhost:3098/login) | 최고 관리자, 에이전시, 틱톡 크리에이터, 브랜드 체험 |
| [운영 현황](http://localhost:3098/dashboard) | 로그인한 역할과 소속에 맞는 데이터 |
| [사이트 관리](http://localhost:3098/dashboard#site) | 최고 관리자 체험 후 편집·미리보기·게시·복원 |

두 버전은 같은 메뉴와 공개 데이터를 사용합니다. [크리에이터](http://localhost:3098/v1/creators)에서 공개 프로필과 셀러를 확인합니다. TikTok 계정이 연결되면 프로필을 열고, 계정 정보가 없으면 이름 검색으로 안내합니다. [브랜드](http://localhost:3098/v1/brands)는 공개 브랜드와 재고가 있는 승인 상품을, [라이브·숏폼](http://localhost:3098/v1/live)은 탭별 영상과 방송 일정을 보여 줍니다. 모바일 미니 플레이어는 영상이 여러 개일 때 위로 밀면 다음 영상, 아래로 밀면 이전 영상으로 전환됩니다.

### 둘러보기

1. 공개 신청 3종과 문의를 가상 정보로 접수합니다. 데모는 누구나 관리자 체험이 가능하므로 개인정보나 실거래 자료를 넣지 마세요.
2. 로그인에서 최고 관리자 체험을 선택합니다. 모집 신청과 [문의 관리](http://localhost:3098/dashboard#ask)를 따로 처리합니다. 문의 관리에서 상담을 검색하고 답변하면 답변 완료로 전환됩니다. 추가 문의가 오면 다시 접수로 바뀝니다. 챗봇 FAQ는 관리자가 공개한 문답을 검색해 보여줍니다. 상담 시간은 안내 문구이며 접수는 언제든 가능합니다. 비회원은 같은 브라우저의 쿠키가 유지되는 동안 7일간 상담을 확인할 수 있습니다. 데모 신청은 검토용 가상 회원을 만듭니다. 기존 4개 체험 계정의 권한은 변경되지 않습니다.
3. 사이트 관리에서 PC·모바일을 전환하고 V1 시안 10종과 V2 테마 30종을 선택합니다. V1은 시안별 제목·설명·강조색·사진을 편집합니다. 건물 선택은 V2로 전환하며 건물 교체 이미지 입력을 초기화합니다. V1 소개 문구·배경, 공개 수치, 층 경계, 스튜디오 상태, LIVE 기본 링크, 문서와 회사 정보를 수정할 수 있습니다. 임시 저장은 공개 화면에 영향을 주지 않습니다. 게시 후 새로고침하면 공개 페이지에 반영됩니다. 복원은 선택한 게시본으로 새 게시 이력을 만듭니다.
4. 운영 현황의 기본 자료는 브랜드 로지랩, 상품 1종, 옵션 SKU 2개, 크리에이터 2명, 수락·Shop 확인된 제휴 2건, 편성 2건, 주문 4건입니다. 브릭스 MCN에는 하린만 소속되어 있어 윤슬 자료가 보이지 않습니다. 프로필에서 캐릭터를 선택하거나 JPG·PNG·WebP를 최대 5MB까지 업로드할 수 있습니다.
5. 브랜드 체험으로 상품을 제안합니다. 관리자는 상품 행을 열어 판매 권한과 공개 여부를 검토하고 SKU와 조건을 등록한 다음 제안을 보냅니다. 크리에이터 체험은 하린 계정입니다. 수락 후 관리자가 공식 상점 확인을 별도로 기록하고 샘플·교육 상태와 방송을 등록합니다.
6. 관리자가 수동 주문을 입력합니다. 같은 상점과 외부 주문 ID의 중복을 차단합니다. 배송 완료 후 대조 금액과 지급 주체를 기록하면 수수료가 확정됩니다. 취소·반품은 재고를 복원하며 이미 확정한 수수료의 차감 이력도 남습니다. 실제 송금 기능은 없습니다.

## 데이터와 실행 환경

- `npm run dev`는 시연 전용 `data/demo`를 사용합니다. 최초 한 번 DB와 시연 자료를 만듭니다. `DEMO=false`로 개발 서버를 실행하면 빈 `data/local`을 사용합니다.
- `npm run build` 실행 후 `npm start`는 `data/production`을 사용하며 데모 버튼과 API를 등록하지 않습니다. `NODE_ENV=production`에서도 데모가 차단됩니다. 테스트는 별도 `tmp` 하위 DB로 실행합니다.
- `app.sqlite`와 `uploads`는 영구 디스크에 같이 보관합니다. 서버 중지 후 폴더 전체를 백업하거나 SQLite 온라인 백업을 사용하세요. 운영 백업과 접근 통제는 배포 담당자가 구성해야 합니다. 업로드는 공개 이미지용입니다.
- `npm test`는 서버 권한, 주문·반품·정산 및 운영 격리를 검증합니다. `npm run test:ui`는 Chrome이 설치된 환경에서 임시 포트 13098을 사용합니다. 운영 격리 테스트는 13099를 사용합니다. `npm run build`는 타입 검사와 정적 번들 생성을 수행합니다.

## 소셜 로그인 설정

1. `.env.example`을 `.env`로 복사하고 `DEMO=false`로 설정합니다. 고정 HTTPS 주소를 `ORIGIN`에 마지막 슬래시 없이 넣고 TLS 프록시가 내부 3098로 요청을 전달하게 합니다. 키는 커밋하지 않습니다.
2. `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`로 생성한 값을 `TOKEN_KEY`에 저장합니다. 분실하면 기존 연동 토큰을 해독할 수 없습니다.
3. 제공자 콘솔에 아래 콜백을 등록하고 각 ID와 SECRET을 입력합니다. 도메인은 실제 ORIGIN으로 교체합니다. 키 없이 실행하면 해당 버튼에서 설정 대기를 안내합니다.

| 제공자 | 환경변수 | 콜백 경로 |
|---|---|---|
| [TikTok Login Kit](https://developers.tiktok.com/docs/en/login-kit-web) | TIKTOK_ID에 client key, TIKTOK_SECRET. 로그인은 user.info.basic, 크리에이터 계정 연결은 user.info.profile·video.list(Display API) 심사 필요. 다른 범위가 필요하면 TIKTOK_SCOPES | /auth/tiktok/callback |
| [카카오](https://developers.kakao.com/docs/ko/kakaologin/rest-api) | KAKAO_ID에 REST API 키, KAKAO_SECRET | /auth/kakao/callback |
| [네이버](https://developers.naver.com/docs/login/devguide) | NAVER_ID, NAVER_SECRET | /auth/naver/callback |
| [Google](https://developers.google.com/identity/openid-connect/openid-connect) | GOOGLE_ID, GOOGLE_SECRET | /auth/google/callback |

4. 첫 계정으로 로그인합니다. 운영 서버에서 해당 제공자 계정의 고유 식별자를 별도로 확인하고 `node --env-file=.env server/admin.ts google "고유식별자"`로 최초 관리자 한 명을 지정한 뒤 다시 로그인합니다. 실제 제공자 이름으로 바꾸세요. 빈 운영 DB에서만 최초 지정이 가능합니다. 회원 번호나 이메일로 자동 병합하지 않습니다.
5. 운영 신청은 로그인 계정에 연결됩니다. 비로그인 신청은 같은 브라우저에서 7일 안에 로그인해야 연결할 수 있습니다. 연결 전에는 승인할 수 없습니다. 승인 후 대시보드에서 TikTok 추가 연결·재연결을 진행합니다. 유일한 로그인 수단은 해제할 수 없습니다. [토큰 관리](https://developers.tiktok.com/doc/oauth-user-access-token-management)는 서버에서 처리합니다.

## 공식 연동 범위와 출시 전 작업

- 크리에이터 TikTok 연동: 가입 신청서의 @아이디가 기본 계정이 되고, 대시보드 TikTok 연동에서 저장합니다. 공식 연결 시 user.info.profile의 username으로 확정하고 video.list로 최근 공개 영상을 불러옵니다(tiktok_accounts, tiktok_clips). 키가 없으면 본인 계정의 게시물 링크를 직접 등록하고, 운영에서는 공개 oEmbed로 작성자를 확인합니다. LIVE는 공식 방송 링크로 연결합니다.
- [공식 게시물 플레이어](https://developers.tiktok.com/docs/en/embed-player)는 종료·하이라이트에 숫자 게시물 ID를 등록해 사용합니다. 자동재생과 소리는 꺼 둡니다. 관리자가 공개한 편성은 담당 크리에이터 또는 에이전시가 LIVE 링크를 확인해 시작하고 종료합니다. 공식 연결된 계정은 링크가 비어 있으면 주소를 제안합니다. 일반 숏폼은 TikTok 연동에서, 상품을 연결한 숏폼은 라이브·숏폼 메뉴에서 등록합니다. 숏폼 커머스는 관리자 공개 후 표시됩니다. TikTok LIVE 자동 감지와 실시간 영상 수신은 연결되지 않았습니다. 일반 LIVE 공유 링크는 TikTok에서 열립니다.
- 자체 동시 송출을 미니 플레이어에서 재생하려면 `.env`에 `LIVE_MEDIA_ORIGINS=https://media.example.com`처럼 허용할 HTTPS 출처를 쉼표로 구분해 설정한 뒤 서버를 다시 시작합니다. 송출 권한이 있는 CDN에서 재생 목록과 조각 파일에 사이트의 CORS 요청을 허용하세요. 필요한 모든 출처를 등록하세요. 최고 관리자가 방송 등록·수정에서 공개 재생용 `.m3u8` 주소를 입력하고 공개합니다. 비밀번호, 송출 키, 서명 쿼리 등 비밀 정보는 넣지 마세요. 담당자가 방송을 시작하면 사이트에서 음소거 상태로 재생되며 종료하면 공개 API에서 주소가 제외됩니다.
- V1과 각 층은 오른쪽 아래 LIVE 버튼으로, V2는 PC 왼쪽 플레이어 또는 모바일 하단 LIVE 버튼으로 확인합니다. 시연 모드에서는 첫 편성 예고편과 등록된 숏폼이 없을 때의 샘플 2개를 로컬 영상으로 재생할 수 있습니다.
- [상점 권한](https://partner.tiktokshop.com/docv2/page/authorization-overview-202407)과 [제휴 연동](https://partner.tiktokshop.com/docv2/page/affiliate-integration)은 Login Kit과 별도로 신청합니다. 한국 상점별 승인 범위를 관리자 TikTok 연동 메뉴에 기록할 수 있습니다. 이는 내부 기록입니다. 연결 설정 점검은 로컬 기록만 조회합니다.
- 제공된 [한국 출시 안내](https://newsroom.tiktok.com/tiktokshopkr-launch-2026?lang=ko-KR) 본문과 Partner Center의 상세 계약 명세는 이번 환경에서 확인할 수 없었습니다. 실제 승인 계정에서 시장·기능·서명 규격을 확인하세요. SHOP_* 변수는 후속 개발용입니다. 현재 Shop 토큰 교환, 자동 수집·재시도, 서명 웹훅, CSV 수입은 구현하지 않았습니다. 수동·시연으로 동작합니다.
- 실제 소셜 계정 인증, 권한 철회, 공식 게시물 재생과 상점 거래는 외부 계정으로 검증해야 합니다. 운영 전 약관·개인정보 문구, 회사 정보와 신고 번호, 보유기간 및 삭제 절차, 정산 계약과 범위를 확정하세요. 기본 문서는 시연용 초안입니다.

개발 구조와 후속 작업은 [Claude 인수인계서](CLAUDE.md), 생성 이미지와 원본 프롬프트는 [건물 제작 기록](IMAGE-PROMPTS.md)과 [실내 제작 기록](ROOM-ART.md)을 참고하세요.
