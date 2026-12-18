# AGENTS.md

이 파일은 이 프로젝트에서 작업하는 모든 AI 에이전트가 따라야 하는 작업 규칙이다.

---

## 1. 디렉터리 구조

| 경로 | 역할 | 파일명 규칙 | 템플릿 |
|---|---|---|---|
| `domain/` | 프로젝트 고유 용어(보편 언어)와 도메인 불변식 | `glossary.md`, `rules.md` | 직접 갱신 |
| `DESIGN-apple.md` | 프로젝트 공통 UI/UX 디자인 기준 (Apple Design System) | `DESIGN-apple.md` | 직접 갱신 |
| `ideas/` | 아이디어 초안 및 검증 기록 | `YYYY-MM-DD_<slug>.md` | `_templates/idea.md` |
| `specs/` | 개발 기준 문서(SDD) 허브 | `NNN_<english-slug>/` (`spec.md`, `adr.md`, `plan.md`, `review.md`) | `_templates/spec.md`, `adr.md`, `plan.md`, `review.md` |
| `reports/` | 작업 완료 후 로직 이해 리포트 및 퀴즈 5개 | `SPEC-NNN_<english-slug>.md` | `_templates/report.md` |
| `history/` | AI 대화 핵심 로그 (Git 추적) | `YYYY-MM-DD/NN_<slug>.md` | `_templates/history.md` |
| `_templates/` | 새 문서 작성 시 반드시 참고하는 템플릿 | — | — |

- 새 문서를 생성할 때는 **반드시** `_templates/`의 해당 템플릿 구조를 그대로 따른다.
- `specs/` 하위 폴더명은 **영문 소문자 + 하이픈(`NNN_english-slug`)**만 사용한다. (예: `001_channel-preset`)
- `README.md`나 `INDEX.md` 같은 수동 목차 파일은 만들지 않는다. 탐색은 `rg`와 `SPEC-NNN` ID로 해결한다.

---

## 2. 단일 ID 표기 규칙

프로젝트 전체의 모든 문서·로그·테스트는 아래 ID 형식만 사용한다. 변형 표기(`spec-001`, `SPEC 001`, `#001`)는 금지한다.

| 대상 | 표기 형식 | 예시 |
|---|---|---|
| 스펙 폴더 | `NNN_<english-slug>` | `specs/001_channel-preset/` |
| 스펙 ID | `SPEC-NNN` | `SPEC-001` |
| 수용 기준 / 테스트 연결 | `SPEC-NNN-ACn` | `SPEC-001-AC1` |
| history 태그 | `[SPEC-NNN]` `[유형]` | `[SPEC-001][decision]` |

`history/` 유형 태그는 4개만 사용한다: `[decision]`, `[idea]`, `[domain]`, `[bug]`.

---

## 3. AI 탐색 순서 및 `rg` 사용법

작업 시작 시 컨텍스트 낭비를 막기 위해 아래 순서를 따른다.

1. `domain/glossary.md`, `domain/rules.md`를 먼저 읽는다.
2. UI/UX 설계·스타일·레이아웃 작업 시 프로젝트 루트의 `DESIGN-apple.md`를 반드시 참고해 색상·타이포그래피·반경·컴포넌트 기준을 따른다.
3. 작업 대상 `specs/NNN_<slug>/`의 `spec.md`, `adr.md`, `plan.md`를 읽는다.
4. `history/`와 `ideas/`는 기본 읽기 대상에서 제외한다. 과거 맥락이나 결정 이유가 필요할 때만 `rg`로 검색한다.

```bash
rg "SPEC-001"                      # 스펙·아이디어·과거 논의·테스트 전체 추적
rg "\[SPEC-001\]" history/         # 특정 스펙의 과거 세션 결론만 추출
rg "\[decision\]" history/         # 프로젝트 전체 주요 결정 훑어보기
rg "SPEC-001-AC1"                  # 특정 수용 기준을 검증하는 테스트 위치 찾기
```

---

## 4. 문서 작성 표준 (한국어 RFC 2119 + ASD-STE100)

### 4.1 적용 범위
- **`spec.md`**: RFC 2119 요구 수준 키워드 + ASD-STE100 명확 문장 원칙을 **엄격 적용**한다.
- **`adr.md`, `plan.md`**: ASD-STE100 **명확 문장 원칙만** 적용한다. (RFC 2119 키워드는 제약 조건 등 꼭 필요할 때만 사용)

