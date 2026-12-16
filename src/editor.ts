import {
  type Room,
  type Point,
  type Item,
  type Kind,
  example,
  types,
  area,
  rotate,
  signs,
  corners,
  walls,
  edges,
  sizeOf,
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
  place,
  mirrorSnap,
  parseRoom,
  problem,
  valid,
} from './model.js'
const $ = (id: string) => document.getElementById(id)!
const input = (id: string) => $(id) as HTMLInputElement
const list = $('list') as HTMLSelectElement
const dialog = $('dialog') as HTMLDialogElement
const form = $('form') as HTMLFormElement
const plan = document.querySelector<SVGSVGElement>('#plan')!
let room: Room,
  selected: number,
  editing = false,
  guide: Item | null = null,
  vertex = -1
let drag: {
  id: number
  start: DOMPoint
  action: string
  i: number
  p: Item
  r: Room
  space: boolean
} | null = null
let baseline: string | null
const snapshot = () => JSON.stringify([room.name, room.width, room.depth, walls(room), room.items])
const dirty = () => baseline !== snapshot()
function openRoom(r: Room, fresh = false) {
  room = r
  selected = vertex = -1
  editing = false
  baseline = fresh ? null : snapshot()
  $('message').textContent = ''
  $('title').textContent = r.name
  render()
}
function floor() {
  const { width: w, depth: h } = room
  $('size').textContent = w + ' m × ' + h + ' m · ' + round(Math.abs(sizeOf(walls(room)))) + ' m²'
  if (!drag?.space && plan.clientWidth > 0 && plan.clientHeight > 0) {
    $('drawing').removeAttribute('transform')
    const pad = Math.max(w / plan.clientWidth, h / plan.clientHeight) * 58
    plan.setAttribute('viewBox', [-pad, -pad, w + 2 * pad, h + 2 * pad].join(' '))
  }
  $('floor').innerHTML = `<polygon points="${walls(room).join(' ')}" fill="white"/>
 <polygon points="${walls(room).join(' ')}" fill="url(#grid)" stroke="#34445c" stroke-width="3" vector-effect="non-scaling-stroke"/>`
}
function shapeHandles(v: Point[], action: string) {
  return v
    .map(([x, y], i) => handle(x, y, action, i, action === 'vertex' && i === vertex ? '●' : ''))
    .join('')
}
const pixel = () => {
  const a = plan.getScreenCTM()?.a ?? 0
  return a > 0 ? 1 / a : 0
}
function handle(x: number, y: number, action: string, i: number, label = '') {
  return `<g transform="translate(${x} ${y}) scale(${pixel()})" data-action="${action}" data-index="${i}">
 <circle r="16" fill="transparent"/><circle r="${label ? 12 : 7}" stroke="#5540ce" stroke-width="2" fill="${label ? '#5540ce' : 'white'}"/>
 <text y="5" text-anchor="middle" font-size="16" fill="white">${label}</text></g>`
}
function overlay(p?: Item) {
  const u = pixel(),
    w = room.width,
    h = room.depth
  if (!u) return ''
  if (!p) {
    if (!editing)
      return shapeHandles(
        [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ],
        'room',
      )
    return (
      edges(walls(room))
        .map(([[x, y], [a, b]], i) => handle((x + a) / 2, (y + b) / 2, 'add', i, '+'))
        .join('') + shapeHandles(walls(room), 'vertex')
    )
  }
  // 작은 객석도 손잡이의 터치 영역이 겹치지 않도록 표시만 넓힌다.
  const box = corners(area(p) ? { ...p, w: Math.max(p.w, 32 * u), h: Math.max(p.h, 32 * u) } : p),
    top = Math.min(...box.map((a) => a[1]))
  const name = types[p.type][0]
  const x = clamp(p.x, 0, w)
  const r = p.h / 2 + 30 * u
  const [dx, dy] = rotate(0, r, p.angle)
  const beam =
    !area(p) && p.type !== 'mic'
      ? `<g transform="translate(${p.x} ${p.y}) rotate(${p.angle})" fill="#6650ef">
 <path d="M0 0 L-2.5 4.33 A5 5 0 0 0 2.5 4.33Z" opacity=".19"/>
 <path d="M0 .6V3.6" stroke="#5643cc" stroke-width=".07"/><path d="M-.23 3.4H.23L0 3.86Z"/></g>`
      : ''
  const lines = guide
    ? `<path d="M${w / 2} 0V${h} M${guide.x} ${guide.y}H${p.x}" stroke="#009f89" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>`
    : ''
  const labelY = top - 20 * u
  const labelX =
    Math.abs(p.y + dy - labelY) < 27 * u && Math.abs(p.x + dx - x) < 80 * u
      ? p.x + dx + (p.x < w / 2 ? 1 : -1) * 82 * u
      : x
  return (
    `<g pointer-events="none"><clipPath id="boundary"><polygon points="${walls(room).join(' ')}"/></clipPath>
 <g clip-path="url(#boundary)">${beam}${lines}</g>
 <path d="M${p.x} ${p.y}l${dx} ${dy}" stroke="#5740cc" vector-effect="non-scaling-stroke"/>
 <g transform="translate(${labelX} ${labelY}) scale(${u})"><rect x="-77" y="-12" width="154" height="24" rx="7" fill="#202c40"/>
 <text y="4" text-anchor="middle" font-size="12" fill="white">${name} · ${signedAngle(p.angle)}°</text></g></g>` +
    (area(p) ? shapeHandles(box, 'resize') : '') +
    handle(p.x + dx, p.y + dy, 'turn', 0, '↻')
  )
}
function shape(p: Item) {
  const { type, w, h } = p,
    color = types[type][1]
  if (type === 'seats') {
    // 의자 외곽과 반복 간격은 위 SVG seats 패턴의 치수다.
    const width = seatSpan(w, 0.6, 0.72),
      height = seatSpan(h, 0.61, 0.95)
    if (!width || !height)
      return `<rect width="${w}" height="${h}" fill="#e8edf4" stroke="#8b9cb3" stroke-width=".04" stroke-dasharray=".12 .08"/>`
    return `<rect transform="translate(${(w - width) / 2 - 0.06} ${(h - height) / 2 - 0.13})" x=".06" y=".13" width="${width}" height="${height}" fill="url(#seats)"/>`
  }
  if (type === 'stage')
    return `<rect width="${w}" height="${h}" rx=".12" fill="url(#wood)"/>
 <text x="${w / 2}" y="${h / 2}" font-weight="700" font-size=".52" fill="#71512f" text-anchor="middle">무 대</text>`
  if (type === 'mic')
    return '<circle cx=".4" cy=".4" r=".62" fill="#00856d25"/><circle cx=".4" cy=".4" r=".38" fill="#00856d" stroke="white" stroke-width=".08"/><circle cx=".4" cy=".4" r=".12" fill="white"/>'
  return `<rect width="${w}" height="${h}" rx=".14" fill="${color}"/>
 <g transform="translate(${w / 2} ${h / 2})">${type === 'sub' ? '<circle r=".35" stroke="#94a5bb" stroke-width=".08"/><circle r=".16" fill="#485870"/>' : '<path d="M-.24 -.14H.24L0 .19Z" fill="white"/>'}</g>`
}
function render() {
  floor()
  const all = room.items,
    p = all[selected],
    counts: Record<string, number> = {}
  if (p || !editing) vertex = -1
  $('removeVertex').hidden = vertex < 0
  list.replaceChildren(new Option('공간 외곽', '-1'))
  const nodes = all.map((a, i) => {
    const name = types[a.type][0] + ' ' + (counts[a.type] = (counts[a.type] || 0) + 1)
    list.add(new Option(name, String(i)))
    return `<g class="item ${i === selected ? 'active' : ''}" data-i="${i}" tabindex="0" role="button" aria-label="${name}"
   transform="translate(${a.x} ${a.y}) rotate(${a.angle}) translate(${-a.w / 2} ${-a.h / 2})">
   <title>${name}</title>${shape(a)}<rect class="ring" x="-.09" y="-.09" width="${a.w + 0.18}" height="${a.h + 0.18}" rx=".17" fill="transparent"/></g>`
  })
  $('items').innerHTML =
    nodes.filter((_, i) => area(all[i])).join('') + nodes.filter((_, i) => !area(all[i])).join('')
  list.value = String(selected)
  $('space').hidden = !!p
  $('overlay').innerHTML = overlay(p)
  input('width').value = String(room.width)
  input('depth').value = String(room.depth)
  $('outline').textContent = editing ? '크기 조절' : '벽 모양 편집'
  $('hint').textContent = editing
    ? '＋로 점을 추가하고 끌어서 이동하세요. 점을 선택한 뒤 삭제 버튼이나 Delete 키로 지울 수 있습니다.'
    : '모서리를 끌어 크기를 바꾸세요.'
  $('props').hidden = !p
  $('dimensions').style.display = p && area(p) ? 'flex' : 'none'
  if (p)
    for (const k of ['x', 'y', 'w', 'h', 'angle'] as const)
      input(k).value = String(k === 'angle' ? signedAngle(p.angle) : p[k])
}
function change(next: Room) {
  const error = problem(next)
  if (error) {
    $('message').textContent = error
    render()
    return
  }
  room = next
  $('message').textContent = guide ? '좌우 대칭에 맞췄습니다.' : '변경됨 · 배치를 파일로 저장하세요.'
  render()
}
function update(p: Item) {
  const items = room.items.slice()
  items[selected] = p
  change({ ...room, items })
}
$('editRoom').onclick = () => {
  selected = -1
  editing = false
  render()
}
$('outline').onclick = () => {
  editing = !editing
  render()
}
$('reset').onclick = () => {
  vertex = -1
  const { points, ...rectangle } = room
  change(rectangle)
}
$('removeVertex').onclick = () => {
  const v = walls(room).slice()
  if (vertex < 0) return
  if (v.length === 3) return ($('message').textContent = '공간에는 꼭짓점이 최소 3개 필요합니다.')
  v.splice(vertex, 1)
  const { next } = fitWalls(room, v)
  if (valid(next)) vertex = -1
  change(next)
}
for (const k of ['width', 'depth'])
  input(k).onchange = () => change(resizeRoom(room, +input('width').value, +input('depth').value))
