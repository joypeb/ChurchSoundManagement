import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  example,
  make,
  valid,
  walls,
  fits,
  moveVertex,
  fitWalls,
  resizeRoom,
  place,
  mirrorSnap,
  degrees,
  signedAngle,
  snapAngle,
  seatSpan,
  parseRoom,
} from '../dist/model.js'

const room = { name: '본당', width: 10, depth: 10, items: [] }
const rectangle = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
]
const read = (data) => parseRoom(JSON.stringify(data))

test('SPEC-001-AC1 SPEC-001-AC29 프로토타입 예시와 꼭짓점 없는 파일을 복원한다', () => {
  const data = JSON.parse(readFileSync(new URL('fixtures/example.json', import.meta.url), 'utf8'))
  assert.deepEqual({ ...example, points: walls(example) }, { ...data, points: walls(data) })
  assert.deepEqual(walls(read(room)), rectangle)
  assert.deepEqual(read(data).items, data.items)
})

test('SPEC-001-AC4 SPEC-001-AC32 각 벽을 돌출시킨 뒤 꼭짓점을 지우면 원점과 배치가 복원된다', () => {
  const original = { ...room, points: rectangle, items: [make('mic', 2, 3), make('main', 7, 8)] }
  const peaks = [
    [5, -2],
    [12, 5],
    [5, 12],
    [-2, 5],
  ]
  peaks.forEach(([x, y], i) => {
    const points = rectangle.toSpliced(i + 1, 0, [
      Math.min(10, Math.max(0, x)),
      Math.min(10, Math.max(0, y)),
    ])
    const { next } = moveVertex({ ...original, points }, i + 1, x, y)
    assert.ok(valid(next))
    assert.equal(next.width, i % 2 ? 12 : 10)
    assert.equal(next.depth, i % 2 ? 10 : 12)
    assert.deepEqual(
      next.items,
      original.items.map((p) => ({ ...p, x: p.x + (i === 3 ? 2 : 0), y: p.y + (i === 0 ? 2 : 0) })),
    )
    assert.deepEqual(fitWalls(next, next.points.toSpliced(i + 1, 1)).next, original)
  })
})

test('SPEC-001-AC5 꼭짓점 부족, 교차, 겹치는 변을 거부한다', () => {
  assert.ok(valid({ ...room, points: rectangle.slice(0, 3) }))
  for (const points of [
    rectangle.slice(0, 2),
    [
      [0, 0],
      [10, 0],
      [0, 8],
      [10, 10],
      [0, 10],
    ],
    [
      [0, 0],
      [10, 0],
      [8, 0],
      [10, 10],
      [0, 10],
    ],
  ])
    assert.equal(valid({ ...room, points }), false)
})

test('SPEC-001-AC6 중심과 네 모서리가 안에 있어도 오목한 벽이 본체를 자르면 거부한다', () => {
  const notch = {
    ...room,
    points: [
      [0, 0],
      [10, 0],
      [10, 10],
      [8, 4],
      [6, 10],
      [0, 10],
    ],
  }
  assert.ok(valid(notch))
  assert.equal(fits(notch, make('stage', 5, 6, 0, 9, 2)), false)
})

test('SPEC-001-AC9 SPEC-001-AC31 손잡이 맞춤과 직접 입력을 구분한다', () => {
  assert.deepEqual([85, 95, 96].map(snapAngle), [90, 90, 96])
  assert.deepEqual([-180, 360, 89.5, 359].map(degrees).map(signedAngle), [180, 0, 89.5, -1])
})

test('SPEC-001-AC11 SPEC-001-AC12 15 CSS 픽셀 미만의 가장 가까운 같은 종류만 맞춘다', () => {
  const p = make('main', 9, 3)
  const target = make('main', 2, 3)
  const r = { ...room, width: 18, items: [p, make('main', 1.98, 3), target] }
  const next = { ...p, x: 16 - 14 / 16 }
  assert.deepEqual(mirrorSnap(r, p, next, 1 / 16, true), target)
  assert.equal(mirrorSnap(r, p, { ...p, x: 16 - 15 / 16 }, 1 / 16, true), null)
  assert.equal(mirrorSnap(r, p, next, 1 / 16, false), null)
  assert.equal(mirrorSnap({ ...r, items: [p, make('sub', 2, 3)] }, p, next, 1 / 16, true), null)
})

test('SPEC-001-AC13 SPEC-001-AC14 의자가 완전히 들어가는 최대 행과 열만 차지한다', () => {
  for (const [size, pitch] of [
    [0.6, 0.72],
    [0.61, 0.95],
  ]) {
    assert.equal(seatSpan(0.5, size, pitch), 0)
    assert.equal(seatSpan(1, size, pitch), size)
    assert.equal(seatSpan(size + pitch - 0.001, size, pitch), size)
    assert.equal(seatSpan(size + pitch, size, pitch), size + pitch)
  }
})

test('SPEC-001-AC19 SPEC-001-AC20 SPEC-001-AC21 이름과 폭·깊이의 양쪽 한계를 검사한다', () => {
  for (const name of [' ', '가'.repeat(61)]) assert.equal(valid({ ...room, name }), false)
  for (const name of ['가', '가'.repeat(60)]) assert.ok(valid({ ...room, name, width: 3, depth: 100 }))
  for (const key of ['width', 'depth']) {
    for (const value of [2.99, 100.01]) assert.equal(valid({ ...room, [key]: value }), false)
  }
})

