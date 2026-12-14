# SPEC-NNN: <기능 제목>

- 상태: 초안 | 리뷰중 | 승인됨 | 완료됨
- 선행 아이디어: (없으면 생략, 있으면 `../../ideas/YYYY-MM-DD_<slug>.md`)
- 관련 문서: [adr.md](./adr.md) | [plan.md](./plan.md) | [review.md](./review.md) | [glossary.md](../../domain/glossary.md)

> 이 문서의 키워드 `반드시 ~해야 한다 (MUST)`, `반드시 ~해서는 안 된다 (MUST NOT)`, `~하는 것을 권장한다 (SHOULD)`, `~하지 않는 것을 권장한다 (SHOULD NOT)`, `~할 수 있다 (MAY)`는 RFC 2119 기준을 따른다.

## 1. 목표
- 무엇을 만드는지 한두 문장으로 명확히 적는다. (구현 방법은 쓰지 않는다.)

## 2. 범위 외 (Non-Goals)
- 이번에 만들지 않는 것을 명확히 적는다.

## 3. 요구사항
- [조건]이면, [주어]는 [행동]을 반드시 ~해야 한다 (MUST).
- [주어]는 [금지 대상]을 반드시 ~해서는 안 된다 (MUST NOT).

## 4. 수용 기준 (Acceptance Criteria)
> 모든 테스트 코드에는 아래 `SPEC-NNN-ACn` 식별자를 표기한다.

- **SPEC-NNN-AC1**: [조건]이면, [주어]는 [검증 가능한 결과]를 반드시 반환해야 한다 (MUST).
- **SPEC-NNN-AC2**: [조건]이면, [주어]는 [검증 가능한 결과]를 반드시 거부해야 한다 (MUST).
