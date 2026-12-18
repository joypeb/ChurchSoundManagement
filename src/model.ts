export type Point = [number, number]
export type Kind = keyof typeof types
export type Item = { type: Kind; x: number; y: number; w: number; h: number; angle: number }
export type Room = { name: string; width: number; depth: number; points?: Point[]; items: Item[] }
export {
  types,
  make,
  example,
  area,
  rotate,
  signs,
  resizeDirs,
  corners,
  walls,
  edges,
  sizeOf,
  fits,
  validWalls,
  clamp,
  round,
  signedAngle,
  seatSpan,
  resizeRoom,
  degrees,
  snapAngle,
  moveVertex,
  fitWalls,
}
const types = {
  stage: ['무대', 'var(--stage)', 10, 3],
  seats: ['객석', 'var(--seats)', 5, 6],
  main: ['주 스피커', 'var(--main)', 0.9, 1],
  monitor: ['모니터 스피커', 'var(--monitor)', 1, 0.75],
  sub: ['서브 스피커', 'var(--sub)', 1.2, 1],
  mic: ['UMIK-1', 'var(--mic)', 0.8, 0.8],
} as const
const make = (
  type: Kind,
  x: number,
  y: number,
  angle = 0,
  w: number = types[type][2],
  h: number = types[type][3],
) => ({ type, x, y, w, h, angle })
const example = {
  name: '본당 · 예시',
  width: 18,
  depth: 14,
  items: [
    make('stage', 9, 2, 0, 12, 3),
    make('seats', 5, 9, 0, 5.8, 7.6),
    make('seats', 13, 9, 0, 5.8, 7.6),
    make('main', 2, 3),
    make('main', 16, 3),
    make('monitor', 6, 2.8, 180),
    make('monitor', 12, 2.8, 180),
    make('sub', 4, 4.2),
    make('sub', 14, 4.2),
    make('mic', 9, 9),
  ],
}
const area = (p: Item) => ['stage', 'seats'].includes(p.type)
const rad = (a: number) => (a * Math.PI) / 180
function rotate(x: number, y: number, a: number): Point {
  const c = Math.cos(rad(a)),
    s = Math.sin(rad(a))
  return [x * c - y * s, x * s + y * c]
}
const signs = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
]
const resizeDirs = [...signs, [0, -1], [1, 0], [0, 1], [-1, 0]]
function corners(p: Item): Point[] {
  return signs.map(([i, j]) => {
    const [dx, dy] = rotate((i * p.w) / 2, (j * p.h) / 2, p.angle)
    return [p.x + dx, p.y + dy]
  })
}
const walls = (r: Room): Point[] =>
  r.points ?? [
    [0, 0],
    [r.width, 0],
    [r.width, r.depth],
    [0, r.depth],
  ]
