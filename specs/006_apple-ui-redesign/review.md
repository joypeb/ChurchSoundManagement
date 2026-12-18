# 스펙 리뷰 — SPEC-006

- 리뷰 대상: [spec.md](./spec.md) | [adr.md](./adr.md) | [plan.md](./plan.md) (교차 검증: [glossary.md](../../domain/glossary.md) | [rules.md](../../domain/rules.md) | [DESIGN-apple.md](../../DESIGN-apple.md) | [2026-12-18_apple-ui-redesign.md](../../ideas/2026-12-18_apple-ui-redesign.md) | `SPEC-001`~`SPEC-005`)
- 작성 모델: Gemini 4 Neon High (spec-writer)
- 리뷰 모델: Gemini Pro (spec-reviewer)
- 리뷰 날짜: 2026-12-18
- 판정: 수정 후 진행 (2차 재검토 및 `F-01`~`F-08`·`R2-1`~`R2-2` 반영 완료)

## 점검 항목
1차 초안 판정은 `재검토 필요`였다(`F-01`~`F-08`). 수정본(`SPEC-006-AC1`~`SPEC-006-AC57`)에 대한 2차 독립 재검토에서 1차 지적 8건(높음 4건, 중간 3건, 낮음 1건)이 모두 `spec.md`, `adr.md`, `plan.md`에 실질적으로 반영·해소되었음을 확인했다. 핵심 아키텍처·선행 스펙 호환성·평면도 기하·반응형 기준이 충족되어 판정을 **`수정 후 진행`**으로 상향하며, 구현 시 `R2-1`~`R2-2`(낮음 2건)의 국소 사항만 주의·반영하면 된다.

- [x] `spec.md`에 구현 방법(How)이 섞이지 않았는가 — CSS Grid 열 분할(`12열 그리드`, `9열/3열`, `4:4:4`, `8:4`, `6:6`), `포인터 통과`, `요약 카드 제거` 표현이 관찰 가능한 비율(`다열 Bento 구성`, `3:1`, `1:1:1`, `2:1`, `1:1`)과 행위로 치환되었다(`F-05` 해소).
- [x] 모든 요구사항에 RFC 2119 요구 수준과 명확한 주어가 있는가 — 전 요구사항·AC(`SPEC-006-AC1`~`AC57`)가 `시스템은` 또는 `편집기는` 능동 주어와 RFC 2119 한국어 고정 표현을 준수한다(`AC21`·`AC25`·`AC41`의 경미한 복합 문장 다듬기만 `R2-2`로 권고).
- [x] 수용 기준(`SPEC-006-AC1`~`SPEC-006-AC57`)이 테스트 가능한 형태인가 — `1080 CSS 픽셀` 단일 중단점 통일(`AC4`~`AC6`), 너비·높이 각 `44 CSS 픽셀` 명시(`AC7`, `AC39`), 1차에서 누락되었던 2단계 프로필 설정(`AC44`), 태블릿 수준 막대(`AC51`), 3단계 하단 저장 분기(`AC26`~`AC28`), `RULE-001`·`002`(`AC38`), 공간 회전 화살표 숨김(`AC40`), 각도 입력 연동(`AC43`), 메인화면 이동 버튼·6종 범례·전체 확인(`AC54`)이 모두 추가되고 `plan.md` 1~8번에 빠짐없이 연결되었다.
- [x] `domain/glossary.md`, `domain/rules.md`와 용어·불변식이 일치하는가 — 표준 용어(`예배 프로필`, `문맥형 속성 패널`, `단계 목차`, `직접 입력 역할명`, `십자 보조선`, `컨텍스트 메뉴`, `제어 센터`, `하단 고정 바`)로 통일되었고 금지 동의어가 없으며 `RULE-001`~`RULE-003`과 충돌하지 않는다.
- [x] 누락된 예외 케이스나 경계 조건이 없는가 — 2단계 `예배 프로필 설정` 타일, `isNewProfileDraft` 초안 이름/식별자/`__draft__` 구분, 전역 `#ctx-pop` `#global-status` 피드백, `#auth`·`nav button`·`#snap`·`url(#seats)`·`#overlay` 라벨 등 기존 테스트 호환, `resizeDirs` 8방향 및 `#reset`의 `editing = false` 전환, `1201px` 2열 `.ch-row` 폭·`375×900` 모바일 클램핑이 모두 반영되었다.

## 발견 사항 (Findings)

