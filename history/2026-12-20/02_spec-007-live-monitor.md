# 2026-12-20 세션 02 — main 머지 및 SPEC-007 실시간 모니터링 스펙 작성·2차 리뷰
tags: [SPEC-007] [decision] [idea]
links: specs/007_live-monitor/spec.md, specs/007_live-monitor/review.md, ideas/2026-12-18_main-screen.md

- [SPEC-007][decision] 4단계 메인화면을 1차 `SPEC-007`(읽기 전용 실시간 모니터링·상세 설정, 순수 Python DSP 우선, 브랜치 `spec/007-live-monitor`)과 2차 `SPEC-008`(구간 수집·AI 조정안·쓰기/되돌리기·AI 채팅)으로 분할 확정 → specs/007_live-monitor/spec.md
- [SPEC-007][decision] `spec-writer`(Codex GPT-6.3-Astra) 초안 및 1차 리뷰 반영과 `spec-reviewer`(Gemini 4 Neon High) 1·2차 독립 크로스 모델 리뷰(`F-01`~`F-08`·`R2-1`~`R2-2` 전건 반영)를 완료해 `SPEC-007-AC1`~`AC112`를 판정 `수정 후 진행`으로 확정 → specs/007_live-monitor/review.md
- [idea] 2차 AI 채팅은 `예배 프로필` 기준으로 세션을 저장하고, 하위 모델이 사용자 요청을 받아 상위 모델 전달용 파싱·조합안을 제안한 뒤 승인 시 상위 모델에 구조화해 전달하는 2단계 AI 라우팅을 다음 아이디어로 기록 → ideas/2026-12-18_main-screen.md
