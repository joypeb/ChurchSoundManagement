# ADR — SPEC-006: Apple Design 토큰 체계, 팝오버 통합 구조, 평면도 인터랙션 및 테스트 갱신 전략

- 상태: 제안됨
- 날짜: 2026-12-18
- 관련 스펙: [spec.md](./spec.md)

> 주요 설계·기술 결정만 짧게 기록한다. 사소한 구현 선택은 적지 않는다.

## 1. 맥락 (Context)
- 현재 웹 화면은 `.app-header`, `.auth-strip`, `.panel-bar`가 3층으로 쌓여 작업 영역을 압박하고, 공간·예배 프로필·연결 상태가 최대 3회 중복 표시된다.
- 본문 컨테이너가 `max-width: 1440px`로 제한되어 와이드 모니터 좌우 공간이 낭비되고, 2단계 32개 `입력 채널`은 1열 스크롤과 `역할` 글자 길이 변화로 인한 세로 정렬 틀어짐 문제가 있다.
- 1단계 평면도는 무대·객석 색상 구분이 약하고 점선 선택 링·단순 회전 손잡이 구조라 직관적인 직접 조작성이 떨어진다.
- 리디자인은 `bridge.py`의 `SPEC-001`~`SPEC-005` 검증·보안 계약을 유지하고, 기존 TypeScript 모듈(`src/app.ts`, `src/model.ts`, `src/editor.ts`, `src/inputs.ts`, `src/sound.ts`)과 DOM ID 변경 폭을 최소화하면서 새 UX에 맞게 E2E 테스트를 정합화해야 한다.

## 2. 결정 (Decision)
- **순수 `DESIGN-apple.md` 토큰, 단일 중단점 및 44×44 CSS 픽셀 강제**:
  - `app.css`를 `DESIGN-apple.md` 토큰으로 재구성한다. 기본 테마는 다크 스튜디오(`#000000` 캔버스, `#272729`/`#2a2a2c`/`#252527` 타일, 1px 헤어라인, 단일 강조색 Action Blue `#0066cc` / Focus `#0071e3` / 다크 링크 `#2997ff`)로 두고, `body.light` 토글로 라이트 모드(`#f5f5f7` / `#ffffff`)를 전환한다.
  - Liquid Glass 효과(장식용 배경 그라디언트, 카드 블러, 반사 테두리, 카드 그림자)는 배제하고, `backdrop-filter: saturate(180%) blur(20px)`는 상단 고정 바(`.app-header`)와 하단 고정 바(`.step-footer`, `64px`)에만 적용한다.
  - 선택한 테마는 브라우저 `localStorage`의 독립 키(`worship-theme-v1`, 값 `'dark' | 'light'`)에 저장한다. 읽기 실패나 유효하지 않은 값이면 `'dark'`로 복귀하며, `data/store.json`과 `SPEC-002` 기존 키(`device-inputs-v1`)는 건드리지 않는다.
  - 중단점을 단일화한다: `> 1080px`에서 100% 전체 폭 12컬럼 CSS Grid(1단계 9:3, 2단계 4:4:4, 3단계 6:6, 4단계 1행 4:4:4·2행 8:4)를 적용하고 `≤ 1080px`에서 1열로 전환한다. `> 1200px` / `≤ 1200px` 기준은 2단계 32채널 BANK A/B의 2열/1열 전환에만 사용한다.
  - 프로토타입의 44px 미만 수치(`.util-btn` 36px, `.step-tab` 32px, `.btn-*-pill` 40px 등)는 이식하지 않고, 모든 `button, input, select, textarea, summary`에 `min-width: 44px; min-height: 44px`를 강제한다.
