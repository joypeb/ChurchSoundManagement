# 스펙 리뷰 — SPEC-007

- 리뷰 대상: [spec.md](./spec.md) | [adr.md](./adr.md) | [plan.md](./plan.md) (교차 검증: [AGENTS.md](../../AGENTS.md) | [glossary.md](../../domain/glossary.md) | [rules.md](../../domain/rules.md) | [DESIGN-apple.md](../../DESIGN-apple.md) | [2026-12-18_main-screen.md](../../ideas/2026-12-18_main-screen.md) | [01_x32-umik-live-probe.md](../../history/2026-12-20/01_x32-umik-live-probe.md) | [04_main-screen-idea.md](../../history/2026-12-18/04_main-screen-idea.md) | `SPEC-002`~`SPEC-006`)
- 작성 모델: Codex GPT-6.3-Astra (spec-writer)
- 리뷰 모델: Gemini 4 Neon High (spec-reviewer)
- 리뷰 날짜: 2026-12-20
- 판정: 수정 후 진행 (2차 재검토 및 `F-01`~`F-08`·`R2-1`~`R2-2` 반영 완료)

## 점검 항목
1차 초안 판정은 `재검토 필요`였다(`F-01`~`F-08`). 수정본(`SPEC-007-AC1`~`SPEC-007-AC112`)에 대한 2차 독립 재검토에서 1차 지적 8건(높음 4건, 중간 3건, 낮음 1건)이 모두 `spec.md`, `adr.md`, `plan.md`에 실질적으로 해소되었음을 확인했다. 아키텍처·오디오 프로세스 격리·순수 Python DSP 기준·X32 OSC 읽기 전용 경계·선행 스펙 호환성·요구사항–AC 추적성이 모두 충족되어 판정을 **`수정 후 진행`**으로 상향하며, 구현 전 `R2-1`~`R2-2`(낮음 2건)의 국소 사항만 반영·유의하면 된다.

- [x] `spec.md`에 구현 방법(How)이 섞이지 않았는가 — CSS Grid·DOM ID·HTTP 경로·OSC 주소·Python 내부 구조가 `spec.md`에 혼입되지 않고 `adr.md`로 분리되었다. `macOS 입력 볼륨` 고정 표기도 `방송 PC 입력 볼륨(macOS·Windows)`으로 일반화되었다(`F-05` 해소).
- [x] 모든 요구사항에 RFC 2119 요구 수준과 명확한 주어가 있는가 — 3·4절 전체 요구사항과 `SPEC-007-AC1`~`AC112`가 20어절 이내 단문, 능동태(`시스템은`/`연동 프로그램은`), 한국어 RFC 2119 고정 표현을 준수한다(`spec.md` L51·L103의 경미한 문구 다듬기만 `R2-2` 참조).
- [x] 수용 기준(`SPEC-007-AC1`~`SPEC-007-AC112`)이 테스트 가능한 형태인가 — `AC1`~`AC112` 번호 누락·중복 0건, `plan.md` 100% 1:1 매핑, `SPEC-008` 범위 침범 없음. 1차에서 누락된 6건(`AC82`~`AC88`, `AC67`, `AC110`)과 세부 조건(`AC15`, `AC20`, `AC30`, `AC89`), `AC25`–`AC26` CARD 전제, `AC22` 1 CSS 픽셀 허용 오차, `plan.md` 자동/실기 테스트 분리가 모두 반영되었다(`F-03`, `F-04`, `F-07` 해소).
- [x] `domain/glossary.md`, `domain/rules.md`와 용어·불변식이 일치하는가 — 금지 동의어 0건이며 `RULE-001`~`RULE-003`과 충돌하지 않는다. `수집 신호`·`상태 스트립`·`X32 채널 이름`·`개별 원음`·`OSC 대체 모드`·`탭 포인트`·`보정 파일` 7종이 3종 문서에 일관 적용되었고, `입력 이름`(2단계)과 `X32 채널 이름`이 분리되었으며, `plan.md` 1번에 `domain/glossary.md` 등록이 포함되었다(`F-06` 해소).
- [x] 누락된 예외 케이스나 경계 조건이 없는가 — 장치별 오디오 워커 격리·32채널 고정 개설·`#main-check` 신규 표본 판정(`F-01`), UMIK-1 환산식·`|x| ≥ 0.9999` 양방향 클리핑·31밴드·`-60 dBFS` 바닥·44.1/48 kHz·O(1) 히스토그램·`numpy` 전환 기준(`F-02`), `/meters/1`·`/meters/2` `/batchsubscribe`·`/xremote`·250 ms 폴링·1초 세션 차단·무대 모니터/인서트 예외(`F-03`), `[data-summary="connection"]` 제거(`F-04`), 512 KiB JSON/256 KiB 원본 분리·BOM/CRLF/위상/±60 dB/끝점 클램핑/손상 보존(`F-05`)이 모두 반영되었다.

