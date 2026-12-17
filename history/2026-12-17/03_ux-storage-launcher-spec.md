# 2026-12-17 세션 03 — 통합 작업 흐름·내부 저장소·원클릭 실행 아이디어 및 SPEC-003 초안
tags: [SPEC-003] [decision] [idea] [domain]
links: ideas/2026-12-17_unified-ux-launcher.md, specs/003_unified-workflow-storage/spec.md

- [SPEC-003][idea] UI·UX 통일, 4단계 흐름, 내부 저장소, 원클릭 실행·QR/PIN 연결 아이디어 정리 및 SPEC-003/004 분할 확정 → ideas/2026-12-17_unified-ux-launcher.md
- [SPEC-003][decision] 단일 웹 화면 통합, 공간·예배 프로필 분리 파일 저장(`data/`), 마지막 선택 자동 복원(`SPEC-002-AC41` 대체) 결정 → specs/003_unified-workflow-storage/adr.md
- [domain] 작업 단계, 단계 목차, 예배 프로필, 내부 저장소, 문맥형 속성 패널 용어 추가 → domain/glossary.md
- [SPEC-003][decision] GPT-6.3-Astra 크로스 모델 리뷰 16건 반영: 인증 후 독립 자동 복원, 단일 파일(`data/store.json`) 원자 교체, `SPEC-002-AC41` 대체 범위 명시 → specs/003_unified-workflow-storage/review.md
- [SPEC-003][decision] GPT-6 (Codex) 2차 재검토(`수정 후 진행`) 잔여 4대 예외(저장소 손상 구분, 일반 쓰기 실패 보존, 인증 만료·지연 응답 무시, 선택 기록 갱신 시점)와 `SPEC-003-AC28`~`SPEC-003-AC47` 반영 및 스펙 확정 → specs/003_unified-workflow-storage/review.md
- [SPEC-003][decision] SPEC-003 전체 구현·회귀 테스트(Python 9/9, Node/Playwright 43/43, AC 47/47)·이해 리포트 완료 → reports/SPEC-003_unified-workflow-storage.md