- **상단 1줄 고정 바, 팝오버 수납, 인증 경고 분리, 전역 상태 피드백 및 하단 저장 통합**:
  - 상단 고정 바(`.app-header`)는 좌측 `컨텍스트 메뉴`(`#ctx-btn`, `#ctx-pop`), 중앙 `단계 목차`(`<div id="step-nav" class="stepper" role="navigation">`, 내부 `.step-btn`·`.step-head`·`data-step` 보존, `.step-meta` 제거), 우측 `제어 센터`(`#cc-btn`, `#cc-pop`)로 구성한다. 팝오버는 상호 배타적으로 열리며 바깥 클릭과 `Escape`로 닫힌다.
  - 운영자가 선택한 대상 옆에서 저장할 수 있도록 컨텍스트 메뉴와 하단 고정 바가 같은 저장 동작을 호출한다.
  - 이름 변경에는 별도 요청을 사용한다. 연동 프로그램이 저장소 잠금 안에서 최신 저장본의 이름만 바꾼다. 전체 저장본을 전송하면 다른 기기의 수정이나 현재 미저장 편집까지 덮어쓸 수 있다.
  - `#ctx-pop`은 `공간` 섹션(`#room-select`, `#create`, `#room-save-as`, `#room-delete`, `#room-more` 내부 `#room-export`·`#room-import`)과 `예배 프로필` 섹션(`#profile-select`, `#profile-create`, `#profile-duplicate`, `#profile-delete`)을 분리해 삭제 대상 혼동을 막고 기존 DOM ID를 유지한다.
  - `#ctx-pop`이 모든 작업 단계에서 열릴 수 있으므로, 공간·예배 프로필 전역 작업(불러오기·생성·복제·삭제·JSON 내보내기/가져오기) 완료·실패 시 기존 단계별 상태 요소(`#message`, `#note`, `#sound-note`)와 함께 현재 화면에서 항상 보이는 전역 상태 알림 영역(`#global-status`, `role="status"`)에 결과를 즉시 반영한다.
  - `#cc-pop`은 인증 상태 타일(`#cc-auth`), `#refresh`, `#pair`(로컬 세션 전용), `#theme-toggle`, `#shutdown`(로컬 세션 전용)을 수납한다. 팝오버가 닫혀 있을 때도 미인증·인증 만료·저장소 오류를 즉시 노출하기 위해 상단 바 바로 아래에 조건부 경고 바(`.auth-alert`, 내부 `#auth`)를 둔다. `warn`/`err` 상태이면 `.auth-alert`를 즉시 표시하고, `ok` 상태이면 `.auth-alert`를 `hidden` 처리해 1줄 상단 바를 유지하되 `#cc-auth`와 `#auth` 문구를 항상 동기화하고 `#cc-btn`에 `data-auth-state="ok|warn|err"` 속성을 갱신한다.
  - 하단 고정 바(`.step-footer`)의 `.bottom-actions`에 `#prev-step`, 단계별 저장 버튼(`#room-save`, `#save`, `#sound-save` 중 현재 단계 1개만 표시하고 4단계 `main`에서는 모두 `hidden`), `#next-step`을 배치해 단일 `저장` UX와 기존 3개 모듈의 DOM ID·핸들러를 보존한다.
  - 2단계 상단에는 `#profile-name`, `#profile-room`, `#load`, `#note`를 담은 슬림 `예배 프로필 설정` 타일을 두어 3단계 저장 실패 시 `장비 체크로 이동`(`#sound-go-devices`) 동선(`SPEC-005-AC21`)을 유지한다.
- **`+ 새 예배 프로필`의 미저장 초안 모델 (`bridge.py` 검증 계약 유지)**:
  - `bridge.py`의 `validate_settings()`는 유효한 X32 IPv4·USB·UMIK-1 장치를 필수로 요구한다. 따라서 `+ 새 예배 프로필`은 `+ 새 공간`과 대칭적으로 **미저장 초안 상태(`currentProfileId = null`, `isNewProfileDraft = true`)**를 생성한다.
  - `EditorApi`에 `getCurrentRoomId: () => string | null`을 추가해 `app.ts`가 `initInputs`에 주입한다. 저장된 공간 식별자 존재 여부(`currentRoomId !== null && roomsMap[currentRoomId]`, `editor.isDirty()` 여부와 무관)로 연결 공간을 판정하며, 저장되지 않은 공간(`currentRoomId === null`)이면 연결 공간을 미지정(`null`)으로 설정한다.
  - 모달(`#profile-create-dialog`)에서 이름(공백 제거 후 유니코드 1~60자)을 검증하고, 미저장 예배 프로필이 있으면 `confirm()` 확인을 요청한다. 확인 취소 시 `#dialog`(`+ 새 공간`)와 동일하게 `#profile-create-dialog`를 닫고 기존 편집·선택을 유지한다. 확정 시 현재 작업 단계를 유지한 채 입력 이름, 연결 공간, 빈 `입력 설정`, 기본 `소리 목표`를 적용하고 `baseline = null`로 미저장 상태를 표시한다.
  - `getProfileName()`은 저장된 예배 프로필 선택 시 저장된 이름, `isNewProfileDraft === true`이면 현재 초안 이름(`profileName.value.trim() || '새 예배 프로필'`), 그 외에는 `'미선택'`을 반환한다. `#profile-select`에는 `value=""`(`예배 프로필 선택 (미선택)`)와 별도로 초안 전용 sentinel 옵션(`value="__draft__"`, `(미저장) <초안 이름>`)을 추가해 선택 해제를 가능하게 하며, `#load` 클릭 시 초안은 저장본이 없으므로 기존 미선택 오류를 표시한다.
  - 3단계 하단 저장(`#sound-save`)은 인증(`!ctx.authenticated()`) → `입력 설정`(`validateSettings`) → `소리 목표`(`validateSoundGoal`) 순으로 사전 검증한다. 입력 설정이 무효하면 모달을 열지 않고 오류와 `#sound-go-devices`를 표시하며, 모두 유효할 때 완전 미선택(`!currentProfileId && !isNewProfileDraft`)이면 `#profile-save-as-dialog`를 열고, `isNewProfileDraft === true`이면 모달 없이 초안 이름으로 즉시 `PUT /api/store/profiles/<newId>`를 호출한다.
