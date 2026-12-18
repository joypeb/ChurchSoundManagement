# ADR — SPEC-005: 예배 프로필 통합 소리 목표 스키마, 양방향 형식 동기화 및 3단계 저장 통합

- 상태: 제안됨
- 날짜: 2026-12-18
- 관련 스펙: [spec.md](./spec.md)

> 주요 설계·기술 결정만 짧게 기록한다. 사소한 구현 선택은 적지 않는다.

## 1. 맥락 (Context)
- `SPEC-003`과 `SPEC-004`로 네 작업 단계의 단일 웹 화면, 내부 저장소(`data/store.json`), 로컬·원격 세션 인증이 완성되었다.
- 3번째 작업 단계(`원하는 소리`)는 현재 요약 카드와 준비 중 안내만 표시한다.
- 4번째 작업 단계(`메인화면`)의 AI 분석에 앞서 현장(객석)과 온라인(방송) 두 음향 경로의 목표 소리 기준을 예배별로 저장해야 한다.
- 기존 `data/store.json`에는 `soundGoal` 항목이 없는 `예배 프로필`이 이미 저장되어 있을 수 있다.
- 운영자는 2단계(`장비 체크`)와 3단계(`원하는 소리`)를 오가며 한 예배 프로필을 편집하고 어느 단계에서든 저장할 수 있어야 한다.

## 2. 결정 (Decision)
- **`예배 프로필` 내부 `soundGoal` 스키마와 한국어 표준 값 저장**: `data/store.json`의 각 `ProfileEntry`에 `soundGoal: { hall, online }` 필드를 통합한다. 각 음향 경로 객체는 `{ style, axes: { tone, space, balance, dynamics }, symptoms, memo }`로 구성한다. 객체 속성 키는 기존 `settings` 규약에 맞춰 영문을 쓰고, 선택지 값은 기존 `ROLES`(`'리드 보컬'`, `'미할당'`) 규약과 동일하게 한국어 표준 문구를 저장한다. 모든 하위 필수 키(`style`, `axes`, 4개 축 키, `symptoms`, `memo`)의 존재와 타입을 검증하고, 정의되지 않은 여분 키는 기존 `validate_settings()`와 동일하게 제거(strip)한다.
- **구버전 `store.json` 읽기 하위 호환과 `PUT` 필수 검증 분리**: `bridge.py`의 `validate_profile(entry_id, data, allow_missing_sound_goal=False)`에서 읽기와 저장 계약을 명확히 분리한다. `load_store()`에서는 `allow_missing_sound_goal=True`로 `'soundGoal' not in data`인 구버전 `data/store.json`을 오류 없이 기본 `soundGoal`(`예배 균형형`, 빈 `symptoms`, 빈 `memo`)로 메모리 내 보정하며 `GET /api/store` 조회만으로 기존 파일을 수정하지 않는다(`data.get('soundGoal') is None` 대신 키 존재 여부로 명시적 `null`과 구분한다). 반면 `PUT /api/store/profiles/<pid>`에서는 `allow_missing_sound_goal=False`로 `soundGoal` 누락 시 400 오류를 반환해 기존 저장본의 `소리 목표`가 실수로 초기화되는 위험을 차단한다. `soundGoal` 키가 명시되었으나 `null`이거나 무효한 경우는 읽기와 저장 모두 거부한다(`PUT` 400, `load_store()` `StoreCorruptError` 500). 프론트엔드 `validateProfileEntry()` 역시 불러오기(`saving=false`)에서만 구버전 부재를 보정하고 저장(`saving=true`)에서는 필수로 검증한다.
- **양방향 1:1 정합성, 증상 표준 순서, 자유 메모 유니코드 기준 정규화**:
  - 5종 대표 사운드 형식의 4개 축 조합은 서로 모두 다르므로, 축 수정 결과가 5종 중 하나와 일치하면 `style`을 해당 형식으로 복귀시키고 모두 다르면 `'직접 설정'`으로 표시한다. `'직접 설정'`은 클릭할 수 없는 상태 배지(읽기 전용)로 표시하고, `bridge.py`도 1:1 불변식을 400으로 강제한다.
  - `symptoms`는 중복 없는 7종 부분집합으로 검증한 뒤 정의된 7종 표준 순서로 정렬해 저장·비교한다(`isDirty` 오작동 방지).
  - `memo`는 `\r\n`·`\r`을 `\n`(LF)으로 통일해 연속 내부 줄바꿈을 유지한 채 앞뒤 공백·줄바꿈을 제거하고, 유니코드 코드 포인트 수(`len(s)` / `[...s].length`) 0~200자 이하를 강제한다. `<textarea>`에 `maxlength` 속성을 두지 않아 UTF-16 불일치와 201자 자동 잘림을 막으며, 실시간 카운터는 정규화 후 유니코드 코드 포인트 수(`n / 200`)를 표시해 저장 검증 기준과 항상 일치시킨다.
