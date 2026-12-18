# 2026-12-18 세션 01 — SPEC-005 원하는 소리 스펙 작성 및 1·2차 리뷰
tags: [SPEC-005] [decision] [domain]
links: specs/005_sound-goal/spec.md

- [SPEC-005][domain] 소리 목표·음향 경로·대표 사운드 형식·세부 조절 축·피하고 싶은 증상·자유 메모 6개 표준 용어를 추가하고 예배 프로필 정의에 소리 목표를 통합했다 → domain/glossary.md
- [SPEC-005][decision] 구버전 내부 저장소 읽기에서는 소리 목표 키 부재(`'soundGoal' not in data`)만 기본값으로 보정하고, PUT 저장 요청에서는 소리 목표를 필수로 검증(400)한다 → specs/005_sound-goal/adr.md
- [SPEC-005][decision] `spec-writer` 초안과 `spec-reviewer` 1·2차 리뷰(`F-01`~`F-10`, `R2-1`~`R2-3`)를 모두 반영해 `SPEC-005-AC1`~`AC46`을 확정했다 → specs/005_sound-goal/review.md
- [SPEC-005][decision] 3단계 원하는 소리 편집·통합 저장·구버전 하위 호환 구현, 전체 테스트(Python 20건·Playwright 52건) 통과 및 이해 리포트·퀴즈 작성 완료 → src/sound.ts, bridge.py, tests/sound.test.mjs, reports/SPEC-005_sound-goal.md