## 발견 사항 (Findings)

### 1차 리뷰 (`재검토 필요`) — 2차 검증 결과
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 높음 | `adr.md` L57·L59·L62·L77(1차) → L90–99(2차), `spec.md` L41·L73·`AC11`·`AC90`–`AC94` | **F-01**: PortAudio 핫플러그·프로세스 격리 누락, 32채널 X-USB 스트림 폭 변경 시 방송 PCM 끊김(LUFS 초기화), `#main-check`(`POST /api/usb`·`/api/mic`)와 활성 수집 간 장치 점유 충돌 | 해소됨 (2차 확인). 장치별 워커 프로세스 격리·타임아웃 회수·재탐색(`adr.md` L90–92, `AC90`–`AC91`), 32채널 최초 개설로 채널 전환 시 방송 연속성 보존(`adr.md` L93–94, `spec.md` L73, `AC92`), 활성 워커 신규 표본 순번 검증 및 `workflow.test.mjs#L969` 보존(`adr.md` L95–99, `spec.md` L41, `AC93`–`AC94`) 반영 완료 |
| 높음 | `spec.md` L72·L91·L96–98·L117·`AC31`·`AC34`·`AC45`·`AC47`·`AC95`–`AC98`·`AC112`, `adr.md` L106–126·L141–152 | **F-02**: UMIK-1 `dBFS→dB SPL` 기준 상수 미정의 및 `adr.md` 입력 볼륨 모순, `|x|≥1`의 24비트 양(+) 클리핑 누락, 1/3 옥타브 대역·비-48 kHz·순수 Python 부하 및 개별 원음 클리핑 누적 구간 모순 | 해소됨 (2차 확인). `adr.md` 2.7절 환산식·오프셋 검증 및 수동 재확인 통일(`adr.md` L141–152, `spec.md` L117, `AC112`), `|x| ≥ 0.9999` 16·24비트 양수 포화 감지(`spec.md` L91, `AC34`, `AC96`), 31밴드·`-60 dBFS` 바닥·양끝 제외·44.1/48 kHz 쌍선형 변환·O(1) 히스토그램·다단 데시메이션·`numpy` 전환 조건(`adr.md` L106–126, `AC31`, `AC97`–`AC98`), 개별 원음 선택 시점 집계(`spec.md` L72, `AC95`) 반영 완료 (`R2-1` 경미 보완 참조) |
| 높음 | `spec.md` L62·L128–138·`AC25`–`AC26`·`AC60`·`AC67`·`AC74`·`AC78`·`AC99`–`AC105`, `adr.md` L45–70·L74–86 | **F-03**: X32 `/meters/6` 단일 채널 제약과 다중 화면 GR 충돌, 2초 설정 반영(`/xremote`·`/node`) 및 HTTP 전송 방식(스트림/폴링·1초 세션 차단) 미정의, 무대 모니터 식별 규칙·`기본 CARD 라우팅` 전제 모호 | 해소됨 (2차 확인). `/meters/6` 제거 및 공유 소켓 `/batchsubscribe`(`/lm1`·`/lm2`·`/lm15`)·`/xremote`·`/node`+1초 재검증(`adr.md` L45–53, `AC74`, `AC78`), 250 ms 폴링·200 ms 쓰기 제한·1초 세션 차단·2초+750 ms≤3초 만료 정리(`adr.md` L74–86, `AC67`, `AC99`), `AC25`–`AC26` CARD 전제·무대 모니터 모노/스테레오 규칙·Main LR 출력별 탭 포인트·FX 인서트/`−∞ dB`/미감지 공유 차단(`spec.md` L128–138, `AC100`–`AC105`) 반영 완료 |
| 높음 | `spec.md` L28–29·L53·L61·L82·L90·L93·L106·L118·L148·L157·`AC15`·`AC20`·`AC30`·`AC67`·`AC82`–`AC89`·`AC110`, `adr.md` L32 | **F-04**: `#step-main` `[data-summary="connection"]` 유지와 `spec.md` L25·L29 충돌, `MUST` 요구사항 6건의 AC 누락 및 세부 조건 불일치 | 해소됨 (2차 확인). `#step-main` `[data-summary="connection"]` 제거(`adr.md` L32), 누락 AC 6건+과부하 초기화·세션 만료 미저장 보존(`AC82`–`AC88`, `AC67`, `AC110`, `spec.md` L93) 및 세부 조건(`AC15` 번호순, `AC20` 전송 음소거, `AC30` 실제 표본율, `AC89` 대체 금지) 반영 완료 |
| 중간 | `spec.md` L102–103·L107–111·`AC49`·`AC55`·`AC106`–`AC109`, `adr.md` L133–141·L162 | **F-05**: `macOS 입력 볼륨` 고정 표기(Windows 불일치), `262144바이트` 원본 JSON 본문 상한 분리 누락, 보정 파일 파싱·극단값·클램핑·손상 저장본 보존 미정의 | 해소됨 (2차 확인). `방송 PC 입력 볼륨(macOS·Windows)` 일반화(`spec.md` L102–103, `AC55`, `AC112`), 512 KiB Base64 JSON 본문 vs 256 KiB 원본 분리(`adr.md` L133–134, `plan.md` 14번), BOM·주석·CRLF·위상 열·`±60 dB`·끝점 클램핑·손상 원본 보존(`spec.md` L108–111, `AC106`–`AC109`) 반영 완료 |
| 중간 | `spec.md` L10·L48–50·`AC16`–`AC17`, `adr.md` L35–36, `plan.md` L8 | **F-06**: 신규 용어 6종 중 `수집 신호` 미사용 및 축약 혼용, `입력 이름` 중의성, `plan.md`에 `domain/glossary.md` 갱신 누락 | 해소됨 (2차 확인). `수집 신호`·`상태 스트립`·`X32 채널 이름`·`개별 원음`·`OSC 대체 모드`·`탭 포인트`·`보정 파일` 7종 표기 통일 및 `입력 이름` 분리, `plan.md` 1번에 `domain/glossary.md` 등록 추가 완료 |
| 중간 | `spec.md` L51·L66·`AC18`·`AC22`·`AC77`·`AC111`, `adr.md` L27–28·L30, `plan.md` L27–31 | **F-07**: 6밴드 EQ 그래프 적용 여부 모호, `1081px` 3열 협소 폭(~205px) 밀집 위험, `AC22` 허용 오차 부재 및 `AC77` 자동/실기 경계 미구분 | 해소됨 (2차 확인). 4밴드·6밴드 EQ 공통 적용 및 `AC22` `최대 1 CSS 픽셀` 명시(`spec.md` L66, `AC22`), `1081px` 2단 행 구성(`adr.md` L27–28, `AC18`, `AC111`), `plan.md` 2~21번 자동 테스트와 22~24번 실기 검증 분리 완료 |
| 낮음 | `spec.md` L49–50·L62·L136·`AC17`·`AC101`·`AC105`, `adr.md` L36·L66·L68, `plan.md` L9·L23–27 | **F-08**: X32 이름 비어 있을 때 번호 중복, Bus 스테레오 링크·FX 1~4 인서트 예외 미정의, `EditorApi` 접근자 누락, 중복 AC 정리 여지 | 해소됨 (2차 확인). 주 제목 번호 1회 표시(`spec.md` L49–50, `AC17`), 스테레오 링크 전송(`AC101`), FX 1~4 인서트(`AC105`), `EditorApi` 읽기 전용 좌표 접근자(`adr.md` L36, `plan.md` 16번), 기존 `SPEC-004`/`SPEC-006` 회귀 재사용 명시(`plan.md` 2·17·20번) 반영 완료 |

