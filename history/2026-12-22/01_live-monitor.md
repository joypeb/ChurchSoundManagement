# 2026-12-22 세션 01 — 실시간 모니터 구현
tags: [SPEC-007] [decision]
links: specs/007_live-monitor/spec.md

- [SPEC-007][domain] 수집 신호·상태 스트립·X32 채널 이름·개별 원음·OSC 대체 모드·탭 포인트·보정 파일을 등록했다 → domain/glossary.md
- [SPEC-007][bug] 장치 조회 본문 수신 후 세션을 재확인하고 유효한 미터 패킷만 수신 기한을 갱신하도록 수정했다 → bridge.py
- [SPEC-007][decision] 장치별 공유 수집·화면별 선택·순수 Python 분석·로컬 보정과 메인화면을 구현했다. 실기 음압·30분 부하·FW 4.06 확인은 남아 있다 → specs/007_live-monitor/plan.md
