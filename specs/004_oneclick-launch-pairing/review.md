# 스펙 리뷰 — SPEC-004

- 리뷰 대상: [spec.md](./spec.md) | [adr.md](./adr.md) | [plan.md](./plan.md)
- 작성 모델: GPT-6.3-Astra (Codex)
- 리뷰 모델: Gemini 4 Neon High (Antigravity)
- 리뷰 날짜: 2026-12-17
- 판정: 수정 후 진행 (2차 재검토 및 R2-1~R2-3 반영 완료)

## 점검 항목
1차 초안 판정은 `재검토 필요`였다(`F-01`~`F-13`). 수정본(`SPEC-004-AC1`~`SPEC-004-AC91`, 상태 `리뷰중`)에 대한 2차 독립 재검토에서 1차 지적 13건과 미해결 결정 5건이 모두 실질적으로 해소되었음을 확인했다. 문서 표준과 핵심 보안 경계가 충족되어 판정을 **`수정 후 진행`**으로 상향하며, 구현 전 `R2-1`~`R2-3`(중간 1건, 낮음 2건)의 국소 문구 보강만 반영하면 된다.

- [x] `spec.md`에 구현 방법(How)이 섞이지 않았는가 — `SPEC-004-AC1`의 `Node.js 없는`을 `개발 도구 없이`로 일반화했고, `.venv`·`ctypes`·HMAC-SHA256·`HttpOnly; SameSite=Strict`·별도 스레드 종료 등 구현 결정은 `adr.md`로 깔끔히 분리되었다.
- [x] 모든 요구사항에 RFC 2119 요구 수준과 명확한 주어가 있는가 — `spec.md` 3·4절 전체가 한국어 RFC 2119 고정 표현과 20어절 이내 기준을 100% 충족하며, 1차에서 지적한 `즉시`, `방송 PC는`, 미정의 `허용하지 않은 주소`가 모두 해소되었다.
- [x] 수용 기준(`SPEC-004-AC1`~`SPEC-004-AC91`)이 테스트 가능한 형태인가 — 91개 AC가 빠짐없이 `plan.md`에 연결되었고 만료 경계(2분/12시간/5분), 중단 상한(1초), 기동 타임아웃(10초), 장치 조회 실패 복원, 기존 테스트 마이그레이션이 모두 구체화되었다(`R2-1`의 `Origin` 생략·401 우선순위만 소폭 명확화 필요).
- [x] `domain/glossary.md`, `domain/rules.md`와 용어·불변식이 일치하는가 — `RULE-001`~`RULE-003` 충돌이 없고 금지 동의어·미정의 용어(`토큰`, `작업 화면`, `미사용 인증 수단`, `인증 코드` 축약 등)가 모두 표준 용어로 통일되었다.
- [x] 누락된 예외 케이스나 경계 조건이 없는가 — 1차의 6대 고위험 공백(만료 기준, 포트 8000 상호 증명, `HttpOnly` 세션 판별, `Host`/`Origin`/TCP 루프백, 1회용 코드 동시성·단일 슬롯, 스트림 취소·종료 데드락)이 모두 반영되었다. 2차에서 발견된 잔여 경계 3건(`R2-1`~`R2-3`)만 구현 전 보완하면 된다.

## 발견 사항 (Findings)

