const el = (id: string) => document.getElementById(id) as HTMLInputElement
const roles = [
  '미할당',
  '리드 보컬',
  '서브 보컬',
  '어쿠스틱 기타',
  '일렉 기타',
  '베이스',
  '피아노',
  '세컨 피아노',
  '드럼',
  '기타 입력',
]
const kinds = ['x32', 'usb', 'mic'] as const
type Kind = (typeof kinds)[number]
type Channel = { name: string; role: string; custom: string }
const key = 'device-inputs-v1'
const note = el('note')
const rows = Array.from({ length: 32 }, (_, i) => {
  const ch = 'CH ' + String(i + 1).padStart(2, '0')
  const row = document.createElement('div')
  row.className = 'row'
  row.innerHTML = `<strong>${ch}</strong><input aria-label="${ch} 입력 이름" maxlength="40">
    <span class="level">확인 불가</span><select aria-label="${ch} 역할"></select>
    <input hidden class="custom" aria-label="${ch} 직접 입력 역할명" placeholder="직접 입력 역할명">`
  el('rows').append(row)
  const [name, custom] = row.querySelectorAll('input')
  const role = row.querySelector('select')!
  roles.forEach((r) => role.add(new Option(r, r)))
  role.onchange = () => {
    custom.hidden = role.value !== '기타 입력'
    if (custom.hidden) custom.value = ''
    filter()
  }
  custom.oninput = filter
  return { row, name, custom, role, level: row.querySelector('span')!, last: 0 }
})

function filter() {
  let count = 0
  for (const { row, role, custom } of rows) {
    const assigned = role.value !== '미할당' && (custom.hidden || !!custom.value.trim())
    if (assigned) count++
    row.hidden = el('filter').value === (assigned ? '미할당' : '할당됨')
  }
  el('count').textContent = `할당됨 ${count} · 미할당 ${32 - count}`
  el('empty').hidden = rows.some((r) => !r.row.hidden)
}
el('filter').onchange = filter
filter()

const requests = new Map<string, AbortController>()
const devices = new Map<string, number>()
let listed = false
const validIP = (ip: string) =>
  typeof ip === 'string' &&
  ip.split('.').length === 4 &&
  ip.split('.').every((s) => /^(0|[1-9]\d{0,2})$/.test(s) && Number(s) <= 255)
function settings() {
  return {
    x32: { ip: el('x32').value },
    usb: { device: el('usb').value, left: el('left').valueAsNumber, right: el('right').valueAsNumber },
    mic: { device: el('mic').value },
    channels: rows.map((r) => ({ name: r.name.value, role: r.role.value, custom: r.custom.value.trim() })),
  }
}
type Settings = ReturnType<typeof settings>
function validUSB({ left, right }: Settings['usb'], max: number) {
  return left !== right && [left, right].every((i) => Number.isInteger(i) && i >= 1 && i <= max)
}
function options(kind: 'usb' | 'mic', selected: string) {
  const select = document.querySelector<HTMLSelectElement>('#' + kind)!
  select.replaceChildren(new Option('장치 선택', ''))
  for (const [device, count] of devices) select.add(new Option(device + ' (' + count + ')', device))
  if (selected && !devices.has(selected)) select.add(new Option(selected, selected))
  select.value = selected
}

function state(kind: Kind, status: string) {
  const label = el('status-' + kind)
  const button = document.querySelector<HTMLButtonElement>('#check-' + kind)!
  const good = ['연결됨', '수신 중'].includes(status)
  const done = !['미확인', '확인 중'].includes(status)
  label.textContent = status + (done ? ' · ' + new Date().toTimeString().slice(0, 8) : '')
  label.className = good ? 'good' : done ? 'bad' : ''
  button.textContent = done && !good ? '재시도' : '연결 확인'
  button.disabled = kind === 'x32' && !validIP(el(kind).value)
  if (kind === 'x32' && !good)
    for (const r of rows) {
      r.level.textContent = '확인 불가'
      r.last = 0
    }
}

function reset(kind: Kind) {
  requests.get(kind)?.abort()
  state(kind, '미확인')
}
for (const kind of kinds) {
  const card = el(kind).closest('article')!
  card.insertAdjacentHTML(
    'beforeend',
    `<b role="status" id="status-${kind}"></b><button id="check-${kind}"></button>`,
  )
  if (kind !== 'x32') options(kind, '')
  card.oninput = () => reset(kind)
  el('check-' + kind).onclick = () => check(kind)
  reset(kind)
}
setInterval(() => {
  for (const r of rows)
    if (r.last && performance.now() - r.last >= 3000) {
      r.level.textContent = '확인 불가'
      r.last = 0
    }
}, 100)