### 2차 재검토 추가 발견 사항 (`수정 후 진행`)
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 낮음 | `adr.md` L149·L152, `spec.md` L117·`AC44`·`AC45`·`AC112` | **R2-1**: ① `adr.md` L149는 `Peak(dB SPL)`에 `보정한 비가중 표본의 최대 절댓값`을 사용한다고 명시했는데, 순수 Python에서 48 kHz 시간 영역 보정 필터(FIR/IIR)를 전 표본에 적용하면 31밴드 분석에 CPU 부하가 추가된다. 시간 영역 보정 방식(저차 필터·블록 FFT 등) 또는 1 kHz 평탄 대역 기준 비가중 `Peak dBFS + K` 적용 여부를 구현 시 결정하고 `plan.md` 23번 부하 측정에 포함해야 한다. ② `adr.md` L152는 `검증한 기준 오프셋`이 없으면 절대 음압을 표시하지 않는데, 신규 `.txt` 등록(`AC44`) 후 `plan.md` 22번에서 검증한 macOS/Windows 기준 볼륨 오프셋을 기본 조합으로 연결할지·로컬 운영자가 실측 오프셋을 입력/확인할지 저장 경로를 구현 단계에서 명확히 고정해야 한다. | 반영됨 (`adr.md` 2.7절 `Peak dBFS + K` 및 적용 확인 단계 `K` 입력·연결 고정, `plan.md` 22·23번) |
| 낮음 | `spec.md` L51·L103·`AC109` | **R2-2**: ① `spec.md` L51(`1081 CSS 픽셀에서 시스템은 이름과 수치 아래에 수준 막대를 반드시 배치해야 한다`)은 3절 일반 요구사항이므로 경계값 테스트 표현 대신 `너비가 1080 CSS 픽셀을 초과하면`(또는 `실시간 모니터에서`)으로 다듬으면 범위 해석이 더욱 명확하다. ② `spec.md` L103의 `안내를 항상 반드시 안내해야 한다`는 `안내를 항상 반드시 표시해야 한다`로 다듬는 것이 자연스럽다. ③ `AC109` 구현 테스트 시 손상된 보정 저장본의 교체(`PUT`/`DELETE`)뿐 아니라 조회(`GET`)에서도 원본 보존 및 오류 반환(`spec.md` L111)을 함께 검증한다. | 반영됨 (`spec.md` L51·L103·`AC109`, `plan.md` 14번) |