### 1차 리뷰 (`재검토 필요`) — 2차 검증 결과
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 높음 | `spec.md` 3.2·3.4절(`SPEC-004-AC12`, `SPEC-004-AC18`, `SPEC-004-AC39`), `adr.md` 4절(L81) | **F-01**: 미사용 `1회용 진입 링크`와 `로컬 세션`·`원격 세션`의 만료 기준이 미결정 상태여서 "인증 만료" 관련 요구사항·AC가 구현·테스트 불가능함 | 해소됨 (2차 확인). 미사용 1회용 진입 링크 2분(120초), 로컬·원격 세션 절대 12시간 확정 및 경계 AC 추가(`SPEC-004-AC50`~`SPEC-004-AC53`, `adr.md` L69-70) |
| 높음 | `spec.md` 3.1절(L26-27, `SPEC-004-AC6`, `SPEC-004-AC7`), `adr.md` 2.1절(L26-28) | **F-02**: 포트 8000 신원 검증 방향이 미정이라 잔여 비밀 파일 상태에서 외부 프로그램으로 비밀값을 전송해 `SPEC-004-AC7`을 위반할 위험, Windows 파일 권한·저장 경로 문제, `spec.md`의 포트 충돌 한국어 안내 및 미종료 요구 누락 | 해소됨 (2차 확인). 서버 우선 HMAC-SHA256 상호 증명, macOS `Application Support(0700/0600)`·Windows `%LOCALAPPDATA%` ACL, 충돌 안내·미종료 반영(`SPEC-004-AC54`, `SPEC-004-AC55`, `adr.md` 2.2절). `HTTP/1.0` 연결 종료 주의는 `R2-3`에 별도 기록 |
| 높음 | `spec.md` 3.2·3.4절(`SPEC-004-AC8`, `SPEC-004-AC11`, `SPEC-004-AC12`, `SPEC-004-AC13`, `SPEC-004-AC20`), `adr.md` 2.2·2.3절(L32, L36, L47, L51), `plan.md` 19번(L26) | **F-03**: `SPEC-002`·`SPEC-003` 대체 범위(`#token` 제거와 기존 테스트 충돌, 미인증 로컬 `/` vs 태블릿 화면 경계, `/inputs.html` 및 정적 자산 차단) 누락 및 `HttpOnly` 쿠키 환경에서 `SPEC-004-AC13`을 지키며 세션을 판별하는 계약 부재 | 해소됨 (2차 확인). `spec.md` 3.1절 `선행 스펙과의 관계` 신설, 미인증 로컬 편집 유지(`SPEC-004-AC62`), `/inputs.html`(`SPEC-004-AC63`), 태블릿 자산 차단(`SPEC-004-AC64`), 읽기 전용 `GET /api/session`(`adr.md` L74-75), 기존 테스트 전환(`plan.md` 17~19번) 반영 |
| 높음 | `spec.md` 3.4절(L64-66, L70, `SPEC-004-AC40`, `SPEC-004-AC41`, `SPEC-004-AC42`), `adr.md` 2.2절(L34, L38-43) | **F-04**: `spec.md`의 `Host` 제한이 세션 발급으로만 축소되고 `Origin` 검증에서 장치 조회·코드 교환·발급·일괄 해제가 누락됨; 루프백 판별의 TCP 피어 IP 기준 및 `Bearer` 호환·토큰 비노출 계약 보강 필요 | 해소됨 (2차 확인). 전체 요청 `Host`·동적 IP 제한(`SPEC-004-AC41`, `SPEC-004-AC87`), 전체 `Origin` 범위(`SPEC-004-AC40`, `SPEC-004-AC70`, `SPEC-004-AC90`), TCP 피어 IP(`SPEC-004-AC69`), `Bearer` 호환·비출력(`SPEC-004-AC66`~`SPEC-004-AC68`) 반영. 세부 평가 순서는 `R2-1`에 기록 |
| 높음 | `spec.md` 3.2·3.3절(L31-32, L52-55, `SPEC-004-AC9`, `SPEC-004-AC10`, `SPEC-004-AC28`, `SPEC-004-AC31`, `SPEC-004-AC32`), `adr.md` 2.2·2.4절 | **F-05**: `1회용 진입 링크` 동시 제출·재실행 무효화·외부 거부 시 보존 여부 미정; `태블릿 연결 코드` 최대 1쌍 제한, 형식 오류 PIN의 5회 실패 포함 여부, 대화상자 재열기·IP 변경 시 코드 유지 규칙 누락 | 해소됨 (2차 확인). 링크 동시 제출·교체·외부 거부 보존(`SPEC-004-AC71`~`SPEC-004-AC73`), 단일 슬롯·형식 오류 제외·재열기/주소 변경 유지·재사용 거부(`SPEC-004-AC74`~`SPEC-004-AC78`) 모두 명시 |
| 높음 | `spec.md` 3.2·3.4절(L38, L67, L71, `SPEC-004-AC14`, `SPEC-004-AC44`, `SPEC-004-AC47`), `bridge.py`(L353-365, L554-563), `src/inputs.ts`(L277-288) | **F-06**: 현재 코드의 장치 조회 실패 시 복원 미실행 버그를 막는 `SPEC-004-AC14` 실패 케이스 누락; `SPEC-004-AC44`의 모호한 `즉시` 표현과 `bridge.py` 3초 블로킹 미터 루프·비데몬 스레드 종료 데드락 위험 미해결 | 해소됨 (2차 확인). 장치 조회 실패 복원·401 중단(`SPEC-004-AC65`, `SPEC-004-AC88`), 1초 상한·승인 후 전송 금지(`SPEC-004-AC44`, `SPEC-004-AC85`, `SPEC-004-AC89`), 세션별 스트림 취소·별도 스레드 종료(`adr.md` 2.6절) 반영 |
| 중간 | `spec.md` 3.3·3.4절(L46, L69-71), `adr.md` 2.3·2.4절(L51, L62) | **F-07**: `원격 세션` UI에서 `태블릿 연결`·`프로그램 종료` 버튼 숨김 요구사항, `프로그램 종료` 시 미저장 편집·활성 원격 세션 확인 및 종료 후 화면 안내, 버튼 위치·44px 기준 연결 누락 | 해소됨 (2차 확인). 원격 세션 숨김(`SPEC-004-AC79`), 상단 배치(`SPEC-004-AC80`), 44px(`SPEC-004-AC81`), 종료 확인·취소·완료 안내(`SPEC-004-AC82`~`SPEC-004-AC84`) 반영 |
| 중간 | `spec.md` 3.3절(L48, `SPEC-004-AC22`, `SPEC-004-AC23`), `adr.md` 2.4절(L54-55) | **F-08**: 외부 패키지 없는 Python 표준 라이브러리로 다중 NIC(유선 LAN + Wi-Fi) 사설 IPv4를 모두 열거하고 비개발자가 Wi-Fi를 구별할 수 있게 표시하는 전략 부재 | 해소됨 (2차 확인). 어댑터 이름 표시(`SPEC-004-AC22`), `ctypes` 기반 macOS `getifaddrs`+`networksetup` 및 Windows `GetAdaptersAddresses` 전략(`adr.md` 2.5절) 반영 |
| 중간 | `spec.md` 3.1절(L21-25, L28, `SPEC-004-AC2`, `SPEC-004-AC4`, `SPEC-004-AC5`), `adr.md` 2.1절(L20-25), `.gitignore` | **F-09**: `SPEC-004-AC5` 첫 실행 전 안내의 제공 형태 미정, `SPEC-004-AC2` 설치 완료 검증 부재, `dist/` 배포본 패키징·자산 누락 안내 AC 누락, Python 3.9+·Windows `py -3`·부분 `.venv` 복구·`.bat` BOM 주의 누락 | 해소됨 (2차 확인). `시작 안내.txt`(`SPEC-004-AC5`), 설치 후 조회 검증(`SPEC-004-AC57`), 중단 재시도(`SPEC-004-AC58`), 자산 누락·배포 제외(`SPEC-004-AC59`, `SPEC-004-AC60`), 한글·공백 경로(`SPEC-004-AC61`), Python 3.9+·`py -3`·BOM 없는 UTF-8(`adr.md` 2.1절) 반영 |
| 중간 | `spec.md` `SPEC-004-AC25`(L102), `SPEC-004-AC36`(L113), `adr.md` 2.2절(L36, L44), `bridge.py`(L570-576) | **F-10**: `SPEC-004-AC25`의 감지 불가 조건절·주어 불일치, `SameSite=Strict`의 외부 앱 링크 재진입 제약 미기록, 기존 CLI HTTPS 모드 유지 및 `Secure` 쿠키 적용 여부 미정 | 해소됨 (2차 확인). `SPEC-004-AC25` 문구 정비, 외부 앱 재진입 동일 출처 재확인(`adr.md` L126, `SPEC-004-AC86`), 기존 HTTPS 실행·`Secure` 쿠키(`SPEC-004-AC91`, `adr.md` L62-63) 반영. 호스트명 TLS 인증서 경계는 `R2-2`에 기록 |
| 중간 | `plan.md` 5·15·19·21번(L12, L22, L26, L28) | **F-11**: 기존 Playwright 테스트(`tests/device.test.mjs`, `tests/workflow.test.mjs`, `tests/editor.test.mjs`) 마이그레이션 단계 누락, `Bearer` 호환 테스트의 AC 미연결, `SPEC-004-AC36` 자동·실기 분담 미명시 | 해소됨 (2차 확인). 기존 테스트 전환(`plan.md` 17~19번), Bearer AC 연결(6번), `SPEC-004-AC36` Playwright(29번)·실기 최종 판정(38번) 분담 명시 |
| 낮음 | `spec.md` L33·L50·L72·L78·L85·L88·L103, `adr.md` L12·L13·L47, `plan.md` L10 | **F-12**: 경미한 용어 혼용(`인증 코드`/`토큰`/`작업 화면`/`미사용 인증 수단`), `SPEC-004-AC1`의 `Node.js 없는` 표현, L50 복합 나열, `SPEC-003` 병합 완료 후 잔여 과거 시점 문구 | 해소됨 (2차 확인). 전 문서 표준 용어 통일, `SPEC-004-AC1` 일반화, 대화상자 요구사항 분리(`spec.md` L78-80), `SPEC-003` 반영 완료 시점 갱신 |
| 낮음 | `spec.md` 3.1·3.2절(L24, L34), `adr.md` 2.1·2.2절(L33) | **F-13**: 원클릭 런처의 연동 프로그램 기동 준비 대기 타임아웃 기준과 정규 루프백 호스트(`127.0.0.1` 고정, `localhost` 혼용 방지) 명시 누락 | 해소됨 (2차 확인). 10초 기동 타임아웃·안내(`spec.md` L47-48, `SPEC-004-AC56`) 및 `http://127.0.0.1:8000/` 고정(`adr.md` L35) 반영 |

