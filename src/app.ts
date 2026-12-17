import { initEditor } from './editor.js'
import { initInputs } from './inputs.js'
import { StoreError, fetchStore } from './store.js'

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

function invalidateAuth() {
  authGen++
  storeAbort?.abort()
  storeAbort = null
}

const editor = initEditor({
  getToken: () => inputs.getToken(),
  onStoreUpdated(store) {
    inputs.applyStore(store, false)
    updateSummaries()
  },
  onAuthExpired() {
    invalidateAuth()
    inputs.setAuthMessage('인증 필요 · 운영자 인증 코드를 다시 확인하세요.', 'warn')
  },
  onStateChange: updateSummaries,
})

const inputs = initInputs({
  getAuthGen: () => authGen,
  onTokenChanged() {
    invalidateAuth()
  },
  onAuthExpired() {
    invalidateAuth()
  },
  async onAuthSuccess(gen) {
    storeAbort?.abort()
    const controller = new AbortController()
    storeAbort = controller
    try {
      const store = await fetchStore(inputs.getToken(), controller.signal)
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

function updateSummaries() {
  if (!ready) return
  const roomName = editor.getRoomName()
  const profileName = inputs.getProfileName()
  const conn = inputs.getConnectionSummary()

  document.getElementById('step-meta-room')!.textContent = roomName
  document.getElementById('step-meta-devices')!.textContent = `${profileName} · 연결 ${conn.connected}/${conn.total}`
  document.getElementById('header-summary')!.textContent = `${roomName} · ${profileName} · 연결 ${conn.connected}/${conn.total}`

  for (const el of document.querySelectorAll('[data-summary="room"]')) el.textContent = roomName
  for (const el of document.querySelectorAll('[data-summary="profile"]')) el.textContent = profileName
  for (const el of document.querySelectorAll('[data-summary="connection"]')) el.textContent = conn.text

  const idx = STEPS.findIndex((s) => s.id === currentStep)
  const dirtyFlags = [editor.isDirty() ? '배치 미저장' : '', inputs.isDirty() ? '프로필 미저장' : ''].filter(Boolean)
  footerStatus.textContent =
    `${idx + 1} / ${STEPS.length} · ${STEPS[idx].label}` + (dirtyFlags.length ? ` (${dirtyFlags.join(' · ')})` : '')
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
  prevBtn.disabled = idx === 0
  prevBtn.textContent = idx > 0 ? `← 이전: ${STEPS[idx - 1].label}` : '← 이전 단계'
  nextBtn.disabled = idx === STEPS.length - 1
  nextBtn.textContent = idx < STEPS.length - 1 ? `다음: ${STEPS[idx + 1].label} →` : '마지막 단계'
  if (next === 'room') editor.render()
  updateSummaries()
}

for (const btn of stepButtons) {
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

ready = true
setStep(currentStep)
