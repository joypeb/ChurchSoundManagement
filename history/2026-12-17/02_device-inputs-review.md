# 2026-12-17 세션 02 — 장치 연결 리뷰 수정
tags: [SPEC-002] [bug]
links: specs/002_device-inputs/spec.md

- [SPEC-002][bug] 오디오 판정 기한과 종료 대기를 분리하고 잘못된 인증 코드와 장치 조회 실패를 구분했다 → audio_probe.py, bridge.py, src/inputs.ts
- [SPEC-002][bug] HTTP 요청 읽기에 시간 제한을 두고 누락된 빌드 파일에 404를 반환한다 → bridge.py