### 2차 재검토 추가 발견 사항 (`수정 후 진행`)
| 심각도 | 위치 | 내용 | 조치 결과 |
|---|---|---|---|
| 중간 | `spec.md` 3.5절(L107-110, `SPEC-004-AC39`, `SPEC-004-AC66`, `SPEC-004-AC70`), `adr.md` 2.3절(L55-60) | **R2-1**: `Origin` 생략 거부와 `Bearer` 인증(401)의 평가 순서가 `spec.md` L108("유효한 Bearer 단독 요청")과 L110("주소·출처 검증 후 401") 사이에서 어긋나 `tests/test_bridge.py:52, 192-193`(`SPEC-003-AC24`)을 깨뜨릴 위험 | 반영됨 (`spec.md` L107-108 및 `adr.md` 2.3절에 쿠키 포함·인증 교환만 `Origin` 생략 거부, 쿠키 없는 기존 장치·저장소 API는 인증 단계 401/허용 분기 명시) |
| 낮음 | `spec.md` 3.5절(L103-104, `SPEC-004-AC41`, `SPEC-004-AC91`), `adr.md` 2.3절(L50-51, L62) | **R2-2**: 기존 `bridge.py host cert key` HTTPS 실행 유지(`SPEC-004-AC91`)와 `127.0.0.1`·사설 IPv4 전용 `Host` 제한(L104) 간에 CLI `host`가 호스트명(예: `localhost`, `*.local`)일 때의 허용 기준이 불명확함 | 반영됨 (`adr.md` 2.3절에 기존 HTTPS CLI 실행 시 지정한 `host` 허용 명시) |
| 낮음 | `adr.md` 2.2절(L43-44), `bridge.py`(L380, L542-545) | **R2-3**: `BaseHTTPRequestHandler` 기본값(`HTTP/1.0`)은 첫 응답 후 연결을 즉시 닫으므로, "같은 연결" 상호 HMAC 교환을 구현하려면 HTTP/1.1 keep-alive 처리 및 `Content-Length` 없는 NDJSON 스트리밍의 `Connection: close` 명시가 필요함 | 반영됨 (`adr.md` 2.2절에 `HTTP/1.1` keep-alive 및 NDJSON `Connection: close` 명시) |

