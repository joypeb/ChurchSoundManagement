# 2026-12-18 세션 03 — 예배 음향 관리 화면 개편 구현
tags: [SPEC-006] [decision]
links: specs/006_apple-ui-redesign/spec.md

- [SPEC-006][decision] 네 작업 단계의 고정 바, 예배 프로필 초안, 평면도 조작과 입력 채널 뱅크를 구현하고 전체 회귀 테스트를 통과했다 → reports/SPEC-006_apple-ui-redesign.md
- [SPEC-006][bug] 문맥형 속성 패널 전환 뒤 평면도 축척을 계산하고 같은 크기의 중복 갱신을 막아 끌기 좌표 오차를 해소했다 → src/editor.ts
- [SPEC-006][decision] 컨텍스트 메뉴에 공간과 예배 프로필의 개별 저장을 추가하고 이름 변경 시 최신 저장본의 이름만 수정한다 → specs/006_apple-ui-redesign/adr.md
- [SPEC-006][bug] 구버전 연동 프로그램이 이름 변경 주소를 식별자로 해석할 때 기존 편집을 유지하고 재시작 방법을 안내한다 → src/store.ts
- [SPEC-006][bug] PR 6 리뷰를 반영해 원하는 소리의 두 저장 경로를 통일하고 버튼 스타일과 프로토타입 입력 이름 처리를 수정했다 → src/inputs.ts, app.css, prototypes/apple-design-ui.html
