# 2026-12-23 세션 01 — 실시간 모니터 장치 검증
tags: [SPEC-007] [decision]
links: specs/007_live-monitor/spec.md

- [SPEC-007][bug] FW 4.06 실측에 따라 설정 조회를 8개씩 나누고 UOUT 숫자와 FX 센드 버스를 해석했다 → live.py, routing.py
- [SPEC-007][decision] 실제 두 오디오 장치가 Mac 두 세션에서 30분간 각각 3,600회 갱신돼 순수 Python을 유지한다. 음압 교정과 실제 태블릿 검증은 남아 있다 → specs/007_live-monitor/adr.md