---

## 2차 재검토 상세 근거 및 권고

### R2-1 (`중간`). `Origin` 생략 거부 vs 쿠키 없는 잘못된/미제출 `Bearer`의 401 우선순위
- **근거**:
  - `spec.md` L107-110: "브라우저가 인증 교환·장치 조회·연결 확인·상태 변경 요청에서 출처를 생략하면... 반드시 거부해야 한다(L107)", "**유효한** Bearer 단독 요청에 출처가 없으면... 반드시 허용해야 한다(L108)", "주소·출처 검증 후 인증이 유효하지 않으면... 401을 반드시 반환해야 한다(L110)".
  - `tests/test_bridge.py:52`는 `Origin` 없이 `Authorization: Bearer expired`로 `POST /api/mic`을 보내 **`401`**을 단언한다.
  - `tests/test_bridge.py:192-193`(`SPEC-003-AC24`)은 `Origin` 없이 `Authorization: Bearer wrong`으로 `PUT`·`DELETE /api/store/...`를 보내 **`401`**을 단언한다.
- **영향**: 구현자가 `spec.md` L108의 "유효한 Bearer" 조건을 출처 검사 단계에 그대로 적용하면, 잘못된 `Bearer wrong`/`expired` 또는 미인증 쿠키 없는 API 요청(`Origin` 생략)이 인증 검사 전에 출처 오류(403)로 거부되어 기존 `tests/test_bridge.py:52, 192-193`과 `SPEC-003-AC24`·`SPEC-004-AC39`가 실패할 수 있다. (참고로 쿠키가 없는 장치·내부 저장소 API 요청은 자동 첨부 자격 증명이 없으므로 `Origin` 생략으로 인한 CSRF 위험이 없고 인증 단계에서 401로 차단된다.)
- **권고**: `spec.md` L108과 `adr.md` L55-60의 평가 순서를 다음처럼 명확히 정리한다.
  1. `Host` 검증 실패 또는 `Origin` 헤더가 **존재하면서** 불일치/`null`인 경우: 인증 방식(`Cookie`/`Bearer`)과 무관하게 항상 인증 전에 거부(403)한다(`SPEC-004-AC40`, `SPEC-004-AC67`, `SPEC-004-AC90`).
  2. `Origin` 헤더가 **생략**된 비-읽기 요청:
     - `Cookie` 헤더가 존재하거나, 인증 교환(1회용 진입 링크·태블릿 연결 코드 교환) 요청이면 거부(403)한다(`SPEC-004-AC70`).
     - `Cookie`가 없는 기존 장치·내부 저장소 API 요청은 출처 생략을 통과시켜 인증 단계로 넘긴다. 그러면 유효한 `Bearer`는 허용(`SPEC-004-AC66`)되고, 잘못되었거나 누락된 인증은 일관되게 `401`을 반환한다(`SPEC-003-AC24`, `SPEC-004-AC39`, `tests/test_bridge.py:52, 192-193`).