- **1단계 평면도 레이어, 6종 색상, 8방향 리사이즈, 회전 화살표 및 기존 계약 보존**:
  - `#drawing` 내부 순서를 `#floor` → `#items` → `#overlay` → `#crosshair`로 고정한다. `<clipPath id="boundary">`를 `<defs>`로 옮겨 `floor()`에서 항상 갱신하고(`selected === -1`에서도 중복 없이 동작), `#overlay` 내부 `<g clip-path="url(#boundary)">${beam}${lines}</g>`는 그대로 유지해 `tests/editor.test.mjs` 호환성을 보존한다. `#crosshair`는 이 `clip-path="url(#boundary)"`를 적용해 오목 다각형 내부에만 보라색 실선(`#bf5af2` / 라이트 `#af52de`), `opacity="0.5"`, `pointer-events="none"`, 텍스트 없이 그린다.
  - 6종 항목의 다크/라이트 색상을 `src/model.ts` `types`, 평면도, `<nav aria-label="배치 추가">`, 4단계 6종 범례에 통일한다: `무대`(`#d99236` / `#b56d17`), `객석`(`#4c8de0` / `#2c6cb8`), `주 스피커`(`#0a84ff` / `#0066cc`), `모니터 스피커`(`#ff9f0a` / `#c77700`), `서브 스피커`(`#8e8e93` 테두리 `#c7c7cc` / `#485870`, 다크 배경 대비 확보), `UMIK-1`(`#30d158` / `#1f9d4c`).
  - 기존 선택자·도메인 계약을 보존한다: `<nav aria-label="배치 추가">`를 페이지 유일 `<nav>`로 유지, `<input id="snap" type="checkbox">` 유지(CSS 스위치 스타일링), `#space`/`#props` 상호 배타 및 `#list`·`#width`·`#depth`·`#w`·`#h`·`#x`·`#y`·`#angle`·`#outline`·`#reset`·`#removeVertex`·`#editRoom`·`#rotate`·`#remove` 유지, `객석` `<rect fill="url(#seats)">` 유지, `#overlay` 상시 라벨(`${name} · ${signedAngle(p.angle)}°`)과 `[clip-path] g[transform]` 구조 유지. `.item` 내부의 `<rect class="ring" ... fill="transparent"/>`는 의자 패턴 틈새 클릭용 히트 영역으로 DOM을 보존하고 점선 CSS만 제거한다.
  - 1:1 파란 실선 선택 외곽선(`.sel-outline`, `stroke: #0071e3`, `2px`, `vector-effect: non-scaling-stroke`)은 공간에 `<polygon points="...">`, 직사각형 항목에 모서리 반경 포함 `<rect>`, `UMIK-1`에 모델 크기 기준 `r = p.w / 2 = 0.4` `<circle>`을 적용한다.
  - 기존 4모서리 `signs`(`corners()` 의존)는 변경하지 않고, `src/model.ts`에 8방향 벡터 `resizeDirs`(`0..3` 모서리 + `4..7` 변 중앙 `[[0,-1],[1,0],[0,1],[-1,0]]`)를 별도 추가한다. `a === 0` 또는 `b === 0`일 때 해당 축만 단일 조절하며 `problem(next)`로 `3~100 m` / `0.5~100 m`·`RULE-001`·`RULE-002`를 검증한다. 변 중앙 핸들은 해당 변의 화면 길이가 `88 CSS 픽셀` 이상일 때만 표시해 `0.5 m` 축소 객석(`SPEC-001-AC13`)의 터치 간섭을 막는다. `$('reset').onclick` 시 `valid(rectangle)`이면 `editing = false; vertex = -1`로 전환해 직사각형 사각 핸들을 즉시 복원한다.
  - `.sel-handle-sq`는 시각 사각형(`8×8` CSS px) + 투명 히트 영역(`28×28` CSS px)을 갖고, `#overlay` DOM 순서상 `turn` 핸들 뒤에 그려 테두리 리사이즈 우선권을 보장한다.
  - 곡선 양방향 회전 화살표(`data-action="turn"`)는 너비·높이 각각 `44 CSS 픽셀` 이상 투명 히트 영역을 포함한다. `무대`·`객석`은 화면 표시 높이(`p.h / pixel()`)가 `72 CSS 픽셀` 이상이면 내부 아래쪽 `r = p.h / 2 - 24 * u`(히트 사각형 `56×44 CSS px`를 `y = [-34*u, +10*u]`로 상향 배치해 아래 변 중앙 핸들 히트 영역 `[H/2 - 14*u, H/2 + 14*u]`와 비중첩)에, `72 CSS 픽셀` 미만이거나 스피커·`UMIK-1`이면 바깥 아래쪽 `r = Math.max(p.h, 32 * u) / 2 + 34 * u`에 배치한다. `#overlay` 상단 라벨 수평 회피(`labelX`) 계산도 이 `r` 값과 동일하게 연동한다.
