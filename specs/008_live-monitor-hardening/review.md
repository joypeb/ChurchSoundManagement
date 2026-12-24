# 스펙 리뷰 — SPEC-008

- 리뷰 대상: [spec.md](./spec.md) | [adr.md](./adr.md) | [plan.md](./plan.md) (교차 검증: [AGENTS.md](../../AGENTS.md) | [_templates/review.md](../../_templates/review.md) | [glossary.md](../../domain/glossary.md) | [rules.md](../../domain/rules.md) | [2026-12-23_live-monitor-hardware-verification.md](../../ideas/2026-12-23_live-monitor-hardware-verification.md) | `SPEC-007` 문서 4종 | 현재 코드·테스트 `main`/`bff0651`·`da0f804`)
- 작성 모델: Codex GPT-6.3-Astra (spec-writer)
- 리뷰 모델: Gemini 4 Neon High (spec-reviewer)
- 리뷰 날짜: 2026-12-23
- 판정: 승인 (2차 재검토 완료 — 1차 `F-01`~`F-06` 전체 해소 확인)

## 점검 항목
1차 초안 판정은 `재검토 필요`였다(`F-01`~`F-06`: 높음 3건, 중간 2건, 낮음 1건). 수정본(`SPEC-008-AC1`~`SPEC-008-AC53`)에 대한 2차 독립 재검토에서 1차 지적 6건이 모두 `spec.md`, `adr.md`, `plan.md`에 실질적으로 해소되었고, 새로운 모순·누락·규칙 위반이 유입되지 않았음을 확인했다. 최종 판정을 **`승인`**으로 상향하며, 구현 단계(`plan.md` 3.5–3.7)에서 참고할 경미한 구현 유의 사항 1건(`R2-1`, 낮음)만 함께 남긴다.

- [x] `spec.md`에 구현 방법(How)이 섞이지 않았는가 — Python 모듈·OSC 주소(`/xremote`, `/node`)·HTTP 경로·DOM 이벤트(`pagehide`, `visibilitychange`)·Canvas 해제·잠금 구조(`server.lock`)·내부 카운터 필드명(`seq`, `drops`) 등 구현 상세가 `spec.md`에 혼입되지 않고 `adr.md`로 분리되었다. `plan.md`에도 코드 샘플과 ERD가 없다.
- [x] 모든 요구사항에 RFC 2119 요구 수준과 명확한 주어가 있는가 — 3·4절 전체 요구사항과 `SPEC-008-AC1`~`SPEC-008-AC53`이 20어절 이내 단문, 능동태(`시스템은`/`연동 프로그램은`/`운영자는`/`검증자는`), 한국어 RFC 2119 고정 표현(`MUST`/`MUST NOT`)을 준수한다. 단일 ID 표기(`SPEC-008`, `SPEC-008-AC1`~`AC53`)에 누락·중복·변형 표기가 없고, `plan.md`와 100% 1:1 매핑된다.
- [x] 수용 기준(`SPEC-008-AC1`~`SPEC-008-AC53`)이 테스트 가능한 형태인가 — `AC41`이 0.5초 비중첩 분석 구조에 맞는 연속 3,600개 구간(1,802초 이내)으로 재정의되고 `AC52`(화면별 갱신 간격 ≤ 2초)·`AC53`(누락 이력 누적)이 추가되었다(`F-01`, `F-03` 해소). `AC1`–`AC2`·`AC4`·`AC30`·`AC34`·`AC36`·`AC51`의 수치·경계·허용 오차도 명확해졌다(`F-04`, `F-05` 해소).
- [x] `domain/glossary.md`, `domain/rules.md`와 용어·불변식이 일치하는가 — `domain/glossary.md`의 금지 동의어 0건이며 `RULE-001`~`RULE-003`(공간 외곽·항목 배치)과 충돌하지 않는다. 신규 용어 `기준 오프셋 K`와 `저역 비중(C−A)`의 용어집 등록이 `plan.md` 1번에 포함되어 있다. `main`(`bff0651`, `da0f804`)에 이미 반영된 PR #7 리뷰 수정 6건과도 중복·충돌이 없다.
- [x] 누락된 예외 케이스나 경계 조건이 없는가 — 2군 필수 안정화(`R-09`, `R-10` 보정 표시, `AC17`)와 실측 후 조건부 변경(`R-05`~`R-08`, `R-10` 잠금 분리)의 경계 및 `해당 없음`/`미검증` 판정 규칙이 `spec.md`·`adr.md`·`plan.md` 전반에 일관되게 정렬되었고(`F-02` 해소), R-07 선택 변경 시 유예 미적용(`AC17`), `AC30` 경합 미관측 하한/상한 미확인, R-06 활성화 시 R-03 수신 모의 시험 유지가 모두 반영되었다(`F-04` 해소).