### 4.2 RFC 2119 한국어 고정 표현 (`spec.md` 필수)
| 키워드 | 한국어 고정 표현 | 의미 |
|---|---|---|
| `MUST` | 반드시 ~해야 한다 (MUST) | 절대 필수 요구사항 |
| `MUST NOT` | 반드시 ~해서는 안 된다 (MUST NOT) | 절대 금지 |
| `SHOULD` | ~하는 것을 권장한다 (SHOULD) | 타당한 예외 사유 없으면 준수 |
| `SHOULD NOT` | ~하지 않는 것을 권장한다 (SHOULD NOT) | 예외 허용 시 영향 검토 필요 |
| `MAY` | ~할 수 있다 (MAY) | 순수 선택 사항 (`~가능하다`와 혼용 금지) |

### 4.3 ASD-STE100 한국어 4원칙 (`spec.md`, `adr.md`, `plan.md` 공통)
1. **한 문장, 한 요구사항**: 20어절 이내로 끊어 쓰고 접속사로 조건을 겹치지 않는다.
2. **능동태와 명확한 주어**: "거부된다" 대신 "시스템은 요청을 반드시 거부해야 한다 (MUST)."로 쓴다.
3. **한 개념, 한 용어**: `domain/glossary.md`에 정의된 용어만 쓰고 동의어를 혼용하지 않는다.
4. **조건 선행, 모호한 수식어 금지**: "빠르게", "적절히" 금지. 조건을 문장 앞에 두고 수치·기준을 명시한다.

---

## 5. SDD 개발 워크플로우

1. **아이디어 (`ideas/`)**: 필요 시 초안·검증을 기록하고, 스펙으로 승격하면 상단에 `specs/NNN_<slug>/spec.md` 링크를 남긴다.
2. **스펙 작성 (`specs/NNN_<slug>/`)**:
   - `spec.md`: **무엇을** 만들지만 쓴다(구현 방법 금지). 모든 수용 기준에 `SPEC-NNN-ACn` ID를 붙인다.
   - `adr.md`: **왜** 이렇게 결정했는지 주요 설계 결정만 남긴다(맥락 → 결정 → 버린 대안 → 결과). 사소한 결정은 쓰지 않는다.
   - `plan.md`: **어떤 순서로** 구현할지 체크박스 목록만 적는다(코드 샘플·ERD 금지).
3. **크로스 모델 리뷰 (`specs/NNN_<slug>/review.md`)**:
   - 구현 전에 스펙을 작성한 모델과 **다른 모델**로 `spec.md`, `adr.md`, `plan.md`를 리뷰한다.
   - 모호한 요구사항, 누락된 예외, 도메인 규칙 충돌 여부를 `review.md`에 남기고 반영한다.
4. **구현 및 테스트**:
   - `plan.md` 순서대로 구현하고 완료 항목을 체크한다.
   - 모든 수용 기준 테스트의 이름 또는 주석에 `SPEC-NNN-ACn`을 반드시 표기한다.
5. **이해 리포트 및 퀴즈 (`reports/SPEC-NNN_<slug>.md`)**:
   - 작업 완료 후 `_templates/report.md`에 따라 사람이 코드를 이해할 수 있는 해설 리포트와 **퀴즈 5개**를 생성한다.
   - 해설 원칙: 변경보다 **맥락** 먼저 → 세부보다 **직관** 먼저 → 파일 순서가 아닌 **이야기(추론) 순서**.
   - 사용자가 퀴즈를 틀리면 이유를 설명하고 다시 읽을 섹션을 안내한다.

---

## 6. `history/` 기록 규칙

- **언제 업데이트하는가**: 단순 질의응답에는 쓰지 않는다. **결정, 스펙·코드·도메인 변경, 새 아이디어 확정**이 발생한 턴에만 **1~2줄 append**한다.
- **세션 파일명**: 같은 날짜 폴더(`history/YYYY-MM-DD/`) 안에서 새 세션마다 번호를 증가시킨다(`01_<slug>.md`, `02_<slug>.md`). 기존 세션 파일을 덮어쓰지 않는다.
- **한 줄 = 한 결론 포맷** (`rg` 결과만 보고 파일을 열지 않도록 결론과 링크를 한 줄에 담는다):
  ```markdown
  - [SPEC-001][decision] 프리셋은 예배 유형별로 분리 저장 확정 → specs/001_channel-preset/adr.md
  ```
- 토큰 절약을 위해 대화 전문을 복사하지 말고 결론과 연결 경로만 남긴다.
