import { initMonitor } from './monitor.js'
import { qrPath } from './qr.js'
import { initEditor } from './editor.js'
import { initInputs } from './inputs.js'
import { initSound } from './sound.js'
import { StoreError, fetchStore, setSession } from './store.js'

const STEPS = [
  { id: 'room', label: '공간 설정' },
  { id: 'devices', label: '장비 체크' },
  { id: 'sound', label: '원하는 소리' },
  { id: 'main', label: '메인화면' },
] as const

type StepId = (typeof STEPS)[number]['id']

let currentStep: StepId = location.pathname === '/inputs.html' ? 'devices' : 'room'
let authGen = 0
let storeAbort: AbortController | null = null
let ready = false

const stepButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#step-nav .step-btn'))
const stepViews = Array.from(document.querySelectorAll<HTMLElement>('[data-view]'))
const prevBtn = document.getElementById('prev-step') as HTMLButtonElement
const nextBtn = document.getElementById('next-step') as HTMLButtonElement
const footerStatus = document.getElementById('footer-status')!

const themeToggle = document.getElementById('theme-toggle')!
const themeKey = 'worship-theme-v1'
function applyTheme(light: boolean) {
  document.body.classList.toggle('light', light)
  themeToggle.textContent = light ? '다크 스튜디오로 전환' : '라이트 모드로 전환'
}
applyTheme(false)
try {
  applyTheme(localStorage.getItem(themeKey) === 'light')
} catch {
  // 브라우저가 저장소 접근을 제한해도 기본 테마로 시작한다.
}
themeToggle.onclick = () => {
  applyTheme(!document.body.classList.contains('light'))
  try {
    localStorage.setItem(themeKey, document.body.classList.contains('light') ? 'light' : 'dark')
  } catch {
    notify('테마를 이 브라우저에 저장할 수 없습니다.')
  }
}

for (const pop of document.querySelectorAll<HTMLElement>('[popover]')) {
  pop.onclick = (e) => {
    if ((e.target as Element).closest('button:not(#theme-toggle)')) pop.hidePopover()
  }
  pop.onchange = () => pop.hidePopover()
}

let noticeTimer: number
function notify(text: string) {
  const status = document.getElementById('global-status')!
  status.textContent = text
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => (status.textContent = ''), 5000)
}

const mainPair = document.getElementById('main-pair')!
let role: 'local' | 'remote' | null = null
let tablet = false
const pair = document.getElementById('pair')!
const shutdown = document.getElementById('shutdown')!
const dialog = document.querySelector<HTMLDialogElement>('#pairing')!
function invalidateAuth() {
  role = null
  setSession(0)
  inputs.resetSession()
  mainPair.hidden = pair.hidden = shutdown.hidden = true
  dialog.close()
  ;(document.getElementById('profile-save-as-dialog') as HTMLDialogElement | null)?.close()
  inputs.setAuthMessage(
    tablet
      ? '인증 필요. 새 창에서 태블릿을 연결한 뒤 장치 조회를 누르세요.'
      : '인증 필요. 방송 PC에서 예배음향 시작을 다시 실행하세요.',
    'warn',
  )
  authGen++
  storeAbort?.abort()
  storeAbort = null
  updateSummaries()
}

const editor = initEditor({
  notify,
  onStoreError: (text) => inputs.setAuthMessage(text, 'err'),
  onStoreUpdated(store) {
    inputs.applyStore(store, false)
    updateSummaries()
  },
  onAuthExpired() {
    invalidateAuth()
  },
  onStateChange: updateSummaries,
})

const sound = initSound({
  onChange: updateSummaries,
  onSave: () => inputs.saveFromSound(),
  onSaveAs: () => inputs.saveAsFromSound(),
  onGoDevices: () => setStep('devices'),
})

const inputs = initInputs({
  notify,
  getCurrentRoomId: editor.getCurrentRoomId,
  getAuthGen: () => authGen,
  authenticated: () => !!role,
  sound,
  onAuthExpired() {
    invalidateAuth()
  },
  async onAuthSuccess(gen) {
    storeAbort?.abort()
    const controller = new AbortController()
    storeAbort = controller
    try {
      const store = await fetchStore(controller.signal)
      // 재인증 후 이전 인증 세대의 지연 복원 응답은 무시한다.
      if (gen !== authGen || controller.signal.aborted) return
      editor.applyStore(store, true)
      inputs.applyStore(store, true)
      updateSummaries()
    } catch (err) {
      if (controller.signal.aborted || gen !== authGen) return
      if (err instanceof StoreError && err.status === 401) {
        invalidateAuth()
        inputs.setAuthMessage('인증 필요 · 인증이 만료되었습니다. 기존 편집 내용은 유지됩니다.', 'warn')
        return
      }
      const msg = err instanceof Error ? err.message : '내부 저장소를 읽을 수 없습니다.'
      inputs.setAuthMessage(msg, 'err')
      inputs.setNoteMessage(msg)
      document.getElementById('message')!.textContent = msg
    }
  },
  onStoreUpdated(store) {
    editor.applyStore(store, false)
    updateSummaries()
  },
  onStateChange: updateSummaries,
})