## 발견 사항 (Findings)

### 1차 리뷰 (`재검토 필요`) — 2차 검증 결과
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 높음 | `spec.md` L124·L135 (`AC41`, `AC52`), `adr.md` §2.4 (L74–90), `plan.md` L49–50 (`7.4`, `7.4.1`) | **F-01**: 현행 0.5초 비중첩 분석(`audio_probe.py:65, 97`)에서 `연속 1,800개 1초 구간별 새 결과 ≥ 2회`는 지터·폴링 양자화로 구조적 달성 불가 (`SPEC-007 adr.md` §2.9 L169–171 실측과도 상충) | 해소됨 (2차 확인). `SPEC-007-AC77`의 초당 2회를 30분 평균(0.5초 비중첩 유지)으로 해석해 `AC41`을 `1,802초 이내 연속 0.5초 분석 결과 3,600개 산출`로 재정의하고, `AC52`(`양쪽 화면의 장치별 새 레벨 표시 간격 ≤ 2초`)를 분리 신설함 |
| 높음 | `spec.md` L38–56·`AC15`–`AC17`·`AC19`·`AC24`, `adr.md` §2.2 (L35–65), `plan.md` `3.1`·`3.4`·`8.1`–`8.3.1` | **F-02**: 2군 실측 조건부 원칙과 무조건 `MUST` 요구사항·AC(`R-07` `AC15`–`AC16`, `R-10` `AC24`) 및 `plan.md` 실행 순서(`3.5` 선행 실행 시 `bridge.py` `server.lock`에서 필연 실패) 간 직접 모순, `R-09` 결정론적 지연의 조건부 서술 | 해소됨 (2차 확인). `R-07`(`AC15`–`AC16`)과 `R-10` 잠금 분리(`AC24`)를 실측 증상 조건부로 `spec.md`·`adr.md`·`plan.md` 8단계로 일치시키고, `plan.md` 3.4는 현행 코드에서 통과 가능한 `AC17`·`SPEC-007-AC70`으로 정리함. `R-09`(`AC19`)는 조건부 표현을 제거해 3.1 필수 자동 구현·검증으로 통일하고 `해당 없음`/`미검증` 판정 규칙을 명시함 |
| 높음 | `adr.md` §2.4 (L74–90), `spec.md` L73·`AC41`–`AC44`·`AC52`–`AC53`, `plan.md` `3.5`–`3.7`·`7.3`–`7.5` | **F-03**: `/api/monitor` 응답에 `Audio.seq`·누락 상태 식별자가 없는 상태에서 "시험용 디버거"로 30분간(~14,400회) 별도 태블릿 DevTools 응답과 대조하는 R-14 계측 방식의 실현 불가·관측자 효과·단발 누락 유실 위험 | 해소됨 (2차 확인). 디버거 및 단말 간 시각 대조를 버린 대안으로 폐기하고, `live.py` `Audio.read`의 장치별 `seq`·누적 `drops`를 `/api/monitor` 응답에 동시 포함(`AC53` 자동 검증 신설), 장치별 3,600개 `processingMs` p95(3,420번째 값)와 각 화면 단조 시계 기반 신규 `seq` 갱신 간격을 메모리에서 분리 집계하도록 재설계함 |
| 중간 | `spec.md` L49·L64·`AC17`·`AC30`, `adr.md` L47·L49·L67–68, `plan.md` `5.5.1`·`5.7` | **F-04**: `adr.md`에만 있는 예외 규칙 2건(R-07 선택 변경 시 유예 미적용, `AC30` 경합 미관측 시 하한 기록·상한 미확인)의 `spec.md` 누락 및 R-06 활성화 시 R-03 수신 코드·테스트(`AC5`–`AC6`) 처리 방침 미기재 | 해소됨 (2차 확인). `spec.md` L49·`AC17`에 선택 변경 시 유예 미적용, `spec.md` L64·`AC30`에 경합 미관측 시 하한 기록·상한 미확인, `adr.md` L47·`plan.md` 5.7에 구독 중단 후에도 R-03 수신 경로와 `AC5`–`AC6` 모의 시험 유지 방침을 모두 반영함 |
| 중간 | `spec.md` L22·L25–26·`AC1`–`AC2`·`AC4`·`AC34`·`AC36`·`AC51`, `adr.md` L20·L25–26·L70–73 | **F-05**: `AC4` `분석 범위` 미정의 및 부동소수점 허용 오차 부재, `AC34` 모호한 수식어(`약 97.0 dB SPL`), `AC36` `보정 증감의 일치` 기준 모호·`8~12 kHz`와 31대역 중심(`12.5 kHz`) 불일치, `AC2` 잘못된 접미사 감도 토큰 사례 누락 | 해소됨 (2차 확인). `spec.md` L25–26에 `분석 범위` 수치 정의 및 `AC4` `0.01 dB 이내`, `AC34` `±0.1 dB 이내` 환산 오차와 `AC51` `97.0±0.5 dB SPL` 정현파 검산 분리, `AC36` `63~125 Hz·8~12.5 kHz` 7대역 부호 일치, `AC1` 따옴표·공백 변형 및 `AC2` `-0.456abc`·`-0.456dBfoo` 거부를 모두 반영함 |
| 낮음 | `plan.md` `2.4`·`2.4.1`, `adr.md` §4 L109 (`운영체제`) | **F-06**: `SPEC-008-AC8` 테스트 파일 배치(`tests/test_bridge.py`)가 기존 `test_node_refresh`(`tests/test_monitor.py:242`)와 분산됨, `adr.md` §4 필수 준비물에 macOS·Windows 두 방송 PC 환경 요건 누락 | 해소됨 (2차 확인). `plan.md` 2.4(`AC6`, `test_bridge.py`)와 2.4.1(`AC8`, `test_monitor.py` `test_node_refresh`)으로 정렬하고, `adr.md` §4에 macOS·Windows 두 방송 PC 환경 요건 및 미확보 OS의 `미검증` 처리 규칙을 보완함 |