test('SPEC-001-AC22 일직선 꼭짓점 48개까지 허용한다', () => {
  const points = [...Array.from({ length: 45 }, (_, i) => [i / 5, 0]), ...rectangle.slice(1)]
  assert.ok(valid({ ...room, points }))
  assert.equal(valid({ ...room, points: [...points, [0, 5]] }), false)
})

test('SPEC-001-AC23 벽 길이와 면적의 하한은 포함하지 않는다', () => {
  const split = (x) => valid({ ...room, points: rectangle.toSpliced(1, 0, [x, 0]) })
  assert.equal(split(0.15), false)
  assert.ok(split(0.151))
  const triangle = (y) =>
    valid({
      ...room,
      width: 4,
      depth: 4,
      points: [
        [0, 0],
        [4, 4],
        [2, y],
      ],
    })
  assert.equal(triangle(2.5), false)
  assert.ok(triangle(2.51))
})

test('SPEC-001-AC24 같은 위치에 항목 300개까지 허용한다', () => {
  const items = Array.from({ length: 299 }, () => make('mic', 1, 1))
  assert.ok(valid({ ...room, items }))
  items.push(make('mic', 1, 1))
  assert.ok(valid({ ...room, items }))
  assert.equal(valid({ ...room, items: [...items, make('mic', 1, 1)] }), false)
})

test('SPEC-001-AC25 UMIK-1이 벽에 닿아도 되지만 회전 후 이탈하면 거부한다', () => {
  assert.ok(fits(room, make('mic', 0.4, 5)))
  assert.equal(fits(room, make('mic', 0.4, 5, 45)), false)
})

test('SPEC-001-AC26 치수 입력과 모서리 끌기는 기준점이 다르며 축소 실패 시 원본을 보존한다', () => {
  const stage = make('stage', 7, 7, 0, 4, 3)
  const r = { ...room, items: [stage] }
  const original = structuredClone(r)
  const small = resizeRoom(r, 8, 10)
  assert.equal(valid(small), false)
  assert.deepEqual(small.items, [stage])
  assert.deepEqual(resizeRoom(r, 12, 13, true, true).items, [{ ...stage, x: 9, y: 10 }])
  assert.deepEqual(r, original)
})

test('SPEC-001-AC30 SPEC-001-AC35 폭과 원점 오차를 검사하고 고정 크기 변경을 거부한다', () => {
  for (const delta of [9e-8, 11e-8]) {
    for (const data of [
      { ...room, points: rectangle, width: 10 + delta },
      { ...room, points: rectangle.map(([x, y]) => [x + delta, y]) },
    ]) {
      if (delta <= 1e-7) assert.doesNotThrow(() => read(data))
      else assert.throws(() => read(data))
    }
  }
  assert.throws(() => read({ ...room, items: [make('mic', 3, 3, 0, 1, 0.8)] }))
})

test('SPEC-001-AC33 중점 우선, 오목한 공간의 대체 위치, 공간 부족을 구분한다', () => {
  assert.deepEqual(place(room, 'mic'), make('mic', 5, 5))
  const corner = (width) => ({
    ...room,
    points: [
      [0, 0],
      [10, 0],
      [10, width],
      [width, width],
      [width, 10],
      [0, 10],
    ],
  })
  const r = corner(0.8)
  const p = place(r, 'mic')
  assert.ok(p && fits(r, p))
  assert.equal(place(corner(0.7), 'mic'), null)
})

test('SPEC-001-AC6 양 끝이 본체 경계에 있는 벽도 내부를 통과할 수 있다', () => {
  const r = {
    ...room,
    points: [
      [0, 0],
      [10, 0],
      [10, 10],
      [6, 10],
      [6, 6],
      [4, 4],
      [4, 10],
      [0, 10],
    ],
  }
  assert.ok(valid(r))
  assert.equal(fits(r, make('stage', 5, 5, 0, 6, 2)), false)
})

test('SPEC-001-AC6 SPEC-001-AC33 오목 공간의 외부 홈에 경계만 맞물린 배치를 거부한다', () => {
  const uShape = {
    ...room,
    points: [
      [0, 0],
      [10, 0],
      [10, 10],
      [7, 10],
      [7, 2],
      [3, 2],
      [3, 10],
      [0, 10],
    ],
  }
  assert.ok(valid(uShape))
  assert.equal(fits(uShape, make('stage', 5, 3, 0, 4, 2)), false)

  const alcove = {
    ...room,
    points: [
      [0, 0],
      [10, 0],
      [10, 10],
      [5.4, 10],
      [5.4, 2],
      [4.6, 2],
      [4.6, 10],
      [0, 10],
    ],
  }
  assert.ok(valid(alcove))
  assert.equal(fits(alcove, make('mic', 5, 2.4)), false)
  const placed = place(alcove, 'mic')
  assert.ok(placed && fits(alcove, placed))
})

test('SPEC-001-AC5 짧은 벽의 미세한 자기 교차를 거부한다', () => {
  const tinyCross = {
    ...room,
    points: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 5.2],
      [0.2, 5.2],
      [0.2, 5],
      [0.05, 5.2 + 1e-8],
    ],
  }
  assert.equal(valid(tinyCross), false)
})