const renameDialog = document.querySelector<HTMLDialogElement>('#rename-dialog')!
const renameName = document.querySelector<HTMLInputElement>('#rename-name')!
const renameError = document.getElementById('rename-error')!
const renameSubmit = renameDialog.querySelector<HTMLButtonElement>('.primary')!
const renameCancel = document.getElementById('rename-cancel') as HTMLButtonElement
renameCancel.onclick = () => renameDialog.close()
renameDialog.oncancel = e => {
  if (renameSubmit.disabled) e.preventDefault()
}
function openRename(target: 'room' | 'profile') {
  const isRoom = target === 'room'
  const saved = isRoom ? !!editor.getCurrentRoomId() : !!inputs.getCurrentProfileId()
  document.getElementById('rename-title')!.textContent = isRoom ? '공간 이름 변경' : '예배 프로필 이름 변경'
  document.getElementById('rename-hint')!.textContent = saved
    ? '이름만 저장합니다. 다른 편집 내용은 미저장 상태로 유지됩니다.'
    : '이름을 변경한 뒤 왼쪽 위 메뉴에서 저장하세요.'
  renameName.value = isRoom ? editor.getRoomName() : inputs.getProfileName()
  renameError.textContent = ''
  renameDialog.showModal()
  renameName.select()
  renameDialog.querySelector('form')!.onsubmit = async e => {
    e.preventDefault()
    const name = renameName.value.trim()
    if (!name || [...name].length > 60) {
      renameError.textContent = '이름은 1~60자로 입력하세요.'
      return
    }
    renameSubmit.disabled = renameCancel.disabled = true
    try {
      await (isRoom ? editor : inputs).rename(name)
      renameDialog.close()
    } catch (error) {
      if (error instanceof StoreError && error.status === 401) invalidateAuth()
      const msg = error instanceof Error ? error.message : '이름 변경에 실패했습니다.'
      if (error instanceof StoreError && error.status >= 500) inputs.setAuthMessage(msg,'err')
      renameError.textContent = msg
      notify(msg)
    } finally {
      renameSubmit.disabled = renameCancel.disabled = false
    }
  }
}
document.getElementById('room-rename')!.onclick = () => openRename('room')
document.getElementById('profile-rename')!.onclick = () => openRename('profile')

function updateSummaries() {
  if (!ready) return
  monitor(currentStep === 'main', role, authGen)
  const roomName = editor.getRoomName()
  const profileName = inputs.getProfileName()
  const conn = inputs.getConnectionSummary()

  const cc = document.getElementById('cc-btn')!
  document.getElementById('cc-summary')!.textContent = `연결 ${conn.connected}/${conn.total}`
  cc.dataset.connected = String(conn.connected)
  document.getElementById('main-sound')!.textContent = sound.getDashboardSummary()

  for (const el of document.querySelectorAll('[data-summary="room"]')) el.textContent = roomName
  for (const el of document.querySelectorAll('[data-summary="profile"]')) el.textContent = profileName
  for (const el of document.querySelectorAll('[data-summary="connection"]')) el.textContent = conn.text

  const idx = STEPS.findIndex((s) => s.id === currentStep)
  const dirtyFlags = [editor.isDirty() ? '배치 미저장' : '', inputs.isDirty() ? '프로필 미저장' : ''].filter(
    Boolean,
  )
  footerStatus.textContent =
    `${idx + 1} / ${STEPS.length} · ${STEPS[idx].label}` +
    (dirtyFlags.length ? ` (${dirtyFlags.join(' · ')})` : '')
}

function setStep(next: StepId) {
  currentStep = next
  const idx = STEPS.findIndex((s) => s.id === next)
  for (const btn of stepButtons) {
    if (btn.dataset.step === next) btn.setAttribute('aria-current', 'step')
    else btn.removeAttribute('aria-current')
  }
  for (const view of stepViews) {
    view.hidden = view.dataset.view !== next
  }
  document.getElementById('room-save')!.hidden = next !== 'room'
  document.getElementById('save')!.hidden = next !== 'devices'
  document.getElementById('sound-save')!.hidden = next !== 'sound'
  window.scrollTo(0, 0)
  prevBtn.disabled = idx === 0
  prevBtn.textContent = idx > 0 ? `← 이전: ${STEPS[idx - 1].label}` : '← 이전 단계'
  nextBtn.disabled = idx === STEPS.length - 1
  nextBtn.textContent = idx < STEPS.length - 1 ? `다음: ${STEPS[idx + 1].label} →` : '마지막 단계'
  if (next === 'room') editor.render()
  updateSummaries()
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('button[data-step]')) {
  btn.onclick = () => setStep(btn.dataset.step as StepId)
}
prevBtn.onclick = () => {
  const idx = STEPS.findIndex((s) => s.id === currentStep)
  if (idx > 0) setStep(STEPS[idx - 1].id)
}
nextBtn.onclick = () => {
  const idx = STEPS.findIndex((s) => s.id === currentStep)
  if (idx < STEPS.length - 1) setStep(STEPS[idx + 1].id)
}