- **2단계 32채널 2열 정렬 고정, 모바일 가로 넘침 방지 및 프로토타입 가짜 데이터 배제**:
  - `#rows` 컨테이너에 `grid-template-columns: repeat(2, minmax(0, 1fr))`(`≤ 1200px`에서 `1fr`)을 적용하고 내부에 독립 열 `.bank-col` 두 개(`#bank-a` CH 01–16, `#bank-b` CH 17–32)를 배치한다. 뱅크 열 헤더는 `.bank-head` 클래스를 사용해 `.row` 클래스를 붙이지 않으므로 `#rows .row`는 항상 32개 채널 행만 매칭한다.
  - 2열 `.ch-row` 고정 트랙을 `44px minmax(72px, 1fr) minmax(72px, 1.1fr) 70px 124px`(최소 폭 `382px`, `1201px` 뷰포트의 뱅크당 가용 폭 `~505px` 이내 여유 확보)로 설정하고 `기타 입력` 시 `.custom`을 `grid-column: 2 / -1` 2번째 줄로 확장한다(안 A).
  - 태블릿(`768×1024`)에서는 1열 뱅크에서 수준 막대(`.level-bar`)와 dBFS 수치를 모두 유지하고, `≤ 600px`(모바일 `375×900`)에서만 `.ch-row`를 2단 스택으로 줄바꿈한다. 모바일 상단 바는 `#ctx-btn`에 `min-width: 0; overflow: hidden; text-overflow: ellipsis`를 적용하고, 팝오버는 `width: min(344px, calc(100vw - 24px))`로 뷰포트 내부 고정, 하단 바는 `.bottom-status`를 숨기고 `≤ 600px`에서 `.bottom-actions` 3개 버튼의 패딩 축소 및 줄바꿈/균등 축소(`flex: 1 1 0; white-space: normal`)를 적용해 긴 단계 라벨(`← 이전: 공간 설정` 등)도 `375px` 안에 넘치지 않게 한다.
  - `prototypes/apple-design-ui.html`의 비표준 역할 `'설교'`(`SPEC-002-AC11` 위반), `setInterval` 가짜 미터 루프, 하드코딩된 `"연결됨"` 상태는 실제 앱에 절대 이식하지 않고 기존 `src/inputs.ts`의 10종 `roles`와 실제 `/api/*` 스트림만 사용한다.