for (const [type, [name, color]] of Object.entries(types)) {
  const b = document.createElement('button')
  b.innerHTML = `<i style="--color:${color}"></i>${name}`
  b.onclick = () => {
    if (room.items.length >= 300) return alert('최대 300개까지 배치할 수 있습니다.')
    const p = place(room, type as Kind)
    if (!p) return alert('배치할 공간이 부족합니다. 벽 모양이나 공간 크기를 조정하세요.')
    selected = room.items.length
    update(p)
  }
  document.querySelector('nav')!.append(b)
}
list.onchange = () => {
  selected = +list.value
  render()
}
for (const k of ['x', 'y', 'w', 'h', 'angle'] as const)
  input(k).onchange = () => {
    const v = input(k).valueAsNumber
    if (!Number.isFinite(v)) {
      $('message').textContent = '숫자를 입력하세요.'
      return render()
    }
    update({ ...room.items[selected], [k]: k === 'angle' ? degrees(v) : v })
  }
$('rotate').onclick = () => {
  const p = room.items[selected]
  update({ ...p, angle: degrees(p.angle + 90) })
}
$('remove').onclick = () => {
  const items = room.items.filter((_, i) => i !== selected)
  selected = -1
  change({ ...room, items })
}
document.addEventListener('keydown', (e) => {
  if (!['Delete', 'Backspace'].includes(e.key) || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
  if (
    (selected < 0 && vertex < 0) ||
    drag ||
    dialog.open ||
    (e.target as Element).closest('input,textarea,[contenteditable]')
  )
    return
  e.preventDefault()
  $(vertex < 0 ? 'remove' : 'removeVertex').click()
})
const point = (e: PointerEvent) =>
  new DOMPoint(e.clientX, e.clientY).matrixTransform(plan.getScreenCTM()!.inverse())
const direction = (pos: DOMPoint, p: Item) => (Math.atan2(pos.y - p.y, pos.x - p.x) * 180) / Math.PI
plan.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return
  const item = (e.target as Element).closest<SVGElement>('.item'),
    handle = (e.target as Element).closest<SVGElement>('[data-action]')
  if (!handle) selected = item ? Number(item.dataset.i) : -1
  const action = handle?.dataset.action || 'move',
    i = Number(handle?.dataset.index)
  vertex = action === 'vertex' ? i : -1
  if (action === 'add') {
    const v = walls(room).slice(),
      [a, b] = edges(v)[i]
    v.splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
    if (validWalls({ ...room, points: v })) vertex = i + 1
    return change({ ...room, points: v })
  }
  if (handle || item) {
    plan.setPointerCapture(e.pointerId)
    drag = {
      id: e.pointerId,
      start: point(e),
      action,
      i,
      p: room.items[selected],
      r: room,
      space: selected < 0,
    }
  }
  render()
}
const tenth = (n: number) => +n.toFixed(1)
plan.onpointermove = (e) => {
  if (drag?.id !== e.pointerId) return
  const { start, action, i, p, r } = drag,
    pos = point(e)
  const dx = pos.x - start.x,
    dy = pos.y - start.y
  if (action === 'vertex') {
    const [x, y] = walls(r)[i]
    const { next, left, top } = moveVertex(r, i, tenth(x + dx), tenth(y + dy))
    change(next)
    // 드래그 중에는 좌표 원점이 바뀌어도 나머지 벽과 장비를 화면에 고정한다.
    if (room === next) $('drawing').setAttribute('transform', `translate(${left} ${top})`)
    return
  }
  if (action === 'room') {
    const [a, b] = signs[i]
    const next = resizeRoom(r, tenth(r.width + a * dx), tenth(r.depth + b * dy), a < 0, b < 0)
    change(next)
    if (room === next)
      $('drawing').setAttribute(
        'transform',
        `translate(${a < 0 ? r.width - next.width : 0} ${b < 0 ? r.depth - next.depth : 0})`,
      )
    return
  }
  if (action === 'turn')
    return update({ ...p, angle: snapAngle(p.angle + direction(pos, p) - direction(start, p)) })
  if (action === 'resize') {
    const [a, b] = signs[i],
      [u, v] = rotate(dx, dy, -p.angle)
    const w = Math.max(0.5, tenth(p.w + a * u)),
      h = Math.max(0.5, tenth(p.h + b * v))
    const [x, y] = rotate((a * (w - p.w)) / 2, (b * (h - p.h)) / 2, p.angle)
    return update({ ...p, w, h, x: p.x + x, y: p.y + y })
  }
  const next = { ...p, x: p.x + dx, y: p.y + dy }
  guide = mirrorSnap(r, p, next, pixel(), input('snap').checked)
  if (guide) {
    next.x = r.width - guide.x
    next.y = guide.y
  }

  update(next)
}
plan.onlostpointercapture = () => {
  drag = guide = null
  render()
}
new ResizeObserver(() => render()).observe(plan)
plan.onkeydown = (e) => {
  const item = (e.target as Element).closest<SVGElement>('.item')
  if (!item || !['Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  selected = Number(item.dataset.i)
  const p = { ...room.items[selected] }
  if (e.key.startsWith('Arrow')) {
    p.x += { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key] || 0
    p.y += { ArrowUp: -0.1, ArrowDown: 0.1 }[e.key] || 0
    update(p)
  } else render()
  plan.querySelector<SVGElement>('.active')?.focus()
}
$('create').onclick = () => dialog.showModal()
$('cancel').onclick = () => dialog.close()
form.onsubmit = (e) => {
  e.preventDefault()
  const data = new FormData(form)
  const next = {
    name: String(data.get('name')),
    width: Number(data.get('width')),
    depth: Number(data.get('depth')),
    items: [],
  }
  const error = problem(next)
  if (error) return alert(error)
  if (dirty() && !confirm('저장하지 않은 변경을 버리고 새 공간을 만들까요?')) return dialog.close()
  openRoom(next, true)
  dialog.close()
}
$('save').onclick = () => {
  if (!valid(room)) return alert('배치의 크기와 위치를 확인하세요.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(room, null, 2)], { type: 'application/json' }))
  a.download = room.name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  baseline = snapshot()
  $('message').textContent = '다운로드한 JSON 파일로 다시 불러올 수 있습니다.'
}
$('load').onclick = () => input('file').click()
input('file').onchange = async () => {
  const f = input('file').files?.[0]
  if (!f) return
  input('file').value = ''
  try {
    const r = parseRoom(await f.text())
    if (!dirty() || confirm('저장하지 않은 변경을 버리고 불러올까요?')) openRoom(r)
  } catch (error) {
    $('message').textContent =
      error instanceof SyntaxError
        ? 'JSON 문법이 올바르지 않습니다.'
        : error instanceof Error
          ? error.message
          : '파일을 읽을 수 없습니다.'
  }
}
window.onbeforeunload = (e) => {
  if (dirty()) {
    e.preventDefault()
    e.returnValue = true
  }
}
openRoom(example)