window.onbeforeunload = (e) => {
  if (editor.isDirty() || inputs.isDirty()) {
    e.preventDefault()
    e.returnValue = ''
  }
}

const monitor = initMonitor(inputs, editor, invalidateAuth)
window.addEventListener('pageshow', updateSummaries)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateSummaries()
})
ready = true
setStep(currentStep)

async function post(path: string, body = {}) {
  const gen = authGen
  const res = await fetch('/api/' + path, { method: 'POST', body: JSON.stringify(body) })
  if (gen !== authGen) throw Error('인증 변경')
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) invalidateAuth()
    throw Error('요청 실패')
  }
  return res.json()
}

async function connect() {
  invalidateAuth()
  inputs.setAuthMessage('인증을 확인하고 있습니다.', 'warn')
  const gen = authGen
  const fragment = new URLSearchParams(location.hash.slice(1))
  const launch = fragment.get('launch')
  if (launch || fragment.has('qr')) history.replaceState(null, '', '/')
  try {
    if (launch) {
      // 이미 사용한 링크를 열어도 현재 브라우저의 유효한 세션을 유지한다.
      await fetch('/api/exchange', { method: 'POST', body: JSON.stringify({ launch }) })
    }
    const current = await (await fetch('/api/session')).json()
    if (gen !== authGen) return
    if (current !== 'local' && current !== 'remote') return invalidateAuth()
    role = current
    tablet = current === 'remote'
    setSession(gen)
    mainPair.hidden = pair.hidden = shutdown.hidden = role !== 'local'
    inputs.setAuthMessage('방송 PC의 입력 장치를 확인하고 있습니다.', 'warn')
    await inputs.discover()
  } catch {
    if (gen === authGen) invalidateAuth()
  }
}

const adapter = document.querySelector<HTMLSelectElement>('#adapter')!
const message = document.getElementById('pair-message')!
const details = document.getElementById('pair-details')!
const renewButton = document.querySelector<HTMLButtonElement>('#renew')!
async function showCode(renew: boolean) {
  if (renewButton.disabled) return
  renewButton.disabled = true
  const gen = authGen
  details.hidden = true
  message.textContent = '접속 주소를 확인하고 있습니다.'
  try {
    const result = await post('pair', { new: renew })
    if (gen !== authGen || role !== 'local') return
    const previous = adapter.value
    adapter.replaceChildren()
    for (const [ip, name] of Object.entries(result.addresses)) {
      const option = new Option(`${name} (${ip})`, ip)
      option.disabled = Boolean(result.bound && result.bound !== ip)
      adapter.add(option)
    }
    const selected = result.bound || previous
    if (Object.hasOwn(result.addresses, selected)) adapter.value = selected
    if (!adapter.length) {
      message.textContent = '방송 PC를 교회 내부망에 연결한 뒤 새 코드를 발급하세요.'
      return
    }
    if (result.bound && adapter.value !== result.bound) {
      message.textContent = 'HTTPS 실행 주소를 방송 PC의 사설 IPv4 주소로 바꿔 다시 실행하세요.'
      return
    }
    const draw = () => {
      const url = `${location.protocol}//${adapter.value}:${location.port}/`
      document.getElementById('address')!.textContent = url
      document.getElementById('matrix')!.setAttribute('d', qrPath(url + '#qr=' + result.qr))
    }
    adapter.onchange = draw
    draw()
    document.getElementById('pin')!.textContent = result.pin
    details.hidden = false
    message.textContent =
      'QR 코드를 스캔하거나 아래 주소에서 PIN을 입력하세요. 발급 후 5분 안에 한 대만 연결할 수 있습니다.'
  } catch {
    message.textContent = '코드를 가져오지 못했습니다. 방송 PC의 연결을 확인하세요.'
  } finally {
    renewButton.disabled = false
  }
}
mainPair.onclick = pair.onclick = () => {
  dialog.showModal()
  void showCode(false)
}
renewButton.onclick = () => showCode(true)
document.getElementById('revoke')!.onclick = async () => {
  try {
    await post('revoke')
    message.textContent = '모든 태블릿 연결을 끊었습니다.'
  } catch {
    message.textContent = '연결을 끊지 못했습니다. 방송 PC에서 다시 시도하세요.'
  }
}
shutdown.onclick = async () => {
  if (!confirm('저장하지 않은 편집 내용이 사라지고 모든 태블릿 연결이 종료됩니다. 프로그램을 종료할까요?'))
    return
  try {
    await post('shutdown')
    for (let i = 0; i < 30; i++) {
      await new Promise((resolve) => setTimeout(resolve, 150))
      try {
        await fetch('/api/session')
      } catch {
        window.onbeforeunload = null
        document.body.replaceChildren('프로그램 종료 완료. 다시 사용하려면 예배음향 시작을 실행하세요.')
        return
      }
    }
  } catch {}
  inputs.setAuthMessage('종료를 확인하지 못했습니다. 연동 프로그램 상태를 확인하세요.', 'err')
}
document.getElementById('refresh')!.onclick = connect
void connect()
