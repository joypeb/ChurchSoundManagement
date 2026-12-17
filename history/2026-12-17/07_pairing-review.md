# 2026-12-17 세션 07 — 태블릿 연결 리뷰 반영
tags: [SPEC-004] [bug]
links: specs/004_oneclick-launch-pairing/spec.md

- [SPEC-004][bug] 태블릿 연결 코드 발급 중에는 같은 화면에서 추가 요청을 보내지 않고 대화상자를 다시 열어도 진행 중인 결과를 사용한다. HTTPS는 대기 중인 사설 주소만 선택할 수 있다 → src/app.ts, bridge.py, tests/workflow.test.mjs
- [SPEC-004][bug] 목적지 검증은 현재 주소만 읽는다. macOS 어댑터 이름은 태블릿 연결 코드 요청에서만 조회하고 1초 초과 시 인터페이스 이름을 쓴다 → network.py, bridge.py, tests/test_launch.py