### 2차 재검토 추가 유의 사항 (`승인`, 스펙 수정 불필요)
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 낮음 | `adr.md` L62·L82·L89, `plan.md` `3.5`–`3.7` | **R2-1 (구현 시 유의)**: ① `bridge.py`는 HTTP 서버 실행 중 `Handler.log_message`가 비활성(`bridge.py:557`)이며 대화형 콘솔이 없으므로, `plan.md` 3.6–3.7 구현 시 연동 프로그램 측 메모리 집계 요약(`seq` 증가분·`drops`·`processingMs` 3,420번째 값·잠금 대기 시간)을 시험 종료 시 표준 출력으로 남기거나 로컬 세션 전용 비영속 조회로 읽을 수 있는 구체 경로를 정해야 한다. ② `bridge.py`가 `worker.seq`·`worker.drops`·`worker.changed`를 읽도록 수정할 때 `tests/test_launch.py:218–221, 252–259`의 `live.Audio.__init__` 목업이 해당 속성을 초기화하지 않으므로 기존 회귀 테스트와의 호환을 함께 맞춘다. | 구현 시 반영 (스펙 변경 불필요) |

---

## 미해결 질문 및 실측 후 결정 항목 (Open Decisions)
- 1차 리뷰의 미해결 질문 3건(`F-01`, `F-02`, `F-03`)은 모두 2차 수정본에서 명시적으로 확정되었다.
- 남은 미정 사항은 `adr.md` §4에 정의된 실기 관측 기반 분기뿐이다: ① macOS·Windows별 실측 `K`, ② X32 FW 4.06 `/xremote` 동시 접속 상한(경합 재현 시 R-06 적용), ③ 2군 조건부 변경(R-05·R-06·R-07·R-08·R-10 잠금 분리)의 채택 여부.

---

## 리뷰 범위 및 한계 (Coverage & Limitations)
- **검토한 문서**: `AGENTS.md`, `_templates/{spec,adr,plan,review}.md`, `domain/{glossary,rules}.md`, `ideas/2026-12-23_live-monitor-hardware-verification.md`, `history/2026-12-23/03_live-monitor-verification-risks.md`, `specs/007_live-monitor/{spec,adr,plan,review}.md`, 1차·2차 `specs/008_live-monitor-hardening/{spec,adr,plan}.md`.
- **대조한 코드·테스트·커밋**: `calibration.py`, `dsp.py`, `audio_probe.py`, `live.py`, `routing.py`, `bridge.py`, `network.py`, `src/app.ts`, `src/monitor.ts`, `index.html`, `app.css`, `tests/test_monitor.py`, `tests/test_bridge.py`, `tests/test_launch.py`, `tests/workflow.test.mjs`, 및 `main` 커밋 `bff0651`·`da0f804` 전체 diff.
- **자동 검증 항목 (2차)**: `domain/glossary.md` 금지 동의어 전수 검색(0건), `SPEC-008-AC1`~`AC53` 연속성·중복(0건)·`plan.md` 1:1 매핑(100%), `spec.md` §3·§4 전 문장 20어절 이내 및 한국어 RFC 2119 고정 표현 검증(위반 0건), 변형 ID 표기 검사(0건).
- **한계**: 정적 문서·코드·경계 계산 교차 검증으로 수행했으며, 테스트 스위트 실행이나 실제 X32·X-USB·UMIK-1·태블릿 하드웨어 실측은 수행하지 않았다.
