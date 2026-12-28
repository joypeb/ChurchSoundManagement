# 2026-12-28 세션 01 — SPEC-008 PR #8 1차 크로스 모델 리뷰 지적 15건 반영
tags: [SPEC-008] [bug]
links: specs/008_live-monitor-hardening/plan.md

- [SPEC-008][bug] PR #8 1차 `ocr delegate` 리뷰 지적 15건(H1~H3·M1~M10·L1~L2: 보정 GET/POST 경합, 감도 헤더 전체 검증, 유효 레벨·보정 누락·워커 ID 계측, 1초 경계 우선순위·타임아웃 드리프트, USB 스냅샷 일관성, 장치별/엄격 쿼리 `/api/metrics`, 재선택 세대, 회귀 테스트 보강)을 모두 수정해 Python 44건·Playwright 67건 통과 → calibration.py, live.py, bridge.py, src/monitor.ts