### R2-2 (`낮음`). 기존 HTTPS CLI 모드(`SPEC-004-AC91`)의 `host` 인자와 `Host` 허용 목록 정합성
- **근거**: `spec.md` L103-104(`SPEC-004-AC91`, `SPEC-004-AC41`), `adr.md` L50-51, L62, `bridge.py:571-576`.
- **영향**: `bridge.py host cert key` 실행 시 `host`가 `127.0.0.1`이나 사설 IPv4이면 문제가 없으나, TLS 인증서의 호스트명(예: `localhost` 또는 내부 도메인)으로 실행하면 L104("`127.0.0.1`과 방송 PC의 현재 사설 IPv4 주소만") 및 `adr.md` L51("수신 소켓 주소 대조")과 충돌한다.
- **권고**: `adr.md` L62(및 필요 시 `spec.md` L104)에 기존 HTTPS CLI 실행의 허용 목적지가 `127.0.0.1`·현재 사설 IPv4로 한정되는지, 아니면 CLI로 지정한 `host`도 허용하는지 한 줄로 확정한다.

### R2-3 (`낮음`). `BaseHTTPRequestHandler` 기본 `HTTP/1.0`과 "같은 연결" 상호 HMAC 교환 구현 주의
- **근거**: `adr.md` L43-44("같은 연결로 두 난수에 대한 런처용 HMAC을 보낸다. 연동 프로그램은 같은 연결에서 한 번만 런처 증명을 검증"), `bridge.py:380`(`class Handler(BaseHTTPRequestHandler)`), `bridge.py:542-545`(NDJSON 스트리밍은 `Content-Length` 미전송).
- **영향**: Python `BaseHTTPRequestHandler`의 기본 `protocol_version`은 `HTTP/1.0`이므로 첫 응답 직후 연결을 닫아 두 번째 요청을 같은 TCP 연결로 받을 수 없다. 반대로 `HTTP/1.1`을 전역 적용할 때 `Content-Length`가 없는 `/api/x32`·`/api/devices` NDJSON 응답에 `Connection: close`를 명시하지 않으면 HTTP/1.1 클라이언트가 응답 종료를 판별하지 못하고 대기할 수 있다.
- **권고**: `adr.md` 2.2절에 상호 HMAC의 연결 유지 방식(`HTTP/1.1` keep-alive 적용 및 NDJSON 스트리밍 응답의 `Connection: close` 명시)을 한 줄로 기록해 구현 중 프로토콜 오류를 예방한다.