---

## 미해결 정책 및 측정 기준 최종 확인 (`adr.md` 4절 · `plan.md` 1번 대응)
- **확정 가능 정책**: 로컬 세션 전용 보정 변경, 장치별 보정 파일 1개, 512 KiB Base64 JSON 본문 / 256 KiB 원본 `.txt` 상한, 신규 등록·재시작·재연결 시 수동 재확인, 기본 선택 `X32 현장`.
- **확정 가능 측정 기준**: 연속 수신 통합 음량(44.1·48 kHz 쌍선형 변환, O(1) 0.01 LU 히스토그램, 과부하·단절 초기화), 표본 클리핑(`|x| ≥ 0.9999`, 방송 연속 / 개별 원음 화면별 선택 시점 집계), 0.5초 분석창, 20 Hz~20 kHz 31밴드 1/3 옥타브 RTA, 공진 후보(`-60 dBFS` 이상·양끝 제외·양옆 대비 `+6 dB`).
- **실기 검증 조건부 결정 (`plan.md` 22~24번)**: ① macOS·Windows 입력 볼륨별 UMIK-1 기준 오프셋(`AC45`), ② 30분 32채널 X-USB + UMIK-1 + X32 동시 조회에서 `0.5s` 처리 p95 ≥ 500 ms 또는 표본 누락 재현 시 `numpy` 전환 별도 ADR 여부(`AC77`), ③ X32 FW 4.06 `/batchsubscribe` 별칭 및 동시 클라이언트 4개 한계 실측.

---

## 리뷰 범위 및 한계 (Coverage & Limitations)
- **검토한 문서**: `AGENTS.md`, `_templates/review.md`, `domain/glossary.md`, `domain/rules.md`, `DESIGN-apple.md`, `ideas/2026-12-18_main-screen.md`, `history/2026-12-20/01_x32-umik-live-probe.md`, `history/2026-12-18/04_main-screen-idea.md`, 1차·2차 `specs/007_live-monitor/{spec.md,adr.md,plan.md}`, 선행 스펙 `specs/002_device-inputs/spec.md`, `specs/003_unified-workflow-storage/spec.md`, `specs/004_oneclick-launch-pairing/spec.md`, `specs/005_sound-goal/spec.md`, `specs/006_apple-ui-redesign/{spec.md,adr.md,review.md}`.
- **대조한 코드·프로토타입·테스트**: `bridge.py`, `audio_probe.py`, `network.py`, `requirements.txt`, `index.html`, `app.css`, `src/app.ts`, `src/inputs.ts`, `src/sound.ts`, `src/store.ts`, `src/model.ts`, `src/editor.ts`, `prototypes/main-screen.html`, `tests/workflow.test.mjs`, `tests/test_bridge.py`, `tests/device.test.mjs`, `tests/sound.test.mjs`.
- **한계**: 정적 문서·코드 교차 검증으로 수행했으며, 실기 X32(FW 4.06)·X-USB·UMIK-1 하드웨어 연결 시험 및 순수 Python 31밴드 다채널 다단 데시메이션 벤치마크 실행은 수행하지 않았다.
