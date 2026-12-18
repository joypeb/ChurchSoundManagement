import type { PathSoundGoal, SoundAxes, SoundGoal } from './store.js'

export type SoundPathKey = 'hall' | 'online'
export type AxisKey = keyof SoundAxes

export const SOUND_AXES_LIST: ReadonlyArray<{
  key: AxisKey
  label: string
  options: readonly [string, string, string]
}> = [
  { key: 'tone', label: '음색 온도', options: ['따뜻하게', '균형', '선명하게'] },
  { key: 'space', label: '공간감(울림)', options: ['깔끔·건조', '자연스럽게', '넓고 풍성하게'] },
  { key: 'balance', label: '보컬·악기 비중', options: ['보컬 중심', '보컬·악기 조화', '밴드 에너지'] },
  { key: 'dynamics', label: '강약(다이나믹)', options: ['일정·안정적', '자연스럽게', '강약 살리기'] },
]

export const SOUND_STYLES: Readonly<Record<string, SoundAxes>> = {
  '예배 균형형': { tone: '균형', space: '자연스럽게', balance: '보컬 중심', dynamics: '자연스럽게' },
  '따뜻하고 부드러운 소리': { tone: '따뜻하게', space: '자연스럽게', balance: '보컬 중심', dynamics: '일정·안정적' },
  '선명하고 또렷한 소리': { tone: '선명하게', space: '깔끔·건조', balance: '보컬 중심', dynamics: '일정·안정적' },
  '음원·라이브 워십형': { tone: '균형', space: '넓고 풍성하게', balance: '보컬·악기 조화', dynamics: '일정·안정적' },
  '어쿠스틱·잔잔한 예배형': { tone: '따뜻하게', space: '자연스럽게', balance: '보컬·악기 조화', dynamics: '강약 살리기' },
}

export const SOUND_STYLE_NAMES = Object.keys(SOUND_STYLES)
export const CUSTOM_SOUND_STYLE = '직접 설정'

export const SOUND_SYMPTOMS: readonly string[] = [
  '큰 소리에서 무전기처럼 들림',
  '소리가 먹먹하고 답답함',
  '울림이 과해 가사가 뭉개짐',
  '소리가 건조하고 뻣뻣함',
  '고음이 날카롭고 귀가 피곤함',
  '보컬이 악기에 묻힘',
  '음량 편차가 커서 듣기 불편함',
]

const SYMPTOM_INDEX = new Map(SOUND_SYMPTOMS.map((s, i) => [s, i]))
const AXES_ALLOWED = new Map<AxisKey, readonly string[]>(SOUND_AXES_LIST.map((a) => [a.key, a.options]))

export const normalizeMemo = (raw: string) => raw.replace(/\r\n?/g, '\n').trim()
export const unicodeLength = (s: string) => [...s].length

export function defaultPathSoundGoal(): PathSoundGoal {
  return {
    style: '예배 균형형',
    axes: { ...SOUND_STYLES['예배 균형형'] },
    symptoms: [],
    memo: '',
  }
}

export function defaultSoundGoal(): SoundGoal {
  return {
    hall: defaultPathSoundGoal(),
    online: defaultPathSoundGoal(),
  }
}

export function matchSoundStyle(axes: SoundAxes): string {
  for (const name of SOUND_STYLE_NAMES) {
    const preset = SOUND_STYLES[name]
    if (
      preset.tone === axes.tone &&
      preset.space === axes.space &&
      preset.balance === axes.balance &&
      preset.dynamics === axes.dynamics
    ) {
      return name
    }
  }
  return CUSTOM_SOUND_STYLE
}

