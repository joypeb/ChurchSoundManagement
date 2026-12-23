import {
  type Channel,
  type ProfileEntry,
  type RoomEntry,
  type Settings,
  type SoundGoal,
  type StoreData,
  StoreError,
  deleteProfile,
  newId,
  putProfile,
  renameEntry,
  putState,
  validId,
} from './store.js'
import { type SoundApi, normalizeSoundGoalForLoad, validateSoundGoal } from './sound.js'

export type InputsContext = {
  notify: (text: string) => void
  getCurrentRoomId: () => string | null
  getAuthGen: () => number
  authenticated: () => boolean
  sound: SoundApi
  onAuthSuccess: (gen: number) => void
  onAuthExpired: () => void
  onStoreUpdated: (store: StoreData) => void
  onStateChange: () => void
}

export type InputsApi = {
  readSettings: () => Settings
  resetSession: () => void
  discover: () => Promise<void>
  applyStore: (store: StoreData, autoRestore: boolean) => void
  isDirty: () => boolean
  getProfileName: () => string
  getCurrentProfileId: () => string | null
  rename: (name: string) => Promise<void>
  getConnectionSummary: () => { connected: number; total: number; text: string }
  setAuthMessage: (text: string, tone: 'warn' | 'ok' | 'err') => void
  setNoteMessage: (text: string) => void
  saveFromSound: () => void
  saveAsFromSound: () => void
}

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
const kindLabels: Record<Kind, string> = { x32: 'X32', usb: 'USB', mic: 'UMIK-1' }

const validIP = (ip: string) =>
  typeof ip === 'string' &&
  ip.split('.').length === 4 &&
  ip.split('.').every((s) => /^(0|[1-9]\d{0,2})$/.test(s) && Number(s) <= 255)

function validUSB({ left, right }: Settings['usb'], max: number) {
  return left !== right && [left, right].every((i) => Number.isInteger(i) && i >= 1 && i <= max)
}