### 1차 리뷰 (`재검토 필요`) — 2차 검증 결과
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 높음 | `spec.md` L58·L64-65·L79-81·L111·`AC14`·`AC16`·`AC18`, `adr.md` L25·L28·L31-34, `plan.md` L9·L11 | **F-01**: 2단계 `예배 프로필 설정` 영역(`#profile-name`, `#profile-room`, `#load`, `#note`) 누락, `isNewProfileDraft`의 이름/연결 공간(`currentRoomId`)/`#profile-select` 충돌, 전역 `#ctx-pop` 크로스-스텝 오류 비가시성 및 3단계 하단 저장 사전 검증 조건 누락 | 해소됨 (2차 확인). `spec.md` L111·`AC44` 및 `plan.md` 2·4번에 2단계 타일 반영, `EditorApi.getCurrentRoomId()`·`__draft__` sentinel·`getProfileName()` 초안 반환(`adr.md` L31·L33), `#global-status` 전역 알림(`spec.md` L58·`AC14`, `adr.md` L25), 3단계 사전 검증 분기(`spec.md` L79-81·`AC26`-`AC28`, `adr.md` L34) 반영 완료 |
| 높음 | `spec.md` L23-24, `adr.md` L23·L26·L38·L44·L49-54, `plan.md` L9·L12·L14 | **F-02**: `#auth` `인증 완료` 가시성 대기(`sound.test.mjs`·`workflow.test.mjs`·`device.test.mjs`), `nav button`·`#snap`·`#space/#props`·`url(#seats)`·`#overlay` 라벨·`#rows .row` vs 뱅크 헤더·`SPEC-003-AC9` 4단계 대체 범위 등 기존 테스트 파괴 요소 누락 | 해소됨 (2차 확인). `#cc-btn[data-auth-state="ok"]`·`#cc-auth` 대기/팝오버 헬퍼 전환 계획(`adr.md` L26·L50-54, `plan.md` 7번), `<div id="step-nav">`·`<nav aria-label="배치 추가">`·`<input id="snap">`·`#space`/`#props`·`url(#seats)`·`#overlay` 라벨·`.bank-head` 보존(`adr.md` L23·L38·L44), 4단계 `[data-summary="profile"]` 병기(`spec.md` L24, `adr.md` L49) 반영 완료 |
| 높음 | `spec.md` L93-94·L98·`AC34`·`AC37`, `adr.md` L40-42, `plan.md` L12 | **F-03**: 변 중앙 핸들 추가 시 `signs[i]` 인덱스 초과 예외 위험, `#reset` 클릭 시 `editing = false` 미전환, `44×44` 회전 화살표와 아래 변 중앙 리사이즈 핸들 터치 간섭 및 `.sel-handle-sq` 히트 영역 미정의, `AC26` 조건 모호 | 해소됨 (2차 확인). 4모서리 `signs` 보존 및 8방향 `resizeDirs` 분리(`adr.md` L40), `$('reset').onclick` `editing = false` 전환(`adr.md` L40, `plan.md` 5번), `.sel-handle-sq` `28×28` 히트 영역·`turn` 앞 배치(`adr.md` L41), `turn` `56×44` 상향 히트 사각형 비중첩 배치(`adr.md` L42), `spec.md` L93-94·`AC34` 조건 분리 완료 |
| 높음 | `spec.md` L40·L44·L104·`AC4`~`AC7`·`AC57`, `adr.md` L20-21·L45-46, `plan.md` L8·L15 | **F-04**: `1081~1200px` 그리드 모순, `AC7` 너비·높이 각 44px 명시 누락(프로토타입 `32~40px`), `1201px` 2열 `.ch-row` 고정 트랙 및 `375px` 모바일 가로 넘침 함정 | 해소됨 (2차 확인). `> 1080px` 단일 12열 그리드 통일(`spec.md` L40·`AC4`, `adr.md` L20), 너비·높이 각 44px 강제(`spec.md` L44·`AC7`, `adr.md` L21), `.ch-row` 최소 트랙 `382px` 축소(`adr.md` L45), 모바일 말줄임·팝오버 클램핑(`adr.md` L46), 열린 팝오버 `44×44` 및 `1201px`·`375×900` 테스트(`plan.md` 8번) 반영 완료 |
| 중간 | `spec.md` 전반 | **F-05**: `spec.md` 구현 방법(`12열 그리드`, `9열/3열`, `4:4:4`, `8:4`, `6:6`, `포인터 통과`, `요약 카드 제거`) 혼입, 사물 주어, 복수 요구 결합 및 `glossary.md` 용어 축약·변형 | 해소됨 (2차 확인). 구현 용어를 비율·행위로 치환, 전 문장 `시스템은`/`편집기는` 능동 주어 및 표준 용어(`예배 프로필`, `문맥형 속성 패널`, `단계 목차`, `직접 입력 역할명`)로 통일 완료(`AC21`·`AC25`·`AC41` 경미한 결합 문장만 `R2-2` 참조) |
| 중간 | `spec.md` L54·L56-57·L70-71·L118-119·L128·`AC12`-`AC13`·`AC26`-`AC28`·`AC38`·`AC40`·`AC43`·`AC51`·`AC54`, `adr.md` L37 | **F-06**: 핵심 요구사항 AC 누락, `JSON 백업` 모호성, 스피커 3종 색상(`sub` 다크 배경 대비) 및 4단계 범례 불일치, 미인증 `#cc-pop` 표시(`L70` vs `AC21`) 및 필터 카운트 조건 오류 | 해소됨 (2차 확인). 누락 AC(`AC13`, `AC26`-`AC28`, `AC38`, `AC40`, `AC43`, `AC51`, `AC54`) 전수 추가, `JSON 내보내기·가져오기` 명시(`L54`, `AC12`), 6종 다크/라이트 색상(`서브 스피커` `#8e8e93` 포함) 및 4단계 6종 범례 통일(`adr.md` L37, `spec.md` L128), `L70`-`L71`·`L118`-`L119` 분리 완료 |
| 중간 | `adr.md` L36·L38-39·L42·L47, `plan.md` L11-12 | **F-07**: 오목 다각형 `#crosshair` 클리핑, `turn` 라벨 회피 연동, `UMIK-1` 선택 원 반지름 및 `.item` 투명 히트 영역 보존, 프로토타입 `'설교'`·가짜 미터 루프 배제 미명시 | 해소됨 (2차 확인). `#boundary` 클리핑(`adr.md` L36), `labelX` 연동(`adr.md` L42), `UMIK-1` `r = 0.4`·`<rect class="ring" fill="transparent"/>` 보존(`adr.md` L38-39), `'설교'`·더미 루프·하드코딩 상태 배제(`adr.md` L47, `plan.md` 4번) 반영 완료 |
| 낮음 | `spec.md` L22, `adr.md` L23·L32 | **F-08**: `SPEC-003-AC1` 인용 누락, `#profile-create-dialog` 취소 시 동작·생성 후 현재 단계 유지 규칙, `#step-nav .step-btn .step-head` 보존 미명시 | 해소됨 (2차 확인). `spec.md` L22 `SPEC-003-AC1` 명시, `adr.md` L23(`.step-btn`·`.step-head`) 및 L32(취소 시 모달 닫힘·현재 단계 유지) 반영 완료 |