function validatePathSoundGoal(pathLabel: string, raw: unknown): PathSoundGoal {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error(`${pathLabel} 소리 목표 형식이 올바르지 않습니다.`)
  }
  const obj = raw as Record<string, unknown>
  for (const key of ['style', 'axes', 'symptoms', 'memo']) {
    if (!Object.hasOwn(obj, key)) {
      throw Error(`${pathLabel} 소리 목표에 필수 항목(${key})이 누락되었습니다.`)
    }
  }
  const style = obj.style
  if (typeof style !== 'string' || (!Object.hasOwn(SOUND_STYLES, style) && style !== CUSTOM_SOUND_STYLE)) {
    throw Error(`${pathLabel} 대표 사운드 형식이 올바르지 않습니다.`)
  }
  const rawAxes = obj.axes
  if (!rawAxes || typeof rawAxes !== 'object' || Array.isArray(rawAxes)) {
    throw Error(`${pathLabel} 세부 조절 축 형식이 올바르지 않습니다.`)
  }
  const axesObj = rawAxes as Record<string, unknown>
  const cleanAxes = {} as SoundAxes
  for (const { key } of SOUND_AXES_LIST) {
    const val = axesObj[key]
    if (typeof val !== 'string' || !AXES_ALLOWED.get(key)!.includes(val)) {
      throw Error(`${pathLabel} 세부 조절 축(${key}) 값이 올바르지 않습니다.`)
    }
    cleanAxes[key] = val
  }
  const matched = matchSoundStyle(cleanAxes)
  if (style === CUSTOM_SOUND_STYLE) {
    if (matched !== CUSTOM_SOUND_STYLE) {
      throw Error(`${pathLabel} 세부 조절 축이 대표 사운드 형식(${matched})과 일치합니다.`)
    }
  } else if (matched !== style) {
    throw Error(`${pathLabel} 대표 사운드 형식과 세부 조절 축이 일치하지 않습니다.`)
  }
  const rawSymptoms = obj.symptoms
  if (!Array.isArray(rawSymptoms)) {
    throw Error(`${pathLabel} 피하고 싶은 증상 형식이 올바르지 않습니다.`)
  }
  const seen = new Set<string>()
  for (const item of rawSymptoms) {
    if (typeof item !== 'string' || !SYMPTOM_INDEX.has(item)) {
      throw Error(`${pathLabel} 피하고 싶은 증상 항목이 올바르지 않습니다.`)
    }
    if (seen.has(item)) {
      throw Error(`${pathLabel} 피하고 싶은 증상에 중복 항목이 있습니다.`)
    }
    seen.add(item)
  }
  const cleanSymptoms = [...rawSymptoms].sort((a, b) => SYMPTOM_INDEX.get(a)! - SYMPTOM_INDEX.get(b)!)
  const rawMemo = obj.memo
  if (typeof rawMemo !== 'string') {
    throw Error(`${pathLabel} 자유 메모 형식이 올바르지 않습니다.`)
  }
  const cleanMemo = normalizeMemo(rawMemo)
  if (unicodeLength(cleanMemo) > 200) {
    throw Error(`${pathLabel} 자유 메모는 200자 이하로 입력하세요.`)
  }
  return { style, axes: cleanAxes, symptoms: cleanSymptoms, memo: cleanMemo }
}

export function validateSoundGoal(raw: unknown): SoundGoal {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error('소리 목표에 현장과 온라인 설정이 모두 필요합니다.')
  }
  const obj = raw as Record<string, unknown>
  if (!Object.hasOwn(obj, 'hall') || !Object.hasOwn(obj, 'online')) {
    throw Error('소리 목표에 현장과 온라인 설정이 모두 필요합니다.')
  }
  return {
    hall: validatePathSoundGoal('현장', obj.hall),
    online: validatePathSoundGoal('온라인', obj.online),
  }
}

export function normalizeSoundGoalForLoad(raw: unknown): SoundGoal {
  if (raw === undefined) return defaultSoundGoal()
  return validateSoundGoal(raw)
}

export type SoundContext = {
  onChange: () => void
  onSave: () => void
  onSaveAs: () => void
  onGoDevices: () => void
}

export type SoundApi = {
  readSoundGoal: () => SoundGoal
  applySoundGoal: (goal: SoundGoal) => void
  resetSoundGoal: () => void
  getDashboardSummary: () => string
  setStatusMessage: (text: string, opts?: { showGoDevices?: boolean; tone?: 'ok' | 'err' | 'warn' | 'neutral' }) => void
  clearStatusMessage: () => void
}

const PATH_META: ReadonlyArray<{
  key: SoundPathKey
  eyebrow: string
  title: string
  placeholder: string
}> = [
  {
    key: 'hall',
    eyebrow: '현장 (객석)',
    title: '현장 소리 목표',
    placeholder: '예: 후렴에서 리드 보컬이 크게 부를 때 부드럽게 들렸으면',
  },
  {
    key: 'online',
    eyebrow: '온라인 (방송)',
    title: '온라인 소리 목표',
    placeholder: '예: 음원 감상하듯 자연스럽고 공간감이 느껴지게',
  },
]