export function initInputs(ctx: InputsContext): InputsApi {
  const el = (id: string) => document.getElementById(id) as HTMLInputElement
  const sel = (id: string) => document.getElementById(id) as HTMLSelectElement
  const note = el('note')
  const auth = document.getElementById('auth')!
  const profileSelect = sel('profile-select')
  const profileRoom = sel('profile-room')
  const profileName = el('profile-name')
  const profileSaveAsDialog = document.getElementById('profile-save-as-dialog') as HTMLDialogElement
  const profileSaveAsForm = document.getElementById('profile-save-as-form') as HTMLFormElement
  const profileSaveAsName = el('profile-save-as-name')
  const profileSaveAsError = document.getElementById('profile-save-as-error')!
  const profileSaveAsSubmit = profileSaveAsForm.querySelector<HTMLButtonElement>('button[type="submit"]')!
  let savingProfileAs = false

  let currentProfileId: string | null = null
  let profilesMap: Record<string, ProfileEntry> = {}
  let roomsMap: Record<string, RoomEntry> = {}
  const statuses: Record<Kind, string> = { x32: '미확인', usb: '미확인', mic: '미확인' }

  const rows = Array.from({ length: 32 }, (_, i) => {
    const ch = 'CH ' + String(i + 1).padStart(2, '0')
    const row = document.createElement('div')
    row.className = 'row ch-row'
    row.innerHTML = `<strong>${ch}</strong><input aria-label="${ch} 입력 이름" maxlength="40">
      <span class="level"><span class="level-bar" hidden><i></i></span><span class="level-text">확인 불가</span></span>
      <select aria-label="${ch} 역할"></select>
      <input hidden class="custom" aria-label="${ch} 직접 입력 역할명" placeholder="직접 입력 역할명">`
    el(i < 16 ? 'bank-a' : 'bank-b').append(row)
    const [name, custom] = row.querySelectorAll('input')
    const role = row.querySelector('select')!
    const levelBar = row.querySelector<HTMLElement>('.level-bar')!
    const levelFill = levelBar.querySelector<HTMLElement>('i')!
    const levelText = row.querySelector<HTMLElement>('.level-text')!
    roles.forEach((r) => role.add(new Option(r, r)))
    name.oninput = () => ctx.onStateChange()
    role.onchange = () => {
      custom.hidden = role.value !== '기타 입력'
      if (custom.hidden) custom.value = ''
      filter()
      ctx.onStateChange()
    }
    custom.oninput = () => {
      filter()
      ctx.onStateChange()
    }
    return { row, name, custom, role, levelBar, levelFill, levelText, last: 0 }
  })

  function clearChannelLevel(r: (typeof rows)[number]) {
    r.levelBar.hidden = true
    r.levelBar.removeAttribute('data-zone')
    r.levelFill.style.width = '0%'
    r.levelText.textContent = '확인 불가'
    r.last = 0
  }

  function setChannelLevel(r: (typeof rows)[number], value: number | '−∞') {
    r.levelBar.hidden = false
    if (value === '−∞') {
      r.levelBar.dataset.zone = 'ok'
      r.levelFill.style.width = '0%'
      r.levelText.textContent = '−∞ dBFS'
    } else {
      const pct = Math.max(0, Math.min(100, ((value + 60) / 60) * 100))
      r.levelBar.dataset.zone = value >= -3 ? 'peak' : value >= -12 ? 'warn' : 'ok'
      r.levelFill.style.width = `${pct.toFixed(1)}%`
      r.levelText.textContent = `${value} dBFS`
    }
    r.last = performance.now()
  }

  function filter() {
    let count = 0
    for (const { row, role, custom } of rows) {
      const assigned = role.value !== '미할당' && (custom.hidden || !!custom.value.trim())
      if (assigned) count++
      row.hidden = el('filter').value === (assigned ? '미할당' : '할당됨')
    }
    el('count').textContent = `전체 32 · 할당됨 ${count} · 미할당 ${32 - count}`
    el('empty').hidden = rows.some((r) => !r.row.hidden)
  }
  el('filter').onchange = filter
  filter()

  const requests = new Map<string, AbortController>()
  const devices = new Map<string, number>()
  let listed = false

  function readSettings(): Settings {
    return {
      x32: { ip: el('x32').value },
      usb: { device: el('usb').value, left: el('left').valueAsNumber, right: el('right').valueAsNumber },
      mic: { device: el('mic').value },
      channels: rows.map((r) => ({ name: r.name.value, role: r.role.value, custom: r.custom.value.trim() })),
    }
  }

  function formSnapshot() {
    return JSON.stringify({
      name: profileName.value,
      roomId: profileRoom.value || null,
      settings: readSettings(),
      soundGoal: ctx.sound.readSoundGoal(),
    })
  }

  let baseline: string | null = ''
  let isNewProfileDraft = false

  function options(kind: 'usb' | 'mic', selected: string) {
    const select = document.querySelector<HTMLSelectElement>('#' + kind)!
    select.replaceChildren(new Option('장치 선택', ''))
    for (const [device, count] of devices) select.add(new Option(device + ' (' + count + ')', device))
    if (selected && !devices.has(selected)) select.add(new Option(selected, selected))
    select.value = selected
  }

  const deviceSummary = () => '인증 완료 · 입력 장치 ' + devices.size + '개'

  function setAuthMessage(text: string, tone: 'warn' | 'ok' | 'err') {
    if (tone === 'err' && listed) text = deviceSummary() + ' · ' + text
    auth.parentElement!.hidden = tone === 'ok'
    el('cc-btn').dataset.authState = tone
    el('cc-auth').textContent = auth.textContent = text
    auth.className = tone === 'ok' ? 'auth-ok' : tone === 'err' ? 'auth-err' : ''
  }

  function state(kind: Kind, status: string) {
    statuses[kind] = status
    const label = el('status-' + kind)
    const button = document.querySelector<HTMLButtonElement>('#check-' + kind)!
    const good = ['연결됨', '수신 중'].includes(status)
    const checking = status === '확인 중'
    const done = !['미확인', '확인 중'].includes(status)
    label.textContent = status + (done ? ' · ' + new Date().toTimeString().slice(0, 8) : '')
    label.className =
      'status-pill ' +
      (good ? 'good state-good' : done ? 'bad state-bad' : checking ? 'state-checking' : 'state-neutral')
    button.textContent = done && !good ? '재시도' : '연결 확인'
    button.disabled = kind === 'x32' && !validIP(el(kind).value)
    if (kind === 'x32' && !good) {
      for (const r of rows) clearChannelLevel(r)
    }
    ctx.onStateChange()
  }

  function reset(kind: Kind) {
    requests.get(kind)?.abort()
    state(kind, '미확인')
  }

  for (const kind of kinds) {
    const card = el(kind).closest('article')!
    card.insertAdjacentHTML(
      'beforeend',
      `<b role="status" class="status-pill state-neutral" id="status-${kind}"></b><button type="button" id="check-${kind}"></button>`,
    )
    if (kind !== 'x32') options(kind, '')
    card.oninput = () => {
      reset(kind)
      ctx.onStateChange()
    }
    el('check-' + kind).onclick = () => check(kind)
    reset(kind)
  }

  setInterval(() => {
    for (const r of rows) {
      if (r.last && performance.now() - r.last >= 3000) clearChannelLevel(r)
    }
  }, 100)

  function resetSession() {
    requests.get('devices')?.abort()
    kinds.forEach(reset)
    listed = false
    devices.clear()
    for (const k of ['usb', 'mic'] as const) options(k, el(k).value)
  }

  const failure = '연동 프로그램 연결 실패'
  async function request(kind: Kind | 'devices', target: object) {
    requests.get(kind)?.abort()
    const controller = new AbortController()
    requests.set(kind, controller)
    const { signal } = controller
    const gen = ctx.getAuthGen()
    const report = (status: string) => {
      if (kind === 'devices' || status === '인증 필요') {
        setAuthMessage(
          status,
          status.startsWith('인증 완료') ? 'ok' : status === '인증 필요' ? 'warn' : 'err',
        )
      }
      if (kind !== 'devices') state(kind, status)
    }
    if (!ctx.authenticated()) return report('인증 필요')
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
      })
      if (signal.aborted) return
      if (response.status === 401) {
        ctx.onAuthExpired()
        if (kind !== 'devices') state(kind, '인증 필요')
        return
      }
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
            report(deviceSummary())
            return
          } else if (connected && Array.isArray(result)) {
            rows.forEach((r, i) => {
              if (Number.isFinite(result[i]) || result[i] === '−∞') {
                setChannelLevel(r, result[i])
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
      if (kind === 'devices' && gen === ctx.getAuthGen() && requests.get(kind) === controller)
        ctx.onAuthSuccess(gen)
    }
  }

  function check(kind: Kind) {
    reset(kind)
    const data = readSettings()
    if (kind === 'x32') {
      if (!validIP(data.x32.ip)) return state(kind, '입력 오류')
    } else {
      const device = data[kind].device
      if (!device) return state(kind, '입력 오류')
      if (listed && !devices.has(device)) return state(kind, '장치 없음')
      if (kind === 'usb' && !validUSB(data.usb, devices.get(device) ?? Infinity))
        return state(kind, '입력 오류')
    }
    if (!ctx.authenticated()) return state(kind, '인증 필요')
    state(kind, '확인 중')
    void request(kind, data[kind])
  }
  el('main-check').onclick = el('check').onclick = () => kinds.forEach(check)

  function validateSettings(data: Settings, saving: boolean) {
    if (!data || typeof data !== 'object') throw Error('입력 설정 형식이 올바르지 않습니다.')
    const { x32, usb, mic, channels } = data
    if (
      !x32 ||
      !usb ||
      !mic ||
      !validIP(x32.ip) ||
      ![usb.device, mic.device].every(
        (d) => typeof d === 'string' && d.trim() && (!saving || devices.has(d)),
      ) ||
      !validUSB(usb, saving ? devices.get(usb.device)! : Infinity)
    )
      throw Error('연결 대상과 좌우 입력 번호를 확인하세요.')
    if (!Array.isArray(channels) || channels.length !== 32) throw Error('입력 채널 32개가 필요합니다.')
    channels.forEach(({ name, role, custom }: Channel, i) => {
      if (typeof name !== 'string' || name.length > 40 || !roles.includes(role) || typeof custom !== 'string')
        throw Error(`CH ${i + 1} 입력 이름 또는 역할을 확인하세요.`)
      if (role === '기타 입력' ? !custom.trim() || custom.trim().length > 40 : custom !== '')
        throw Error(`CH ${i + 1} 직접 입력 역할명은 1~40자입니다.`)
    })
  }

  function validateProfileEntry(entry: ProfileEntry) {
    if (!entry || typeof entry !== 'object') throw Error('예배 프로필 형식이 올바르지 않습니다.')
    if (typeof entry.name !== 'string') throw Error('예배 프로필 이름을 입력하세요.')
    const trimmed = entry.name.trim()
    if (!trimmed || [...trimmed].length > 60) throw Error('예배 프로필 이름은 공백 제외 1~60자입니다.')
    if (entry.roomId !== null && (typeof entry.roomId !== 'string' || !validId(entry.roomId))) {
      throw Error('연결 공간 식별자가 올바르지 않습니다.')
    }
    validateSettings(entry.settings, false)
    normalizeSoundGoalForLoad(entry.soundGoal)
  }

  function syncRoomOptions(selectedRoomId: string | null) {
    const ids = Object.keys(roomsMap).sort()
    profileRoom.replaceChildren(new Option('연결 공간 미지정', ''))
    for (const id of ids) {
      profileRoom.add(new Option(roomsMap[id].room.name, id))
    }
    profileRoom.value = selectedRoomId && roomsMap[selectedRoomId] ? selectedRoomId : ''
  }

  function syncProfileSelect() {
    const ids = Object.keys(profilesMap).sort()
    profileSelect.replaceChildren(new Option('예배 프로필 선택 (미선택)', ''))
    for (const id of ids) {
      profileSelect.add(new Option(profilesMap[id].name, id))
    }
    if (isNewProfileDraft) profileSelect.add(new Option('(미저장) ' + draftName(), '__draft__'))
    profileSelect.value = isNewProfileDraft
      ? '__draft__'
      : currentProfileId && profilesMap[currentProfileId]
        ? currentProfileId
        : ''
    el('profile-rename').disabled = !profileSelect.value
    ;(document.getElementById('profile-delete') as HTMLButtonElement).disabled = !(
      currentProfileId && profilesMap[currentProfileId]
    )
  }

  const draftName = () => profileName.value.trim() || '새 예배 프로필'
  function resetBlankForm(name?: string) {
    isNewProfileDraft = !!name
    currentProfileId = null
    profileName.value = name || '기본 예배'
    syncRoomOptions(name ? ctx.getCurrentRoomId() : null)
    el('x32').value = ''
    options('usb', '')
    options('mic', '')
    el('left').value = '1'
    el('right').value = '2'
    rows.forEach((r) => {
      r.name.value = ''
      r.role.value = '미할당'
      r.custom.value = ''
      r.custom.hidden = true
    })
    filter()
    kinds.forEach(reset)
    ctx.sound.resetSoundGoal()
    ctx.sound.clearStatusMessage()
    syncProfileSelect()
    baseline = name ? null : formSnapshot()
    ctx.onStateChange()
  }

  function applyProfileToForm(entry: ProfileEntry) {
    isNewProfileDraft = false
    currentProfileId = entry.id
    profileName.value = entry.name
    syncRoomOptions(entry.roomId)
    el('x32').value = entry.settings.x32.ip
    options('usb', entry.settings.usb.device)
    options('mic', entry.settings.mic.device)
    el('left').value = String(entry.settings.usb.left)
    el('right').value = String(entry.settings.usb.right)
    entry.settings.channels.forEach(({ name, role, custom }, i) => {
      const r = rows[i]
      r.name.value = name
      r.role.value = role
      r.custom.value = custom.trim()
      r.custom.hidden = role !== '기타 입력'
    })
    filter()
    ctx.sound.applySoundGoal(normalizeSoundGoalForLoad(entry.soundGoal))
    ctx.sound.clearStatusMessage()
    syncProfileSelect()
    baseline = formSnapshot()
    ctx.onStateChange()
  }

  const isDirty = () => baseline !== formSnapshot()

  profileName.oninput = () => {
    if (isNewProfileDraft) syncProfileSelect()
    ctx.onStateChange()
  }

  const createDialog = document.querySelector<HTMLDialogElement>('#profile-create-dialog')!
  const createName = el('profile-create-name')
  const createError = el('profile-create-error')
  el('profile-create').onclick = () => {
    createName.value = createError.textContent = ''
    createDialog.showModal()
  }
  el('profile-create-cancel').onclick = () => createDialog.close()
  el('profile-create-form').onsubmit = (e) => {
    e.preventDefault()
    const name = createName.value.trim()
    if (!name || [...name].length > 60) {
      createError.textContent = '예배 프로필 이름은 공백 제외 1~60자입니다.'
      return
    }
    createDialog.close()
    if (isDirty() && !confirm('저장하지 않은 예배 프로필 변경을 버리고 새로 만들까요?')) return
    resetBlankForm(name)
    reportProfile('새 예배 프로필 초안을 만들었습니다.')
  }
  profileRoom.onchange = () => ctx.onStateChange()

  function reportProfile(text: string, options?: Parameters<SoundApi['setStatusMessage']>[1]) {
    note.textContent = text
    ctx.notify(text)
    ctx.sound.setStatusMessage(text, options)
  }

  function handleStoreError(prefix: string, err: unknown) {
    if (err instanceof StoreError && err.status === 401) {
      ctx.onAuthExpired()
      const msg = `${prefix} · 인증 필요`
      reportProfile(msg, { tone: 'warn' })
      return
    }
    if (err instanceof StoreError && err.status >= 500) setAuthMessage(err.message, 'err')
    const msg = `${prefix} · ${err instanceof Error ? err.message : '요청을 처리할 수 없습니다.'}`
    reportProfile(msg, { tone: 'err' })
  }

  async function saveProfile(targetId: string, name: string, source: 'devices' | 'sound' = 'devices') {
    if (!ctx.authenticated()) {
      const msg = '저장 실패 · 인증 필요'
      reportProfile(msg, { tone: 'warn' })
      return false
    }
    const trimmed = name.trim()
    const roomId = profileRoom.value || null
    const data = readSettings()
    const rawGoal = ctx.sound.readSoundGoal()
    let cleanGoal: SoundGoal
    try {
      if (!trimmed || [...trimmed].length > 60) {
        throw Error('예배 프로필 이름은 공백 제외 1~60자입니다.')
      }
      if (roomId !== null && !validId(roomId)) {
        throw Error('연결 공간 식별자가 올바르지 않습니다.')
      }
      validateSettings(data, true)
    } catch (err) {
      const msg = '저장 실패 · ' + (err instanceof Error ? err.message : '입력값을 확인하세요.')
      reportProfile(msg, { showGoDevices: source === 'sound', tone: 'err' })
      return false
    }
    try {
      cleanGoal = validateSoundGoal(rawGoal)
    } catch (err) {
      const msg = '저장 실패 · ' + (err instanceof Error ? err.message : '소리 목표를 확인하세요.')
      reportProfile(msg, { showGoDevices: false, tone: 'err' })
      return false
    }
    reportProfile('저장 중...', { tone: 'neutral' })
    try {
      const store = await putProfile(targetId, {
        name: trimmed,
        roomId,
        settings: data,
        soundGoal: cleanGoal,
        select: true,
      })
      if (listed) setAuthMessage(deviceSummary(), 'ok')
      profilesMap = store.profiles
      roomsMap = store.rooms
      isNewProfileDraft = false
      currentProfileId = targetId
      const saved = store.profiles[targetId]
      profileName.value = saved.name
      syncRoomOptions(saved.roomId)
      ctx.sound.applySoundGoal(normalizeSoundGoalForLoad(saved.soundGoal))
      syncProfileSelect()
      baseline = formSnapshot()
      reportProfile('저장 완료', { tone: 'ok' })
      ctx.onStoreUpdated(store)
      ctx.onStateChange()
      return true
    } catch (err) {
      handleStoreError('저장 실패', err)
      return false
    }
  }

  function openProfileSaveAs() {
    if (!ctx.authenticated()) {
      const msg = '저장 실패 · 인증 필요'
      reportProfile(msg, { tone: 'warn' })
      return
    }
    try {
      validateSettings(readSettings(), true)
    } catch (err) {
      const msg = '저장 실패 · ' + (err instanceof Error ? err.message : '입력값을 확인하세요.')
      reportProfile(msg, { showGoDevices: true, tone: 'err' })
      return
    }
    try {
      validateSoundGoal(ctx.sound.readSoundGoal())
    } catch (err) {
      const msg = '저장 실패 · ' + (err instanceof Error ? err.message : '소리 목표를 확인하세요.')
      reportProfile(msg, { showGoDevices: false, tone: 'err' })
      return
    }
    profileSaveAsName.value = profileName.value.trim() || '기본 예배'
    profileSaveAsError.textContent = ''
    profileSaveAsDialog.showModal()
  }

  profileSaveAsForm.onsubmit = async (e) => {
    e.preventDefault()
    if (savingProfileAs) return
    const trimmed = profileSaveAsName.value.trim()
    if (!trimmed || [...trimmed].length > 60) {
      profileSaveAsError.textContent = '예배 프로필 이름은 공백 제외 1~60자입니다.'
      return
    }
    profileSaveAsError.textContent = ''
    savingProfileAs = true
    profileSaveAsSubmit.disabled = true
    try {
      const ok = await saveProfile(newId('profile'), trimmed, 'sound')
      if (ok) profileSaveAsDialog.close()
      else if (profileSaveAsDialog.open) profileSaveAsError.textContent = note.textContent || '저장 실패'
    } finally {
      savingProfileAs = false
      profileSaveAsSubmit.disabled = false
    }
  }

  document.getElementById('profile-save-as-cancel')!.onclick = () => profileSaveAsDialog.close()

  function saveFromSound() {
    if (isNewProfileDraft) {
      void saveProfile(newId('profile'), profileName.value, 'sound')
      return
    }
    if (currentProfileId && profilesMap[currentProfileId]) {
      void saveProfile(currentProfileId, profileName.value, 'sound')
    } else {
      openProfileSaveAs()
    }
  }

  el('ctx-profile-save').onclick = el('save').onclick = () => {
    if (!el('step-sound').hidden) return saveFromSound()
    const targetId = currentProfileId && profilesMap[currentProfileId] ? currentProfileId : newId('profile')
    void saveProfile(targetId, profileName.value)
  }

  document.getElementById('profile-duplicate')!.onclick = () => {
    const base = profileName.value.trim() || '예배 프로필'
    const dupName = ([...base].slice(0, 56).join('') + ' 복사').trim()
    void saveProfile(newId('profile'), dupName)
  }

  document.getElementById('profile-delete')!.onclick = async () => {
    if (!currentProfileId || !profilesMap[currentProfileId]) return
    const msg = isDirty()
      ? '저장하지 않은 예배 프로필 변경을 버리고 삭제할까요?'
      : '선택한 예배 프로필을 삭제할까요?'
    if (!confirm(msg)) return
    try {
      const store = await deleteProfile(currentProfileId)
      profilesMap = store.profiles
      roomsMap = store.rooms
      resetBlankForm()
      reportProfile('예배 프로필을 삭제했습니다.')
      ctx.onStoreUpdated(store)
    } catch (err) {
      handleStoreError('삭제 실패', err)
    }
  }

  async function loadProfileById(targetId: string, persistState: boolean, promptText: string) {
    const entry = profilesMap[targetId]
    if (!entry) {
      const msg = '불러오기 실패 · 저장본이 없거나 손상되었습니다.'
      reportProfile(msg, { tone: 'err' })
      syncProfileSelect()
      return false
    }
    try {
      validateProfileEntry(entry)
    } catch (err) {
      const msg = '불러오기 실패 · ' + (err instanceof Error ? err.message : '저장본이 손상되었습니다.')
      reportProfile(msg, { tone: 'err' })
      syncProfileSelect()
      return false
    }
    if (isDirty() && !confirm(promptText)) {
      syncProfileSelect()
      return false
    }
    applyProfileToForm(entry)
    reportProfile('불러오기 완료')
    if (persistState) {
      try {
        const store = await putState({ lastProfileId: targetId })
        profilesMap = store.profiles
        roomsMap = store.rooms
        syncProfileSelect()
        ctx.onStoreUpdated(store)
      } catch (err) {
        handleStoreError('선택 기록 저장 실패', err)
        if (err instanceof StoreError && err.status === 401) return false
      }
    }
    kinds.forEach(check)
    return true
  }

  profileSelect.onchange = async () => {
    const targetId = profileSelect.value
    if (!targetId) {
      if (isDirty() && !confirm('저장하지 않은 예배 프로필 변경을 버리고 선택을 해제할까요?')) {
        syncProfileSelect()
        return
      }
      resetBlankForm()
      reportProfile('예배 프로필 선택을 해제했습니다.')
      try {
        const store = await putState({ lastProfileId: null })
        profilesMap = store.profiles
        ctx.onStoreUpdated(store)
      } catch (err) {
        handleStoreError('선택 기록 저장 실패', err)
      }
      return
    }
    if (targetId === currentProfileId) return
    await loadProfileById(targetId, true, '저장하지 않은 예배 프로필 변경을 버리고 불러올까요?')
  }

  el('load').onclick = async () => {
    const targetId = currentProfileId || ''
    if (!targetId) {
      reportProfile('불러오기 실패 · 선택된 예배 프로필이 없습니다.')
      return
    }
    await loadProfileById(targetId, false, '저장하지 않은 예배 프로필 변경을 버리고 다시 불러올까요?')
  }

  syncRoomOptions(null)
  syncProfileSelect()
  baseline = formSnapshot()

  return {
    readSettings,
    resetSession,
    discover: () => request('devices', {}),
    applyStore(store: StoreData, autoRestore: boolean) {
      if (listed) setAuthMessage(deviceSummary(), 'ok')
      const wasDirty = isDirty()
      const prevRoomVal = profileRoom.value || null
      profilesMap = store.profiles
      roomsMap = store.rooms
      // 연결 공간이 삭제된 경우 선택된 프로필의 연결 공간 표시와 baseline의 삭제된 roomId를 함께 미지정으로 갱신한다.
      if (currentProfileId && profilesMap[currentProfileId]) {
        const updatedRoom = profilesMap[currentProfileId].roomId
        if (!wasDirty) {
          syncRoomOptions(updatedRoom)
          baseline = formSnapshot()
        } else {
          syncRoomOptions(prevRoomVal && roomsMap[prevRoomVal] ? prevRoomVal : null)
          if (baseline && prevRoomVal && !roomsMap[prevRoomVal]) {
            const parsed = JSON.parse(baseline)
            if (parsed.roomId === prevRoomVal) {
              parsed.roomId = null
              baseline = JSON.stringify(parsed)
            }
          }
        }
      } else {
        syncRoomOptions(prevRoomVal && roomsMap[prevRoomVal] ? prevRoomVal : null)
      }
      syncProfileSelect()
      if (!autoRestore) return
      const lastId = store.state.lastProfileId
      if (!lastId || !profilesMap[lastId]) {
        // 마지막 선택 예배 프로필이 없거나 무효이면 미선택·기본 소리 목표로 초기화하고 자동 연결 확인을 시작하지 않는다.
        if (!wasDirty) {
          resetBlankForm()
        }
        return
      }
      void loadProfileById(
        lastId,
        false,
        '저장하지 않은 예배 프로필 변경을 버리고 저장된 프로필을 불러올까요?',
      )
    },
    isDirty,
    async rename(name) {
      const id = currentProfileId
      if (id) {
        const store = await renameEntry('profiles', id, name)
        profilesMap = store.profiles
        if (baseline) baseline = JSON.stringify({ ...JSON.parse(baseline), name })
        ctx.onStoreUpdated(store)
      }
      profileName.value = name
      syncProfileSelect()
      ctx.onStateChange()
      reportProfile(id ? '예배 프로필 이름을 변경했습니다.' : '초안 이름을 변경했습니다. 예배 프로필을 저장하세요.')
    },
    getCurrentProfileId: () => currentProfileId,
    getProfileName: () =>
      currentProfileId && profilesMap[currentProfileId]
        ? profilesMap[currentProfileId].name
        : isNewProfileDraft
          ? draftName()
          : '미선택',
    getConnectionSummary() {
      const connected = kinds.filter((k) => ['연결됨', '수신 중'].includes(statuses[k])).length
      const parts = kinds.map((k) => `${kindLabels[k]} ${statuses[k]}`)
      return {
        connected,
        total: kinds.length,
        text: `연결 ${connected}/${kinds.length} · ${parts.join(' · ')}`,
      }
    },
    setAuthMessage,
    setNoteMessage: (text: string) => {
      reportProfile(text, { tone: 'err' })
    },
    saveFromSound,
    saveAsFromSound: openProfileSaveAs,
  }
}
