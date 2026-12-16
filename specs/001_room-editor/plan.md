# 구현 플랜 — SPEC-001: 예배당 2D 공간 편집기

- 관련 스펙: [spec.md](./spec.md) | [adr.md](./adr.md)

> 작업 순서와 체크박스만 적는다. 코드 샘플이나 ERD는 넣지 않는다.

## 작업 목록
- [ ] 1. 실제 예배당 치수와 태블릿 조작을 프로토타입으로 확인하고 제한값을 검토한다.
- [x] 2. Antigravity의 Gemini 4 Neon으로 세 문서를 검증하고 [review.md](./review.md)에 결과를 기록했다.
- [x] 2.1. 초안의 발견 사항을 검토해 반영하고 Gemini 4 Neon으로 재검증했다.
- [x] 3. TypeScript 엄격 검사와 테스트 환경을 구성하고 프로토타입의 예시 배치와 JSON 파일을 테스트 자료로 확보한다.
- [x] 4. 배치와 공간 외곽 검증을 구현하고 경계 접촉, 오목한 벽, 회전 후 이탈을 시험한다 (SPEC-001-AC5, SPEC-001-AC6, SPEC-001-AC23, SPEC-001-AC25, SPEC-001-AC26).
- [x] 5. SVG 평면과 공간 생성, 치수 조절, 벽 편집을 구현하고 네 방향으로 돌출시켜 시험한다 (SPEC-001-AC1, SPEC-001-AC2, SPEC-001-AC3, SPEC-001-AC4, SPEC-001-AC19, SPEC-001-AC20, SPEC-001-AC21, SPEC-001-AC22, SPEC-001-AC32).
- [x] 6. 항목 추가, 선택, 이동, 삭제와 입력란의 키 처리를 구현하고 시험한다 (SPEC-001-AC7, SPEC-001-AC8, SPEC-001-AC24, SPEC-001-AC33).
- [x] 7. 회전, 정면 표시, 좌우 대칭 맞춤과 유도선을 구현하고 임계값을 시험한다 (SPEC-001-AC9, SPEC-001-AC10, SPEC-001-AC11, SPEC-001-AC12, SPEC-001-AC28, SPEC-001-AC31).
- [x] 8. 무대와 객석 크기 조절과 의자 중앙 정렬을 구현하고 축소와 재확대를 시험한다 (SPEC-001-AC13, SPEC-001-AC14, SPEC-001-AC27).
- [x] 9. JSON 저장과 불러오기를 구현하고 기존 파일 복원, 오류와 취소 시 배치 보존을 시험한다 (SPEC-001-AC15, SPEC-001-AC16, SPEC-001-AC17, SPEC-001-AC29, SPEC-001-AC30, SPEC-001-AC34, SPEC-001-AC35).
- [ ] 10. Windows·macOS PC(1280×720)와 실물 태블릿(768×1024 CSS 픽셀 기준)에서 마우스와 터치로 편집하고 기기 간 파일 복원을 시험한다 (SPEC-001-AC18).
- [x] 11. 이해 리포트와 퀴즈 5개를 작성한다 (`reports/SPEC-001_room-editor.md`).
