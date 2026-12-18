# 구현 플랜 — SPEC-005: 원하는 소리 목표 설정

- 관련 스펙: [spec.md](./spec.md) | [adr.md](./adr.md)

> 작업 순서와 체크박스만 적는다. 코드 샘플이나 ERD는 넣지 않는다.

## 작업 목록
- [x] 1. `bridge.py`에 `소리 목표` 상수, 하위 필드 타입·양방향 1:1 정합성 검증, 증상 표준 순서·자유 메모 줄바꿈·유니코드 200자 정규화, 구버전 `load_store()` 키 부재(`'soundGoal' not in data`) 보정과 `PUT` 필수 검증 분리를 구현하고 정적 자산 허용 목록에 `/dist/sound.js`를 추가한다.
- [x] 2. `src/store.ts`에 `소리 목표` 타입 정의와 `예배 프로필` 저장 요청 형식을 확장한다.
- [x] 3. `src/sound.ts`를 구현해 현장·온라인 독립 편집, 5종 대표 사운드 형식과 4개 세부 조절 축 양방향 동기화, `직접 설정` 읽기 전용 표시, 7종 피하고 싶은 증상 표준 순서 관리, 자유 메모 정규화 기준 유니코드 글자 수 표시·검증을 제공한다.
- [x] 4. `index.html`과 `app.css`의 원하는 소리 작업 단계를 구현한다. `SPEC-003-AC9` 요약 카드(`[data-summary="room|profile|connection"]`)를 유지하고 전용 상태 영역, 저장·새 예배 프로필로 저장 대화상자, 장비 체크 이동 안내, `textarea` 포함 44×44 CSS 픽셀 규칙과 PC·태블릿 반응형 화면 구성을 반영한다.
- [x] 5. `src/inputs.ts`와 `src/app.ts`를 연동해 2·3단계 통합 저장·복제·불러오기·삭제·미저장 경고, 미인증 우선 안내, 무효 `lastProfileId` 자동 복원 시 기본 소리 목표 초기화, `#step-meta-sound` 요약 및 툴팁 갱신을 연결한다.
- [x] 6. 기존 테스트 인프라를 동기화한다. `tests/editor.test.mjs` 정적 자산 허용 목록에 `dist/sound.js`를 추가하고, `tests/workflow.test.mjs`·`tests/device.test.mjs` 모의 저장소(`soundGoal` 누락 `PUT` 거부 포함)와 `tests/test_bridge.py`·`tests/test_launch.py` 프로필 픽스처에 `소리 목표`를 반영한다.
- [x] 7. `bridge.py` 단위·API 테스트 작성 (`SPEC-005-AC11`, `SPEC-005-AC12`, `SPEC-005-AC13`, `SPEC-005-AC14`, `SPEC-005-AC15`, `SPEC-005-AC16`, `SPEC-005-AC23`, `SPEC-005-AC24`, `SPEC-005-AC25`, `SPEC-005-AC26`, `SPEC-005-AC34`, `SPEC-005-AC35`, `SPEC-005-AC39`, `SPEC-005-AC42`, `SPEC-005-AC43`, `SPEC-005-AC44`)
- [x] 8. 웹 화면 통합 테스트 작성(`textarea` 포함 44×44 CSS 픽셀 검사 확장 포함: `SPEC-005-AC1`, `SPEC-005-AC2`, `SPEC-005-AC3`, `SPEC-005-AC4`, `SPEC-005-AC5`, `SPEC-005-AC6`, `SPEC-005-AC7`, `SPEC-005-AC8`, `SPEC-005-AC9`, `SPEC-005-AC10`, `SPEC-005-AC11`, `SPEC-005-AC17`, `SPEC-005-AC18`, `SPEC-005-AC19`, `SPEC-005-AC20`, `SPEC-005-AC21`, `SPEC-005-AC22`, `SPEC-005-AC23`, `SPEC-005-AC26`, `SPEC-005-AC27`, `SPEC-005-AC28`, `SPEC-005-AC29`, `SPEC-005-AC30`, `SPEC-005-AC31`, `SPEC-005-AC32`, `SPEC-005-AC33`, `SPEC-005-AC34`, `SPEC-005-AC36`, `SPEC-005-AC37`, `SPEC-005-AC38`, `SPEC-005-AC40`, `SPEC-005-AC41`, `SPEC-005-AC42`, `SPEC-005-AC44`, `SPEC-005-AC45`, `SPEC-005-AC46`)
- [x] 9. 기존 전체 테스트(`SPEC-001`~`SPEC-004`) 회귀 통과를 확인한다.
- [x] 10. 이해 리포트 및 퀴즈 생성 (`reports/SPEC-005_sound-goal.md`)