const edges = (v: Point[]): [Point, Point][] => v.map((a, i) => [a, v[(i + 1) % v.length]])
const cross = ([x, y]: Point, [u, v]: Point, [a, b]: Point) => (u - x) * (b - y) - (v - y) * (a - x)
const sizeOf = (v: Point[]) => edges(v).reduce((s, [a, b]) => s + cross([0, 0], a, b), 0) / 2
const eps = 1e-10
function onLine(a: Point, b: Point, p: Point) {
  return Math.abs(cross(a, b, p)) < eps && p.every((x, i) => (x - a[i]) * (x - b[i]) <= eps)
}
function crosses(a: Point, b: Point, c: Point, d: Point) {
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0
}
function inside(v: Point[], p: Point) {
  let hit = false
  for (const [a, b] of edges(v)) {
    if (onLine(a, b, p)) return true
    if (a[1] > p[1] !== b[1] > p[1] && cross(a, b, p) * (b[1] - a[1]) > 0) hit = !hit
  }
  return hit
}
function fits(r: Room, p: Item) {
  const v = walls(r),
    box = corners(p)
  if (!inside(v, [p.x, p.y]) || !box.every((a) => inside(v, a))) return false
  // 벽의 양 끝이 본체 경계에 있어도 그 사이가 본체 내부를 통과할 수 있다.
  const sides = edges(box)
  return !edges(v).some(([a, b]) => {
    let from = 0,
      to = 1
    for (const [c, d] of sides) {
      const start = cross(c, d, a) - eps,
        end = cross(c, d, b) - eps
      if (start <= 0 && end <= 0) return false
      if (start <= 0) from = Math.max(from, start / (start - end))
      if (end <= 0) to = Math.min(to, start / (start - end))
    }
    return from < to
  })
}
function validWalls(r: Room) {
  const v = walls(r)
  if (
    !Array.isArray(v) ||
    v.length < 3 ||
    v.length > 48 ||
    !v.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
  )
    return false
  return (
    Math.abs(sizeOf(v)) > 1 &&
    edges(v).every(
      ([a, b], i) =>
        Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.15 + 1e-13 &&
        edges(v).every(
          ([c, d], j) => i === j || (!crosses(a, b, c, d) && (c === a || c === b || !onLine(a, b, c))),
        ),
    )
  )
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const inRange = (v: number, min: number, max: number) => Number.isFinite(v) && min <= v && v <= max
const round = (v: number) => +v.toFixed(2)
const signedAngle = (a: number) => (a > 180 ? a - 360 : a)
function seatSpan(length: number, chair: number, pitch: number) {
  if (length + eps < chair) return 0
  return chair + Math.floor((length - chair + eps) / pitch) * pitch
}
function resizeRoom(r: Room, width: number, depth: number, left = false, up = false) {
  const points: Point[] = walls(r).map(([x, y]) => [(x * width) / r.width, (y * depth) / r.depth])
  const items = r.items.map((p) => ({
    ...p,
    x: p.x + (left ? width - r.width : 0),
    y: p.y + (up ? depth - r.depth : 0),
  }))
  return { ...r, width, depth, points, items }
}
const degrees = (a: number) => (a % 360 < 0 ? ((a % 360) + 360) % 360 : a % 360)
function snapAngle(angle: number) {
  const nearest = Math.round(angle / 90) * 90
  return degrees(Math.abs(angle - nearest) <= 5 ? nearest : Math.round(angle))
}
function moveVertex(r: Room, i: number, x: number, y: number) {
  const v = walls(r).slice()
  v[i] = [x, y]
  return fitWalls(r, v)
}
function bounds(v: Point[]) {
  const xs = v.map((a) => a[0]),
    ys = v.map((a) => a[1])
  const left = Math.min(...xs),
    top = Math.min(...ys)
  const width = Math.max(...xs) - left,
    depth = Math.max(...ys) - top
  return { left, top, width, depth }
}
function fitWalls(r: Room, v: Point[]) {
  const { left, top, width, depth } = bounds(v)
  const points: Point[] = v.map(([a, b]) => [a - left, b - top])
  const items = r.items.map((p) => ({ ...p, x: p.x - left, y: p.y - top }))
  return { next: { ...r, width, depth, points, items }, left, top }
}

export function problem(r: Room) {
  if (typeof r?.name !== 'string' || !r.name.trim() || [...r.name].length > 60)
    return '공간 이름은 1~60자로 입력하세요. 공백만 입력할 수 없습니다.'
  if (![r.width, r.depth].every((n) => inRange(n, 3, 100))) return '폭과 깊이는 3~100 m로 입력하세요.'
  if ((r.points !== undefined && !Array.isArray(r.points)) || !validWalls(r))
    return '공간 외곽을 확인하세요. 꼭짓점 3~48개, 벽 길이 0.15 m 초과, 면적 1 m² 초과, 교차와 중첩 금지.'
  const { width, depth, left, top } = bounds(walls(r))
  if (
    [left, top, width - r.width, depth - r.depth].some((v) => Math.abs(v) > 1e-7 + Number.EPSILON * 100)
  )
    return '공간 외곽의 원점 또는 치수가 일치하지 않습니다.'
  if (!Array.isArray(r.items) || r.items.length > 300) return '항목 목록이 필요합니다. 최대 300개입니다.'
  for (const p of r.items) {
    if (typeof p?.type !== 'string' || !Object.hasOwn(types, p.type))
      return '등록되지 않은 항목 종류입니다.'
    if (
      ![p.x, p.y, p.w, p.h, p.angle].every(Number.isFinite) ||
      !inRange(p.angle, 0, 360) ||
      p.angle === 360
    )
      return '항목 좌표, 크기와 각도(0° 이상 360° 미만)를 확인하세요.'
    if (
      ![p.w, p.h].every((n) => inRange(n, 0.5, 100)) ||
      (!area(p) && (p.w !== types[p.type][2] || p.h !== types[p.type][3]))
    )
      return types[p.type][0] + ' 크기가 허용 범위를 벗어났습니다.'
    if (!fits(r, p)) return types[p.type][0] + ' 본체가 공간 외곽을 벗어났습니다.'
  }
  return ''
}
export const valid = (r: Room) => !problem(r)
export function parseRoom(json: string): Room {
  const r: Room = JSON.parse(json)
  const error = problem(r)
  if (error) throw Error(error)
  const { name, width, depth, points } = r
  return {
    name,
    width,
    depth,
    points,
    items: r.items.map(({ type, x, y, w, h, angle }) => ({ type, x, y, w, h, angle })),
  }
}
export function mirrorSnap(r: Room, p: Item, next: Item, pixel: number, enabled: boolean) {
  let guide: Item | null = null
  if (!enabled) return null
  let distance = 15 * pixel
  for (const other of r.items) {
    if (other === p || other.type !== p.type) continue
    const x = r.width - other.x,
      y = other.y,
      d = Math.hypot(next.x - x, next.y - y)
    if (d < distance - 1e-12 && fits(r, { ...next, x, y })) {
      guide = other
      distance = d
    }
  }
  return guide
}

export function place(r: Room, type: Kind) {
  if (r.items.length >= 300) return null
  const p = make(type, r.width / 2, r.depth / 2)
  p.w = Math.min(p.w, r.width)
  p.h = Math.min(p.h, r.depth)
  if (fits(r, p)) return p
  // 가능한 중심 영역의 꼭짓점은 두 접촉선(벽-모서리 또는 꼭짓점-변)의 교점이다.
  const contacts: [Point, Point][] = []
  const box = corners({ ...p, x: 0, y: 0 })
  for (const [[x, y], [u, v]] of edges(walls(r))) {
    for (const [[a, b], [c, d]] of edges(box)) {
      contacts.push(
        [
          [x - a, y - b],
          [u - a, v - b],
        ],
        [
          [x - a, y - b],
          [x - c, y - d],
        ],
      )
    }
  }
  for (const [i, [a, b]] of contacts.entries()) {
    for (let j = 0; j < i; j++) {
      const [c, d] = contacts[j]
      const start = cross(c, d, a),
        end = cross(c, d, b)
      if (start === end || start * end > 0 || cross(a, b, c) * cross(a, b, d) > 0) continue
      const t = start / (start - end)
      p.x = a[0] + t * (b[0] - a[0])
      p.y = a[1] + t * (b[1] - a[1])
      if (fits(r, p)) return p
    }
  }
  return null
}