---

## 1차 미해결 결정 사항 처리 확인
1차 리뷰의 미해결 결정 5건은 모두 확정·반영되었다.

1. **만료 시간 확정 (`F-01`)**: 해소됨 — 미사용 `1회용 진입 링크` 2분(120초), `로컬 세션`·`원격 세션` 절대 12시간(43,200초) 확정(`spec.md` L55-58, `adr.md` L69-70).
2. **미인증 방송 PC 화면 정책 (`F-03`)**: 해소됨 — 4단계 이동·공간 편집 유지 및 상단 런처 재실행 안내 표시 확정(`spec.md` L23, L60, `SPEC-004-AC12`, `SPEC-004-AC62`).
3. **대화상자 재열기 및 형식 오류 PIN 정책 (`F-05`)**: 해소됨 — 유효 코드 재사용(`SPEC-004-AC76`) 및 형식 오류 PIN 실패 횟수 제외(`SPEC-004-AC75`) 확정.
4. **`프로그램 종료` 확인 여부 (`F-07`)**: 해소됨 — 미저장 편집·원격 세션 종료 확인 대화상자 상시 표시 확정(`spec.md` L122-123, `SPEC-004-AC82`, `SPEC-004-AC83`).
5. **기존 CLI HTTPS 실행 모드 존치 여부 (`F-10`)**: 해소됨 — 유지 및 `https://` 출처·`Secure` 쿠키 적용 확정(`spec.md` L103, `SPEC-004-AC91`, `adr.md` L62-63; 단 `R2-2` 확인).

---

