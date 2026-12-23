import {
  type Room,
  type Point,
  type Item,
  type Kind,
  example,
  types,
  area,
  rotate,
  resizeDirs,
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
import { type RoomEntry, type StoreData, StoreError, deleteRoom, newId, putRoom, putState, renameEntry } from './store.js'

export type EditorContext = {
  notify: (text: string) => void
  onStoreError: (text: string) => void
  onStoreUpdated: (store: StoreData) => void
  onAuthExpired: () => void
  onStateChange: () => void
}

export type EditorApi = {
  micPositions: () => { x: number; y: number }[]
  applyStore: (store: StoreData, autoRestore: boolean) => void
  isDirty: () => boolean
  getCurrentRoomId: () => string | null
  getRoomName: () => string
  rename: (name: string) => Promise<void>
  render: () => void
}

const cloneRoom = (r: Room): Room => ({
  name: r.name,
  width: r.width,
  depth: r.depth,
  ...(r.points ? { points: r.points.map(([x, y]) => [x, y] as Point) } : {}),
  items: r.items.map((p) => ({ ...p })),
})

export function initEditor(ctx: EditorContext): EditorApi {
  const $ = (id: string) => document.getElementById(id)!
  const input = (id: string) => $(id) as HTMLInputElement
  const selectEl = (id: string) => $(id) as HTMLSelectElement
  const list = selectEl('list')
  const roomSelect = selectEl('room-select')
  const dialog = $('dialog') as HTMLDialogElement
  const form = $('form') as HTMLFormElement
  const saveAsDialog = $('save-as-dialog') as HTMLDialogElement
  const saveAsForm = $('save-as-form') as HTMLFormElement
  const plan = document.querySelector<SVGSVGElement>('#plan')!
  const stepRoom = $('step-room')

  let room: Room = cloneRoom(example)
  let currentRoomId: string | null = null
  let roomsMap: Record<string, RoomEntry> = {}
  let selected = -1
  let editing = false
  let guide: Item | null = null
  let vertex = -1
  let drag: {
    id: number
    start: DOMPoint
    action: string
    i: number
    p: Item
    r: Room
    space: boolean
  } | null = null
  let baseline: string | null = null

  const snapshot = () => JSON.stringify({ name: room.name, width: room.width, depth: room.depth, points: walls(room), items: room.items })
  const dirty = () => baseline !== snapshot()

  function syncRoomSelect() {
    const ids = Object.keys(roomsMap).sort()
    roomSelect.replaceChildren()
    if (!currentRoomId || !roomsMap[currentRoomId]) {
      roomSelect.add(new Option(`(미저장) ${room.name}`, ''))
    }
    for (const id of ids) {
      roomSelect.add(new Option(roomsMap[id].room.name, id))
    }
    roomSelect.value = currentRoomId && roomsMap[currentRoomId] ? currentRoomId : ''
    ;($('room-delete') as HTMLButtonElement).disabled = !(currentRoomId && roomsMap[currentRoomId])
  }

  function openRoom(r: Room, fresh = false, roomId: string | null = null) {
    room = cloneRoom(r)
    currentRoomId = roomId
    selected = vertex = -1
    editing = false
    baseline = fresh ? null : snapshot()
    $('message').textContent = ''
    $('title').textContent = room.name
    syncRoomSelect()
    render()
    ctx.onStateChange()
  }

  let planWidth = 0,
    planHeight = 0
  function floor() {
    const { width: w, depth: h } = room
    $('size').textContent = w + ' m × ' + h + ' m · ' + round(Math.abs(sizeOf(walls(room)))) + ' m²'
    if (!drag?.space && plan.clientWidth > 0 && plan.clientHeight > 0) {
      $('drawing').removeAttribute('transform')
      planWidth = plan.clientWidth
      planHeight = plan.clientHeight
      const pad = Math.max(w / planWidth, h / planHeight) * 58
      plan.setAttribute('viewBox', [-pad, -pad, w + 2 * pad, h + 2 * pad].join(' '))
    }
    $('boundary').firstElementChild!.setAttribute('points', walls(room).join(' '))
    $('crosshair').innerHTML =
      `<path d="M${w / 2} 0V${h} M0 ${h / 2}H${w}" stroke-width="2" vector-effect="non-scaling-stroke"/>`
    $('floor').innerHTML = `<polygon points="${walls(room).join(' ')}" fill="var(--card)"/>
 <polygon points="${walls(room).join(' ')}" fill="url(#grid)" stroke="var(--muted)" stroke-width="3" vector-effect="non-scaling-stroke"/>`
  }

  const pixel = () => {
    const a = plan.getScreenCTM()?.a ?? 0
    return a > 0 ? 1 / a : 0
  }

  function handle(x: number, y: number, action: string, i: number, label = '') {
    return `<g transform="translate(${x} ${y}) scale(${pixel()})" data-action="${action}" data-index="${i}">
 <circle r="16" fill="transparent"/><circle r="${label ? 12 : 7}" stroke="#0071e3" stroke-width="2" fill="${label ? '#0071e3' : 'white'}"/>
 <text y="5" text-anchor="middle" font-size="16" fill="white">${label}</text></g>`
  }

  function resizeHandles(
    x: number,
    y: number,
    w: number,
    h: number,
    angle: number,
    action: string,
    u: number,
  ) {
    return resizeDirs
      .map(([a, b], i) => {
        if ((!a && w < 88 * u) || (!b && h < 88 * u)) return ''
        const [dx, dy] = rotate((a * w) / 2, (b * h) / 2, angle)
        return `<g class="sel-handle-sq" data-action="${action}" data-index="${i}" transform="translate(${x + dx} ${y + dy}) scale(${u})">
      <rect x="-14" y="-14" width="28" height="28" fill="transparent"/>
      <rect x="-4" y="-4" width="8" height="8" fill="white" stroke="#0071e3" stroke-width="2"/></g>`
      })
      .join('')
  }

  function overlay(p?: Item) {
    const u = pixel(),
      w = room.width,
      h = room.depth
    if (!u) return ''
    if (!p) {
      const outline = `<polygon class="sel-outline" points="${walls(room).join(' ')}"/>`
      if (!editing) return outline + resizeHandles(w / 2, h / 2, w, h, 0, 'room', u)
      return (
        outline +
        edges(walls(room))
          .map(([[x, y], [a, b]], i) => handle((x + a) / 2, (y + b) / 2, 'add', i, '+'))
          .join('') +
        walls(room)
          .map(([x, y], i) => handle(x, y, 'vertex', i, i === vertex ? '●' : ''))
          .join('')
      )
    }
    const box = corners(area(p) ? { ...p, w: Math.max(p.w, 32 * u), h: Math.max(p.h, 32 * u) } : p),
      top = Math.min(...box.map((a) => a[1]))
    const name = types[p.type][0]
    const x = clamp(p.x, 0, w)
    const inside = area(p) && p.h >= 72 * u
    const r = inside ? p.h / 2 - 24 * u : Math.max(p.h, 32 * u) / 2 + 34 * u
    const radius = p.type === 'stage' ? 0.12 : area(p) ? 0 : 0.14
    const outline =
      p.type === 'mic'
        ? `<circle class="sel-outline" r="${p.w / 2}"/>`
        : `<rect class="sel-outline" x="${-p.w / 2}" y="${-p.h / 2}" width="${p.w}" height="${p.h}" rx="${radius}"/>`
    const [dx, dy] = rotate(0, r, p.angle)
    const beam =
      !area(p) && p.type !== 'mic'
        ? `<g transform="translate(${p.x} ${p.y}) rotate(${p.angle})" fill="#0071e3">
 <path d="M0 0 L-2.5 4.33 A5 5 0 0 0 2.5 4.33Z" opacity=".19"/>
 <path d="M0 .6V3.6" stroke="#0071e3" stroke-width=".07"/><path d="M-.23 3.4H.23L0 3.86Z"/></g>`
        : ''
    const lines = guide
      ? `<path d="M${w / 2} 0V${h} M${guide.x} ${guide.y}H${p.x}" stroke="#0f9d73" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>`
      : ''
    const labelY = top - 20 * u
    const labelX =
      Math.abs(p.y + dy - labelY) < 27 * u && Math.abs(p.x + dx - x) < 80 * u
        ? p.x + dx + (p.x < w / 2 ? 1 : -1) * 82 * u
        : x
    return (
      `<g pointer-events="none">
 <g clip-path="url(#boundary)">${beam}${lines}</g>
 <g transform="translate(${p.x} ${p.y}) rotate(${p.angle})">${outline}</g>
 <g transform="translate(${labelX} ${labelY}) scale(${u})"><rect x="-77" y="-12" width="154" height="24" rx="7" fill="#142033"/>
 <text y="4" text-anchor="middle" font-size="12" fill="white">${name} · ${signedAngle(p.angle)}°</text></g></g>` +
      `<g transform="translate(${p.x + dx} ${p.y + dy}) rotate(${p.angle}) scale(${u})" data-action="turn" data-index="0">
      <rect x="-28" y="${inside ? -34 : -18}" width="56" height="44" fill="transparent"/>
      <path d="M-18 -6 Q0 9 18 -6 M-10 -7 L-18 -6 L-16 2 M10 -7 L18 -6 L16 2" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>` +
      (area(p) ? resizeHandles(p.x, p.y, p.w, p.h, p.angle, 'resize', u) : '')
    )
  }

  function shape(p: Item) {
    const { type, w, h } = p,
      color = types[type][1]
    if (type === 'seats') {
      const width = seatSpan(w, 0.6, 0.72),
        height = seatSpan(h, 0.61, 0.95)
      if (!width || !height) return `<rect width="${w}" height="${h}" fill="var(--seats)"/>`
      return `<rect transform="translate(${(w - width) / 2 - 0.06} ${(h - height) / 2 - 0.13})" x=".06" y=".13" width="${width}" height="${height}" fill="url(#seats)"/>`
    }
    if (type === 'stage')
      return `<rect width="${w}" height="${h}" rx=".12" fill="url(#wood)"/>
 <text x="${w / 2}" y="${h / 2}" font-weight="700" font-size=".52" fill="black" text-anchor="middle">무 대</text>`
    if (type === 'mic')
      return '<circle cx=".4" cy=".4" r=".4" fill="var(--mic)"/><circle cx=".4" cy=".4" r=".12" fill="white"/>'
    return `<rect width="${w}" height="${h}" rx=".14" fill="${color}" stroke="${type === 'sub' ? '#c7c7cc' : 'none'}" stroke-width=".04"/>
 <g transform="translate(${w / 2} ${h / 2})">${type === 'sub' ? '<circle r=".35" stroke="#94a5bb" stroke-width=".08"/><circle r=".16" fill="#485870"/>' : '<path d="M-.24 -.14H.24L0 .19Z" fill="white"/>'}</g>`
  }

  function render() {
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
    // 문맥형 속성 패널: 미선택이면 공간 정보·편집 도구만, 선택이면 항목 속성만 표시한다.
    $('space').hidden = !!p
    $('props').hidden = !p
    $('dimensions').hidden = !(p && area(p))
    input('width').value = String(room.width)
    input('depth').value = String(room.depth)
    $('outline').textContent = editing ? '크기 조절' : '벽 모양 편집'
    $('hint').textContent = editing
      ? '＋로 점을 추가하고 끌어서 이동하세요. 점을 선택한 뒤 삭제 버튼이나 Delete 키로 지울 수 있습니다.'
      : '사각 핸들을 끌어 크기를 바꾸세요.'
    // 속성 패널의 높이가 바뀐 뒤 평면도 축척과 조작 영역을 함께 계산한다.
    floor()
    $('overlay').innerHTML = overlay(p)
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
    $('message').textContent = guide ? '좌우 대칭에 맞췄습니다.' : '변경됨 · 저장 버튼으로 반영하세요.'
    render()
    ctx.onStateChange()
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
    if (valid(rectangle)) editing = false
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
    b.type = 'button'
    b.innerHTML = `<i style="--color:${color}"></i>${name}`
    document.querySelector('.legend')!.insertAdjacentHTML('beforeend', `<span>${b.innerHTML}</span>`)
    b.onclick = () => {
      if (room.items.length >= 300) return alert('최대 300개까지 배치할 수 있습니다.')
      const p = place(room, type as Kind)
      if (!p) return alert('배치할 공간이 부족합니다. 벽 모양이나 공간 크기를 조정하세요.')
      selected = room.items.length
      update(p)
    }
    document.querySelector('nav[aria-label="배치 추가"]')!.append(b)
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
    if (stepRoom.hidden) return
    if (!['Delete', 'Backspace'].includes(e.key) || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
    if (
      (selected < 0 && vertex < 0) ||
      drag ||
      dialog.open ||
      saveAsDialog.open ||
      (e.target as Element).closest('input,textarea,[contenteditable],dialog,[popover]')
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
      handleEl = (e.target as Element).closest<SVGElement>('[data-action]')
    if (!handleEl) selected = item ? Number(item.dataset.i) : -1
    const action = handleEl?.dataset.action || 'move',
      i = Number(handleEl?.dataset.index)
    vertex = action === 'vertex' ? i : -1
    if (action === 'add') {
      const v = walls(room).slice(),
        [a, b] = edges(v)[i]
      v.splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
      if (validWalls({ ...room, points: v })) vertex = i + 1
      return change({ ...room, points: v })
    }
    if (handleEl || item) {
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
      if (room === next) $('drawing').setAttribute('transform', `translate(${left} ${top})`)
      return
    }
    if (action === 'room') {
      const [a, b] = resizeDirs[i]
      const next = resizeRoom(
        r,
        a ? tenth(r.width + a * dx) : r.width,
        b ? tenth(r.depth + b * dy) : r.depth,
        a < 0,
        b < 0,
      )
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
      const [a, b] = resizeDirs[i],
        [u, v] = rotate(dx, dy, -p.angle)
      const w = a ? Math.max(0.5, tenth(p.w + a * u)) : p.w,
        h = b ? Math.max(0.5, tenth(p.h + b * v)) : p.h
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
  new ResizeObserver(() => {
    if (!stepRoom.hidden && (planWidth !== plan.clientWidth || planHeight !== plan.clientHeight)) render()
  }).observe(plan)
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

  function reportRoom(text: string) {
    $('message').textContent = text
    ctx.notify(text)
  }

  function handleStoreError(prefix: string, err: unknown) {
    if (err instanceof StoreError && err.status === 401) {
      ctx.onAuthExpired()
      reportRoom(`${prefix} · 인증 필요`)
      return
    }
    if (err instanceof StoreError && err.status >= 500) ctx.onStoreError(err.message)
    reportRoom(`${prefix} · ${err instanceof Error ? err.message : '요청을 처리할 수 없습니다.'}`)
  }

  async function saveToStore(targetId: string, nextRoom: Room) {
    const err = problem(nextRoom)
    if (err) {
      reportRoom('저장 실패 · ' + err)
      return false
    }
    reportRoom('저장 중...')
    try {
      const store = await putRoom(targetId, cloneRoom(nextRoom), true)
      roomsMap = store.rooms
      room = cloneRoom(store.rooms[targetId].room)
      currentRoomId = targetId
      baseline = snapshot()
      $('title').textContent = room.name
      syncRoomSelect()
      render()
      reportRoom('저장 완료')
      ctx.onStoreUpdated(store)
      ctx.onStateChange()
      return true
    } catch (error) {
      handleStoreError('저장 실패', error)
      return false
    }
  }

  $('create').onclick = () => dialog.showModal()
  $('cancel').onclick = () => dialog.close()
  form.onsubmit = (e) => {
    e.preventDefault()
    const data = new FormData(form)
    const next: Room = {
      name: String(data.get('name')),
      width: Number(data.get('width')),
      depth: Number(data.get('depth')),
      items: [],
    }
    const error = problem(next)
    if (error) return alert(error)
    if (dirty() && !confirm('저장하지 않은 변경을 버리고 새 공간을 만들까요?')) return dialog.close()
    openRoom(next, true, null)
    reportRoom('새 공간을 만들었습니다.')
    dialog.close()
  }

  $('ctx-room-save').onclick = $('room-save').onclick = () => {
    const targetId = currentRoomId && roomsMap[currentRoomId] ? currentRoomId : newId('room')
    void saveToStore(targetId, room)
  }

  $('room-save-as').onclick = () => {
    const base = [...room.name].slice(0, 56).join('').trimEnd()
    input('save-as-name').value = `${base} 복사본`.trim()
    $('save-as-error').textContent = ''
    saveAsDialog.showModal()
  }
  $('save-as-cancel').onclick = () => {
    $('save-as-error').textContent = ''
    saveAsDialog.close()
  }
  saveAsForm.onsubmit = async (e) => {
    e.preventDefault()
    $('save-as-error').textContent = ''
    const nextName = input('save-as-name').value
    const nextRoom: Room = { ...cloneRoom(room), name: nextName }
    const err = problem(nextRoom)
    if (err) {
      $('save-as-error').textContent = '저장 실패 · ' + err
      reportRoom('저장 실패 · ' + err)
      return
    }
    const ok = await saveToStore(newId('room'), nextRoom)
    if (ok) saveAsDialog.close()
    else $('save-as-error').textContent = $('message').textContent ?? '저장 실패'
  }

  $('room-delete').onclick = async () => {
    if (!currentRoomId || !roomsMap[currentRoomId]) return
    const msg = dirty()
      ? '저장하지 않은 변경을 버리고 선택한 공간을 삭제할까요?'
      : '선택한 공간을 삭제할까요?'
    if (!confirm(msg)) return
    try {
      const store = await deleteRoom(currentRoomId)
      roomsMap = store.rooms
      const ids = Object.keys(roomsMap).sort()
      if (ids.length > 0) {
        const nextId =
          store.state.lastRoomId && roomsMap[store.state.lastRoomId] ? store.state.lastRoomId : ids[0]
        openRoom(roomsMap[nextId].room, false, nextId)
      } else {
        openRoom(example, false, null)
      }
      reportRoom('공간을 삭제했습니다.')
      ctx.onStoreUpdated(store)
    } catch (error) {
      handleStoreError('삭제 실패', error)
    }
  }

  roomSelect.onchange = async () => {
    const targetId = roomSelect.value
    if (!targetId || targetId === currentRoomId) {
      syncRoomSelect()
      return
    }
    const entry = roomsMap[targetId]
    if (!entry) {
      reportRoom('불러오기 실패 · 저장된 공간을 찾을 수 없습니다.')
      syncRoomSelect()
      return
    }
    const err = problem(entry.room)
    if (err) {
      reportRoom('불러오기 실패 · ' + err)
      syncRoomSelect()
      return
    }
    if (dirty() && !confirm('저장하지 않은 변경을 버리고 선택한 공간을 불러올까요?')) {
      syncRoomSelect()
      return
    }
    openRoom(entry.room, false, targetId)
    reportRoom('공간을 불러왔습니다.')
    try {
      const store = await putState({ lastRoomId: targetId })
      roomsMap = store.rooms
      syncRoomSelect()
      ctx.onStoreUpdated(store)
    } catch (error) {
      handleStoreError('선택 기록 저장 실패', error)
    }
  }

  // 보조 JSON 파일 내보내기·가져오기 (SPEC-001 호환)
  $('room-export').onclick = () => {
    if (!valid(room)) return alert('배치의 크기와 위치를 확인하세요.')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(room, null, 2)], { type: 'application/json' }))
    a.download = room.name + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    reportRoom('다운로드한 JSON 파일로 다시 불러올 수 있습니다.')
    ctx.onStateChange()
  }
  $('room-import').onclick = () => {
    input('file').click()
  }
  input('file').onchange = async () => {
    const f = input('file').files?.[0]
    if (!f) return
    input('file').value = ''
    try {
      const r = parseRoom(await f.text())
      if (!dirty() || confirm('저장하지 않은 변경을 버리고 불러올까요?')) {
        openRoom(r, false, null)
        reportRoom('JSON 배치를 가져왔습니다.')
      }
    } catch (error) {
      reportRoom(
        error instanceof SyntaxError
          ? 'JSON 문법이 올바르지 않습니다.'
          : error instanceof Error
            ? error.message
            : '파일을 읽을 수 없습니다.',
      )
    }
  }

  openRoom(example, false, null)

  return {
    applyStore(store: StoreData, autoRestore: boolean) {
      roomsMap = store.rooms
      if (!autoRestore) {
        syncRoomSelect()
        return
      }
      const ids = Object.keys(roomsMap).sort()
      const lastId = store.state.lastRoomId
      const targetId = lastId && roomsMap[lastId] ? lastId : (ids[0] ?? null)
      if (!targetId) {
        if (!dirty()) openRoom(example, false, null)
        else syncRoomSelect()
        return
      }
      const err = problem(roomsMap[targetId].room)
      if (err) {
        reportRoom('불러오기 실패 · ' + err)
        syncRoomSelect()
        return
      }
      if (dirty() && !confirm('저장하지 않은 배치 변경을 버리고 저장된 공간을 불러올까요?')) {
        syncRoomSelect()
        return
      }
      openRoom(roomsMap[targetId].room, false, targetId)
    },
    isDirty: dirty,
    getCurrentRoomId: () => (currentRoomId && roomsMap[currentRoomId] ? currentRoomId : null),
    micPositions: () => room.items.filter(i => i.type === 'mic').map(({x, y}) => ({x, y})),
    getRoomName: () => room.name,
    async rename(name) {
      const id = currentRoomId
      if (id) {
        const store = await renameEntry('rooms', id, name)
        roomsMap = store.rooms
        if (baseline) baseline = JSON.stringify({ ...JSON.parse(baseline), name })
        ctx.onStoreUpdated(store)
      }
      room.name = name
      $('title').textContent = name
      syncRoomSelect()
      ctx.onStateChange()
      reportRoom(id ? '공간 이름을 변경했습니다.' : '공간 이름을 변경했습니다. 공간을 저장하세요.')
    },
    render,
  }
}