const auth = el('auth')
el('token').oninput = () => {
  requests.get('devices')?.abort()
  kinds.forEach(reset)
  listed = false
  devices.clear()
  for (const k of ['usb', 'mic'] as const) options(k, el(k).value)
  auth.textContent = '인증 필요 · 장치 조회를 누르세요.'
}
const failure = '연동 프로그램 연결 실패'
async function request(kind: Kind | 'devices', target: object) {
  requests.get(kind)?.abort()
  const controller = new AbortController()
  requests.set(kind, controller)
  const { signal } = controller
  const report = (status: string) => {
    if (kind === 'devices' || status === '인증 필요') auth.textContent = status
    if (kind !== 'devices') state(kind, status)
  }
  const token = el('token').value
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return report('인증 필요')
  const timeout = () => {
    report(failure)
    controller.abort()
  }
  let timer = setTimeout(timeout, 3000)
  let connected = false
  try {
    const response = await fetch('/api/' + kind, {
      method: 'POST',
      signal,
      body: JSON.stringify(target),
      headers: { Authorization: 'Bearer ' + token },
    })
    if (signal.aborted) return
    if (response.status === 401) return report('인증 필요')
    if (!response.ok || !response.body) return report(failure)
    clearTimeout(timer)
    timer = setTimeout(timeout, 4000)
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (signal.aborted) return
      if (done) break
      const lines = (buffer + value).split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        const result = JSON.parse(line)
        clearTimeout(timer)
        if (typeof result === 'string') {
          report(result)
          if (result !== '연결됨') return
          connected = true
        } else if (kind === 'devices') {
          devices.clear()
          for (const [name, count] of Object.entries<number>(result)) devices.set(name, count)
          listed = true
          for (const k of ['usb', 'mic'] as const) options(k, el(k).value)
          return report('인증 완료 · 입력 장치 ' + devices.size + '개')
        } else if (connected && Array.isArray(result)) {
          rows.forEach((r, i) => {
            if (Number.isFinite(result[i]) || result[i] === '−∞') {
              r.level.textContent = result[i] + ' dBFS'
              r.last = performance.now()
            }
          })
        }
      }
    }
    if (!connected) report(failure)
  } catch {
    if (!signal.aborted && !connected) report(failure)
  } finally {
    clearTimeout(timer)
  }
}

function check(kind: Kind) {
  reset(kind)
  const data = settings()
  if (kind === 'x32') {
    if (!validIP(data.x32.ip)) return state(kind, '입력 오류')
  } else {
    const device = data[kind].device
    if (!device) return state(kind, '입력 오류')
    if (listed && !devices.has(device)) return state(kind, '장치 없음')
    if (kind === 'usb' && !validUSB(data.usb, devices.get(device) ?? Infinity))
      return state(kind, '입력 오류')
  }
  if (!el('token').value) return state(kind, '인증 필요')
  state(kind, '확인 중')
  void request(kind, data[kind])
}
el('refresh').onclick = () => request('devices', {})
el('check').onclick = () => kinds.forEach(check)

function validate(data: Settings, saving: boolean) {
  const { x32, usb, mic, channels } = data
  if (
    !validIP(x32.ip) ||
    ![usb.device, mic.device].every(
      (d) => typeof d === 'string' && d.trim() && (!saving || devices.has(d)),
    ) ||
    !validUSB(usb, saving ? devices.get(usb.device)! : Infinity)
  )
    throw Error('연결 대상과 좌우 입력 번호를 확인하세요.')
  if (!Array.isArray(channels) || channels.length !== 32) throw Error()
  channels.forEach(({ name, role, custom }: Channel, i) => {
    if (typeof name !== 'string' || name.length > 40 || !roles.includes(role) || typeof custom !== 'string')
      throw Error()
    if (role === '기타 입력' ? !custom.trim() || custom.trim().length > 40 : custom !== '')
      throw Error(`CH ${i + 1} 직접 입력 역할명은 1~40자입니다.`)
  })
}
el('save').onclick = () => {
  try {
    const data = settings()
    validate(data, true)
    localStorage.setItem(key, JSON.stringify(data))
    note.textContent = '저장 완료'
  } catch (error) {
    note.textContent =
      '저장 실패 · ' +
      ((error instanceof Error && !(error instanceof DOMException) && error.message) ||
        '저장 공간을 확인하세요.')
  }
}
el('load').onclick = () => {
  try {
    const data: Settings = JSON.parse(localStorage.getItem(key) ?? 'null')
    validate(data, false)
    el('x32').value = data.x32.ip
    options('usb', data.usb.device)
    options('mic', data.mic.device)
    el('left').value = String(data.usb.left)
    el('right').value = String(data.usb.right)
    data.channels.forEach(({ name, role, custom }, i) => {
      const r = rows[i]
      r.name.value = name
      r.role.value = role
      r.custom.value = custom.trim()
      r.custom.hidden = role !== '기타 입력'
    })
    filter()
    note.textContent = '불러오기 완료'
    kinds.forEach(check)
  } catch {
    note.textContent = '불러오기 실패 · 저장본이 없거나 손상되었습니다.'
  }
}