## 1차 리뷰 상세 기록 (보존)
- **F-01 (`높음`)**: 미사용 진입 링크·세션 만료 미결정 → 2차에서 2분/12시간 절대 만료 확정(`SPEC-004-AC50`~`AC53`).
- **F-02 (`높음`)**: 포트 8000 비밀값 평문 전송 위험·Windows ACL·포트 충돌 안내 누락 → 2차에서 서버 우선 HMAC-SHA256 상호 증명, OS별 사용자 전용 경로·ACL, 한국어 충돌 안내·외부 프로그램 미종료 반영(`SPEC-004-AC54`~`AC55`).
- **F-03 (`높음`)**: `SPEC-002`·`SPEC-003` 대체 범위·`HttpOnly` 세션 판별·`/inputs.html` 및 태블릿 자산 차단 누락 → 2차에서 3.1절 신설, `GET /api/session`, `SPEC-004-AC62`~`AC64`, 기존 테스트 전환 계획(`plan.md` 17~19번) 반영.
- **F-04 (`높음`)**: `Host`/`Origin` 범위 축소·TCP 피어 IP·`Bearer` 호환 및 토큰 비노출 누락 → 2차에서 `SPEC-004-AC40`·`AC41`·`AC66`~`AC70`·`AC87`·`AC90`으로 확장(`R2-1` 세부 보완 권고).
- **F-05 (`높음`)**: 1회용 진입 링크 동시성·교체·외부 거부 보존 및 태블릿 연결 코드 단일 슬롯·형식 오류·재열기·주소 변경 규칙 누락 → 2차에서 `SPEC-004-AC71`~`AC78`로 해소.
- **F-06 (`높음`)**: `src/inputs.ts` 장치 조회 실패 시 복원 누락, `SPEC-004-AC44` 모호한 `즉시`, `bridge.py` 3초 미터 루프·종료 데드락 위험 → 2차에서 `SPEC-004-AC65`·`AC85`·`AC88`·`AC89` 및 `adr.md` 2.6절로 해소.
- **F-07~F-11 (`중간`)**: 원격 버튼 숨김·종료 확인·44px(`AC79`~`AC84`), `ctypes` 다중 NIC·어댑터명(`AC22`, `adr.md` 2.5절), `시작 안내.txt`·배포 패키징·중단 설치 재시도·한글 경로(`AC5`, `AC57`~`AC61`), `AC25` 문구·`SameSite=Strict` 재진입·HTTPS 유지(`AC86`, `AC91`), `plan.md` 테스트 전환·실기 분담 모두 해소.
- **F-12~F-13 (`낮음`)**: 용어 통일·`SPEC-003` 시점 정리·10초 기동 타임아웃(`AC56`)·`127.0.0.1` 고정 모두 해소.

---

## 리뷰 범위 및 한계 (Coverage & Limitations)
- **검토 대상 문서**: `AGENTS.md`, `_templates/review.md`, `domain/glossary.md`, `domain/rules.md`, 1차·2차 `specs/004_oneclick-launch-pairing/{spec.md,adr.md,plan.md}`, `ideas/2026-12-17_oneclick-launch-pairing.md`, `specs/002_device-inputs/{spec.md,review.md}`, `specs/003_unified-workflow-storage/{spec.md,adr.md,review.md}`, `history/` 결정 로그.
- **대조한 코드·테스트**: `bridge.py`, `src/app.ts`, `src/inputs.ts`, `src/store.ts`, `src/editor.ts`(일부), `index.html`, `package.json`, `requirements.txt`, `.gitignore`, `tests/device.test.mjs`, `tests/workflow.test.mjs`(L1-250), `tests/editor.test.mjs`(L1-100), `tests/test_bridge.py`.
- **한계**: 정적 문서·코드 대조 리뷰이며 `npm test` 실행 및 실기 검증(macOS/Windows 배포본 실행, 유선 LAN+Wi-Fi 다중 NIC `ctypes` 열거, iPadOS Safari·Android Chrome QR/PIN 실기 검증, 중단된 `.venv` 재실행 복구 확인)은 구현 이후 단계에서 검증해야 한다.