- **프론트엔드 모듈 분리(`src/sound.ts`), 인증 우선 검증, 3단계 전용 상태 영역**:
  - `src/sound.ts`가 3단계 편집·검증·정규화를 담당하고, `bridge.py`의 `STATIC_FILES`와 `tests/editor.test.mjs` 정적 허용 목록에 `dist/sound.js`를 추가한다.
  - `src/inputs.ts`는 `formSnapshot()`과 `putProfile()`에 `soundGoal`을 포함해 2·3단계가 단일 `예배 프로필` 미저장 상태(`isDirty`), 확인 대화상자, 자동 복원, 인증 만료 보호를 공유한다. `autoRestore`에서 `lastProfileId`가 무효이고 `!isDirty()`이면 `resetBlankForm()`으로 기본 `소리 목표`를 보장한다.
  - `saveProfile()`은 클라이언트 `validateProfileEntry(..., true)`보다 먼저 `!ctx.authenticated()`를 검사해 미인증 방송 PC에서 `인증 필요` 안내를 우선 표시한다.
  - `#step-sound` 내부에 `SPEC-003-AC9` 요약 카드(`[data-summary="room|profile|connection"]`)를 그대로 유지하고, 전용 상태 영역(`#sound-note`, `role="status"`)과 오류 시 표시하는 `장비 체크로 이동` 버튼을 둔다.
- **3단계 저장과 `새 예배 프로필로 저장` 통합 흐름**:
  - 3단계에 `저장`과 `새 예배 프로필로 저장` 버튼을 둔다. 선택된 예배 프로필이 있으면 `저장`은 기존 식별자로 덮어쓰고, 미선택 상태이면 `저장`도 `새 예배 프로필로 저장` 대화상자(1~60자 이름 검증, 2단계 프로필 이름 초기 제안)를 열어 이름을 확인받고 새 예배 프로필을 생성한다.
  - 선택된 예배 프로필 덮어쓰기(`저장`)는 인증 여부, 2단계 프로필 이름, `입력 설정`을 검증해 실패 시 전용 상태 영역에 오류 원인과 `장비 체크로 이동` 버튼을 표시한다. 미선택 `저장`과 `새 예배 프로필로 저장`은 인증 여부와 2단계 `입력 설정`만 사전 검증해 실패 시 대화상자를 열지 않고 `장비 체크로 이동` 버튼을 표시하며, 대화상자 제출 시 새 이름(1~60자) 오류는 대화상자 내부에 표시한다. 생성 성공 시 새 예배 프로필로 선택 전환하고 미저장 상태를 해제한다.
- **PC·태블릿 44×44 CSS 픽셀 기준 및 단계 목차 요약**:
  - `app.css`의 공통 44×44 CSS 픽셀 규칙에 `textarea`를 추가하고, `tests/workflow.test.mjs`의 크기 검사 대상을 `button, input, select, textarea`로 확장한다. PC(1280×800)는 현장·온라인 2열, 태블릿(768×1024)은 가로 넘침 없는 1열로 배치한다.
  - `#step-meta-sound`에는 `현장 {형식} · 온라인 {형식}`을 표시하고 `.step-meta`의 1줄 말줄임을 유지하되 `title` 속성에 전체 문구를 제공해 좁은 화면에서도 전체 요약을 확인할 수 있게 한다.

## 3. 버린 대안 (Rejected Alternatives)
- **`PUT /api/store/profiles/<pid>`에서도 `soundGoal` 생략 시 기본값 보정 허용**: 기존 `소리 목표`를 저장해 둔 예배 프로필을 불완전한 API 요청이 덮어쓸 때 경고 없이 기본값으로 초기화되는 데이터 손실 위험이 있다. 구버전 호환은 `load_store()` 읽기 경로에만 한정하는 편이 안전하다.
- **미선택 상태에서 3단계 `저장` 시 2단계 숨김 이름(`기본 예배`)으로 즉시 저장**: 운영자가 3단계 화면에서 이름을 확인하지 못한 채 `기본 예배`로 중복 생성될 수 있다. 미선택 `저장`을 이름 확인 대화상자로 통합하면 의도가 명확해진다.
- **`<textarea maxlength="200">`으로 UI 길이 제한**: JS/HTML `maxlength`는 UTF-16 코드 단위 기준이라 이모지 입력 시 백엔드 `len(s)`와 불일치하고 201자 검증 거부 흐름도 확인할 수 없다.
- **축 수동 수정 후 5종 조합으로 돌아와도 `직접 설정` 유지**: 되돌린 뒤에도 `직접 설정`과 미저장 표시가 남아 운영자 혼란과 스키마 모순이 생긴다.
- **소리 목표를 `data/store.json`의 별도 최상위 목록으로 분리**: 예배 프로필과 소리 목표를 따로 관리해야 해 운영자 동선과 참조 무결성 비용이 늘어난다.

## 4. 결과 (Consequences)
- **긍정적**: 구버전 `data/store.json`을 안전하게 보정하면서 신규 저장 경로의 데이터 유실 위험을 차단한다. 2·3단계가 단일 `예배 프로필` 생명주기와 미인증 우선 안내를 일관되게 공유하며, 이모지·줄바꿈·증상 순서 경계에서 프론트·백엔드 동작이 일치한다.
- **부정적 / 제약**: `PUT`에서 `soundGoal`을 필수로 검증하고 `GET /api/store`가 구버전 프로필을 보정해 반환하므로, 기존 `tests/test_bridge.py`, `tests/test_launch.py`, `tests/workflow.test.mjs`, `tests/device.test.mjs`의 픽스처와 모의 저장소를 함께 갱신해야 한다.
- **후속 연계**: 4단계 `메인화면` 스펙에서는 복원된 `예배 프로필`의 `soundGoal`과 X32·UMIK-1·USB 방송 입력 측정값을 함께 AI 분석 입력으로 사용한다.