### 2차 재검토 추가 발견 사항 (`수정 후 진행`)
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 낮음 | `adr.md` L36·L38, `src/editor.ts` L194, `tests/editor.test.mjs` L152 | **R2-1**: 현재 `src/editor.ts` L194는 `<clipPath id="boundary">`를 항목 선택 시(`overlay(p)`)에만 생성한다. `#crosshair`에 `clip-path="url(#boundary)"`를 적용할 때 `selected === -1` 상태에서도 클리핑이 동작하고 `id="boundary"`가 중복되지 않도록 `<clipPath id="boundary">`를 `<defs>`로 옮겨 `floor()`에서 갱신해야 한다(동시에 `#overlay` 내부 `<g clip-path="url(#boundary)">${beam}${lines}</g>`는 유지해야 `tests/editor.test.mjs` L152가 통과함). | 반영됨 (`adr.md` L36, `plan.md` 5번) |
| 낮음 | `adr.md` L46·L53, `src/app.ts` L137·L139, `spec.md` `AC21`·`AC25`·`AC41` | **R2-2**: ① `375×900` 모바일에서 `src/app.ts` L137·L139의 `'← 이전: 공간 설정'`·`'다음: 원하는 소리 →'` 버튼 문구 길이에 `white-space: nowrap`을 그대로 두면 `.bottom-actions` 3개 버튼이 `375px`를 넘칠 수 있으므로 `≤ 600px`에서 패딩 축소·줄바꿈 허용 또는 균등 축소를 적용한다. ② `tests/workflow.test.mjs` L635~651 갱신 시 `#pair`·`#shutdown` 가시성/44px 검사 전 `#cc-btn` 열기를 빠뜨리지 않는다. ③ `spec.md` `AC21`·`AC25`·`AC41`의 두 조건 병렬 문장은 필요 시 3절처럼 단문으로 분리해 두면 가독성이 더욱 깔끔하다. | 반영됨 (`adr.md` L46·L53, `plan.md` 1번; AC 문장은 의미 명확해 원문 유지) |

---

## 리뷰 범위 및 한계 (Coverage & Limitations)
- **검토 대상 문서**: `AGENTS.md`, `_templates/review.md`, `domain/glossary.md`, `domain/rules.md`, `DESIGN-apple.md`, `ideas/2026-12-18_apple-ui-redesign.md`, 1차·2차 `specs/006_apple-ui-redesign/{spec.md,adr.md,plan.md}`, 선행 스펙 `specs/001_room-editor/spec.md`, `specs/002_device-inputs/spec.md`, `specs/003_unified-workflow-storage/{spec.md,review.md}`, `specs/004_oneclick-launch-pairing/spec.md`, `specs/005_sound-goal/{spec.md,review.md}`.
- **대조한 코드·프로토타입·테스트**: `index.html`, `app.css`, `pair.html`, `package.json`, `bridge.py`, `src/app.ts`, `src/model.ts`, `src/editor.ts`, `src/inputs.ts`, `src/sound.ts`, `src/store.ts`, `prototypes/apple-design-ui.html`, `prototypes/inputs.html`, `tests/editor.test.mjs`, `tests/workflow.test.mjs`, `tests/sound.test.mjs`, `tests/inputs.test.mjs`, `tests/device.test.mjs`, `tests/test_bridge.py`, `tests/test_launch.py`.
- **한계**: 정적 문서·코드 교차 리뷰로, 실제 테스트 스위트 실행이나 브라우저 렌더링 계측은 수행하지 않았다.