- **3·4단계 요약 처리 및 기존 E2E 테스트 갱신 전략**:
  - 3단계 `#step-sound`의 `.summary-grid` 3개 카드를 제거하고 상단 `#ctx-btn`·`#cc-btn` 요약으로 대체한다. 4단계 `#step-main`은 `> 1080px`에서 `grid-template-rows: repeat(2, minmax(276px, 1fr))`로 1행(4:4:4)과 2행(8:4)을 동일 단위 행 높이로 맞추며, `선택된 공간`(`[data-summary="room"]`)·`장비 실시간 헬스`(`[data-summary="connection"]`)·`소리 목표`(타일 내 `[data-summary="profile"]` 병기)로 `SPEC-003-AC9`를 충족한다. `빠른 제어`의 `#main-pair`는 `role !== 'local'`일 때 `hidden` 처리한다.
  - 숨은 중복 DOM을 남기지 않고 다음 4개 E2E 테스트를 새 UX 동선에 맞게 갱신한다(`tests/inputs.test.mjs`는 독립 프로토타입 대상이므로 회귀 통과만 유지):
    - `tests/sound.test.mjs`: `createApp` 초기화·재인증 대기를 `#cc-btn[data-auth-state="ok"]`(또는 `#cc-btn` 열어 `#cc-auth` 확인)로 전환, `#refresh`·`#profile-*`·`#room-delete`를 팝오버 열기 헬퍼로 전환, 3단계 `[data-summary]` 검증을 상단 `#ctx-room`·`#ctx-profile`·`#cc-summary`로 전환.
    - `tests/device.test.mjs`: `setup` 및 재조회 대기를 `#cc-btn` 열어 `#cc-auth` 확인 및 `#refresh` 클릭으로 전환(401 시 닫힌 상태 `#auth` 즉시 노출 검증 유지).
    - `tests/workflow.test.mjs`: `#refresh`·`#pair`·`#shutdown`(L635~651 로컬 가시성·44px 검사 포함)을 `#cc-btn` 열기로, `#room-*`·`#profile-*`·`#create`를 `#ctx-btn` 열기로, `인증 완료`·`입력 장치 0개` 확인을 `#cc-auth`로, 3단계 요약을 상단 바로 전환하고 열린 팝오버 포함 `44×44` 및 `1201px`·`375×900` 넘침 검사를 추가.
    - `tests/editor.test.mjs`: `create()`·`save()`·가시성 검사 헬퍼가 `#ctx-btn`을 먼저 열도록 갱신하고, 새 십자 보조선·파란 실선 외곽선·사각 핸들·회전 화살표 검증을 추가.

## 3. 버린 대안 (Rejected Alternatives)
- **Liquid Glass 스타일 채택**: 배경 그라디언트·카드 블러·반사 테두리는 어두운 방송실에서 32채널 미터와 평면도 가독성을 떨어뜨리고 `DESIGN-apple.md` 원칙에 반한다.
- **기존 `signs`(길이 4) 배열 자체를 8방향으로 확장**: `src/model.ts`의 `corners(p)`가 `signs`를 4모서리 순회용으로 사용하므로 8방향으로 늘리면 다각형 충돌 판정과 기존 단위 테스트가 모두 깨진다.
- **컨텍스트 메뉴 하단에 단일 `삭제` 버튼 배치**: 공간과 예배 프로필이 동시에 선택된 상태에서 삭제 대상이 불명확해 실수 삭제 위험이 높다.
- **`+ 새 예배 프로필` 생성 즉시 `PUT /api/store/profiles/<pid>` 호출**: 빈 장치 설정 저장을 허용하려면 `bridge.py`의 `SPEC-002`·`SPEC-003` 검증 규칙을 완화해야 해 선행 스펙과 백엔드 테스트가 깨진다.
- **인증 경고를 제어 센터 팝오버 내부에만 수납하거나 정상 인증 시에도 상단 경고 바를 상시 노출**: 전자에서는 미인증·만료·저장소 손상(`SPEC-004-AC12`, `SPEC-003-AC28`)을 즉시 인지할 수 없고, 후자에서는 1줄 상단 바 통합 목표가 무너진다.
- **프로토타입의 `<nav>` 단계 목차·`<div role="switch">` 스냅·`840px` 이하 수준 막대 숨김·`'설교'` 역할 그대로 이식**: 기존 `SPEC-001`~`SPEC-003` 선택자 계약과 태블릿 수준 막대 요구(`SPEC-003-AC11`) 및 금지 역할 규칙(`SPEC-002-AC11`)을 직접 위반한다.

## 4. 결과 (Consequences)
- **긍정적**: 3층 상단 바와 중복 요약을 제거해 작업 면적을 넓히면서, 기존 DOM ID·`bridge.py` 계약·`RULE-001`~`RULE-003`을 보존하고 Apple Design 다크/라이트 테마·평면도 직접 조작·32채널 정렬 고정·전역 피드백을 안전하게 달성한다.
- **부정적 / 제약**: 상단 팝오버 수납, 정상 인증 시 `.auth-alert` 숨김, 3단계 요약 카드 제거로 인해 `tests/editor.test.mjs`, `tests/workflow.test.mjs`, `tests/sound.test.mjs`, `tests/device.test.mjs`의 팝오버·인증 대기 헬퍼를 함께 갱신해야 한다.
- **후속 연계**: 4단계 `메인화면`의 2행 8열 `메인 워크벤치` 타일은 후속 스펙에서 실시간 구간 수집·AI 음향 분석·X32 조정안 검토 영역으로 그대로 확장할 수 있다.