export function initSound(ctx: SoundContext): SoundApi {
  const grid = document.getElementById('sound-grid')!
  const statusEl = document.getElementById('sound-note')!
  const goDevicesBtn = document.getElementById('sound-go-devices') as HTMLButtonElement
  const saveBtn = document.getElementById('sound-save') as HTMLButtonElement
  const saveAsBtn = document.getElementById('sound-save-as') as HTMLButtonElement

  const state: SoundGoal = defaultSoundGoal()

  const pathEls = {} as Record<
    SoundPathKey,
    {
      styleBtns: Map<string, HTMLButtonElement>
      axisBtns: Map<string, HTMLButtonElement>
      symptomBtns: Map<string, HTMLButtonElement>
      memo: HTMLTextAreaElement
      counter: HTMLElement
    }
  >

  for (const meta of PATH_META) {
    const card = document.createElement('article')
    card.className = 'card sound-card'
    card.dataset.soundPath = meta.key
    card.setAttribute('aria-label', meta.title)

    const styleBtns = new Map<string, HTMLButtonElement>()
    const axisBtns = new Map<string, HTMLButtonElement>()
    const symptomBtns = new Map<string, HTMLButtonElement>()

    const head = document.createElement('div')
    head.className = 'sound-card-head'
    head.innerHTML = `<span class="panel-eyebrow">${meta.eyebrow}</span><h2>${meta.title}</h2>`
    card.append(head)

    // 1. 대표 사운드 형식 (5종 + 읽기 전용 직접 설정 배지)
    const styleGroup = document.createElement('fieldset')
    styleGroup.className = 'sound-group'
    styleGroup.innerHTML = '<legend>대표 사운드 형식</legend><div class="sound-styles"></div>'
    const stylesWrap = styleGroup.querySelector('.sound-styles')!
    for (const styleName of [...SOUND_STYLE_NAMES, CUSTOM_SOUND_STYLE]) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = styleName === CUSTOM_SOUND_STYLE ? 'sound-style-btn sound-style-custom' : 'sound-style-btn'
      btn.dataset.path = meta.key
      btn.dataset.style = styleName
      btn.textContent = styleName
      btn.setAttribute('aria-pressed', 'false')
      if (styleName === CUSTOM_SOUND_STYLE) {
        btn.disabled = true
        btn.setAttribute('aria-disabled', 'true')
      } else {
        btn.onclick = () => {
          state[meta.key].style = styleName
          state[meta.key].axes = { ...SOUND_STYLES[styleName] }
          renderPath(meta.key)
          ctx.onChange()
        }
      }
      stylesWrap.append(btn)
      styleBtns.set(styleName, btn)
    }
    card.append(styleGroup)

    // 2. 세부 조절 축 (4축 · 각 3단계)
    const axesGroup = document.createElement('div')
    axesGroup.className = 'sound-axes'
    for (const axis of SOUND_AXES_LIST) {
      const fs = document.createElement('fieldset')
      fs.className = 'sound-group axis-group'
      fs.innerHTML = `<legend>${axis.label}</legend><div class="axis-options"></div>`
      const optsWrap = fs.querySelector('.axis-options')!
      for (const opt of axis.options) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'axis-btn'
        btn.dataset.path = meta.key
        btn.dataset.axis = axis.key
        btn.dataset.value = opt
        btn.textContent = opt
        btn.setAttribute('aria-pressed', 'false')
        btn.onclick = () => {
          state[meta.key].axes[axis.key] = opt
          state[meta.key].style = matchSoundStyle(state[meta.key].axes)
          renderPath(meta.key)
          ctx.onChange()
        }
        optsWrap.append(btn)
        axisBtns.set(`${axis.key}:${opt}`, btn)
      }
      axesGroup.append(fs)
    }
    card.append(axesGroup)

    // 3. 피하고 싶은 증상 (7종 복수 선택)
    const symptomGroup = document.createElement('fieldset')
    symptomGroup.className = 'sound-group'
    symptomGroup.innerHTML = '<legend>피하고 싶은 증상 (복수 선택)</legend><div class="symptom-list"></div>'
    const sympWrap = symptomGroup.querySelector('.symptom-list')!
    for (const symptom of SOUND_SYMPTOMS) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'symptom-btn'
      btn.dataset.path = meta.key
      btn.dataset.symptom = symptom
      btn.textContent = symptom
      btn.setAttribute('aria-pressed', 'false')
      btn.onclick = () => {
        const list = state[meta.key].symptoms
        const idx = list.indexOf(symptom)
        if (idx >= 0) list.splice(idx, 1)
        else list.push(symptom)
        list.sort((a, b) => SYMPTOM_INDEX.get(a)! - SYMPTOM_INDEX.get(b)!)
        renderPath(meta.key)
        ctx.onChange()
      }
      sympWrap.append(btn)
      symptomBtns.set(symptom, btn)
    }
    card.append(symptomGroup)

    // 4. 자유 메모 (선택 · 유니코드 코드 포인트 200자)
    const memoWrap = document.createElement('div')
    memoWrap.className = 'sound-group memo-group'
    const memoId = `sound-memo-${meta.key}`
    const countId = `sound-memo-count-${meta.key}`
    memoWrap.innerHTML = `
      <div class="memo-head">
        <label for="${memoId}">자유 메모 (선택)</label>
        <span id="${countId}" class="memo-counter num" aria-live="polite">0 / 200</span>
      </div>
      <textarea id="${memoId}" class="sound-memo" rows="3" placeholder="${meta.placeholder}"></textarea>
    `
    const memo = memoWrap.querySelector<HTMLTextAreaElement>('textarea')!
    const counter = memoWrap.querySelector<HTMLElement>('.memo-counter')!
    memo.oninput = () => {
      state[meta.key].memo = normalizeMemo(memo.value)
      renderMemoCounter(meta.key)
      ctx.onChange()
    }
    card.append(memoWrap)

    grid.append(card)
    pathEls[meta.key] = { styleBtns, axisBtns, symptomBtns, memo, counter }
  }

  function renderMemoCounter(key: SoundPathKey) {
    const { memo, counter } = pathEls[key]
    const count = unicodeLength(normalizeMemo(memo.value))
    counter.textContent = `${count} / 200`
    const over = count > 200
    counter.classList.toggle('over', over)
    if (over) memo.setAttribute('aria-invalid', 'true')
    else memo.removeAttribute('aria-invalid')
  }

  function renderPath(key: SoundPathKey) {
    const goal = state[key]
    const els = pathEls[key]
    for (const [name, btn] of els.styleBtns) {
      btn.setAttribute('aria-pressed', String(goal.style === name))
    }
    for (const { key: axisKey, options } of SOUND_AXES_LIST) {
      for (const opt of options) {
        els.axisBtns.get(`${axisKey}:${opt}`)!.setAttribute('aria-pressed', String(goal.axes[axisKey] === opt))
      }
    }
    const sympSet = new Set(goal.symptoms)
    for (const [symptom, btn] of els.symptomBtns) {
      btn.setAttribute('aria-pressed', String(sympSet.has(symptom)))
    }
    renderMemoCounter(key)
  }

  function applySoundGoal(goal: SoundGoal) {
    for (const key of ['hall', 'online'] as const) {
      const src = goal[key]
      const cleanAxes: SoundAxes = {
        tone: src.axes.tone,
        space: src.axes.space,
        balance: src.axes.balance,
        dynamics: src.axes.dynamics,
      }
      state[key] = {
        style: matchSoundStyle(cleanAxes),
        axes: cleanAxes,
        symptoms: [...src.symptoms].sort((a, b) => SYMPTOM_INDEX.get(a)! - SYMPTOM_INDEX.get(b)!),
        memo: normalizeMemo(src.memo),
      }
      pathEls[key].memo.value = state[key].memo
      renderPath(key)
    }
  }

  function readSoundGoal(): SoundGoal {
    const readPath = (key: SoundPathKey): PathSoundGoal => {
      const axes: SoundAxes = { ...state[key].axes }
      return {
        style: matchSoundStyle(axes),
        axes,
        symptoms: [...state[key].symptoms].sort((a, b) => SYMPTOM_INDEX.get(a)! - SYMPTOM_INDEX.get(b)!),
        memo: normalizeMemo(pathEls[key].memo.value),
      }
    }
    return { hall: readPath('hall'), online: readPath('online') }
  }

  function setStatusMessage(
    text: string,
    opts?: { showGoDevices?: boolean; tone?: 'ok' | 'err' | 'warn' | 'neutral' },
  ) {
    statusEl.textContent = text
    statusEl.className = opts?.tone && opts.tone !== 'neutral' ? `sound-status-${opts.tone}` : ''
    goDevicesBtn.hidden = !opts?.showGoDevices
  }

  saveBtn.onclick = () => ctx.onSave()
  saveAsBtn.onclick = () => ctx.onSaveAs()
  goDevicesBtn.onclick = () => ctx.onGoDevices()

  applySoundGoal(defaultSoundGoal())

  return {
    readSoundGoal,
    applySoundGoal,
    resetSoundGoal: () => applySoundGoal(defaultSoundGoal()),
    getDashboardSummary: () => `현장 ${state.hall.style} · 온라인 ${state.online.style}`,
    setStatusMessage,
    clearStatusMessage: () => setStatusMessage(''),
  }
}
