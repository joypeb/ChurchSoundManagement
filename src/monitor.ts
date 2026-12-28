import { newId } from './store.js'
import type { InputsApi } from './inputs.js'
import type { EditorApi } from './editor.js'

type Level = number | '−∞' | null
type Audio = {
  status: string
  rate?: number
  calibration?: string
  readings?: { rms: Level; peak: Level; clips: number }[]
  lufs?: number | null
  bands?: Level[]
  spl?: Level[]
  wave?: number[][][]
  input?: Audio
  width?: number
  delayed?: boolean
  peaks?: boolean[]
  seq?: number
  drops?: number
  workerId?: number
}
type Snapshot = {
  x32: {
    status: string
    channels?: Level[]
    names?: string[]
    main?: Level[]
    detail?: Record<string, string>
    gr?: Level[]
    rta?: number[]
    rtaSource?: string
    routing?: string[]
    sends?: string[]
    matched?: boolean
    buses?: { number: number; level: Level; gr: Level[]; detail: Record<string, string> }[]
  }
  mic: Audio
  usb: Audio
}
const el = (id: string) => document.getElementById(id)!
const fmt = (v?: Level) => (typeof v === 'number' ? v.toFixed(1) : (v ?? '—'))
const signed = (v: number) => (v > 0 ? '+' : '') + fmt(v)
const detail = el('live-detail')
const line = (text: string) => {
  const p = document.createElement('p')
  p.textContent = text
  detail.append(p)
}
const centers = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000,
  2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
]

function plot(label: string, draw: (ctx: CanvasRenderingContext2D, width: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label)
  detail.append(canvas)
  const w = (canvas.width = Math.max(1, canvas.clientWidth))
  canvas.height = 144
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--accent')
  draw(ctx, w)
}

function audio(data: Audio, mic: boolean) {
  if (!data.readings) return
  line(data.rate + ' Hz')
  data.readings.forEach(({ rms, peak, clips }, i) =>
    line(
      (mic ? '' : i ? 'R · ' : 'L · ') +
        'RMS ' +
        fmt(rms) +
        ' · Peak ' +
        fmt(peak) +
        ' dBFS · 클리핑 ' +
        clips +
        '회',
    ),
  )
  if (data.readings.length === 2) {
    const [l, r] = data.readings.map((x) => x.rms)
    line(
      typeof l === 'number' && typeof r === 'number'
        ? '좌우 차이 ' + signed(l - r) + ' dB'
        : l === r
          ? '양쪽 무음'
          : l === '−∞'
            ? '왼쪽 무음'
            : '오른쪽 무음',
    )
    line(
      data.lufs == null
        ? '통합 음량 산출 전'
        : fmt(data.lufs) + ' LUFS · −14 LUFS 대비 ' + signed(data.lufs + 14) + ' LU',
    )
    if (data.wave)
      plot('방송 PC 좌우 파형 요약', (ctx, w) =>
        data.wave!.forEach((ch, i) =>
          ch.forEach(([lo, hi], j) =>
            ctx.fillRect(
              (j * w) / ch.length,
              36 + i * 72 - hi * 34,
              w / ch.length,
              Math.max(1, (hi - lo) * 34),
            ),
          ),
        ),
      )
  }
  if (data.spl) {
    const [a, c, p] = data.spl
    line(fmt(a) + ' dBA · ' + fmt(c) + ' dBC · Peak ' + fmt(p) + ' dB SPL')
    if (typeof a === 'number' && typeof c === 'number') line('저역 비중 ' + fmt(c - a) + ' dB')
  }
  const bands = data.bands
  if (!bands) return
  const peaks =
    data.peaks ??
    bands.map(
      (v, i) =>
        mic &&
        typeof v === 'number' &&
        v >= -60 &&
        i > 0 &&
        i < bands.length - 1 &&
        [bands[i - 1], bands[i + 1]].every((n) => n === '−∞' || (typeof n === 'number' && v - n >= 6)),
    )
  line('1/3 옥타브 RTA · 20 Hz – 20 kHz')
  plot('주파수별 수준', (ctx, w) => {
    const color = ctx.fillStyle
    bands.forEach((v, i) => {
      ctx.fillStyle = peaks[i] ? '#ff9f0a' : color
      const h = typeof v === 'number' ? Math.max(0, Math.min(144, (v + 90) * 1.6)) : 0
      ctx.fillRect((i * w) / 31, 144 - h, w / 31 - 1, h)
    })
  })
  if (peaks.some(Boolean)) line('공진 후보 · ' + centers.filter((_, i) => peaks[i]).join(', ') + ' Hz')
}

function desk(data: Snapshot['x32'], channel: number) {
  const nodes = data.detail ?? {}
  line('음소거(OFF) · 페이더 · 팬 · Main LR · Mono/Center  ' + (nodes.mix ?? '확인 불가'))
  if (channel) {
    line('HA Gain · +48V  ' + (nodes.headamp ?? '확인 불가'))
    line('HPF  ' + (nodes.preamp ?? '확인 불가'))
  }
  line('인서트  ' + (nodes.insert ?? '확인 불가'))
  line('컴프레서 · 활성 · 임계값 · 비율 · 어택 · 릴리스 · 출력 게인  ' + (nodes.dyn ?? '확인 불가'))
  line('GR  ' + (data.gr?.map(fmt).join(' / ') || '확인 불가'))
  line('EQ  ' + (nodes.eq ?? '확인 불가'))
  const points: number[][] = []
  for (let i = 1; i <= (channel ? 4 : 6); i++) {
    const value = nodes['eq/' + i]
    if (!value) continue
    const [kind, f, gain, q] = value.split(/\s+/)
    if (!q) continue
    const hz = Number(f.replace(/k/i, f.includes('.') ? '' : '.')) * (/k/i.test(f) ? 1000 : 1)
    if (!Number.isFinite(hz) || !Number.isFinite(+gain) || !Number.isFinite(+q)) continue
    line(i + ' · ' + kind + ' · ' + hz + ' Hz · ' + gain + ' dB · Q ' + q)
    if (hz >= 20 && hz <= 20000 && Number.isFinite(+gain)) points.push([hz, +gain])
  }
  if (points.length)
    plot('EQ 중심 주파수와 게인', (ctx, w) => {
      const x = (f: number) => 18 + ((w - 36) * Math.log10(f / 20)) / 3
      ctx.textAlign = 'center'
      for (const f of [20, 200, 2000, 20000]) {
        ctx.fillText(String(f), x(f), 139)
        ctx.fillRect(x(f), 4, 1, 118)
      }
      for (const [f, g] of points) {
        ctx.beginPath()
        ctx.arc(x(f), 63 - g * 3, 5, 0, Math.PI * 2)
        ctx.fill()
      }
    })
  if (channel) {
    line('전송 · 활성 · 전송량 · 팬 · 탭 포인트')
    data.sends?.forEach(line)
  }
}

export function initMonitor(inputs: InputsApi, editor: EditorApi, expired: () => void) {
  let identity = '',
    view = '',
    selected = 0,
    selectGen = 0,
    calGen = 0,
    calBusy = false,
    calError = '',
    timer = 0,
    retry = false
  let request: AbortController | undefined
  let latest: Snapshot | undefined
  let local = false
  let settings = inputs.readSettings()
  const file = el('cal-file') as HTMLInputElement
  const offset = el('cal-offset') as HTMLInputElement
  const setCalRef = (value?: number | null) => {
    const ref = el('cal-ref')
    ref.hidden = typeof value !== 'number'
    ref.textContent = typeof value === 'number' ? '직전 검증 기준 오프셋 K 참고: ' + value + ' dB' : ''
  }
  type KindStat = { workerId: number; lastSeq: number; updates: number; lastAt: number; maxGapMs: number; drops: number; resets: number; splMissing: number }
  const freshStat = (now: number): KindStat => ({ workerId: 0, lastSeq: 0, updates: 0, lastAt: now, maxGapMs: 0, drops: 0, resets: 0, splMissing: 0 })
  let metricsStarted = performance.now()
  let stats = { usb: freshStat(metricsStarted), mic: freshStat(metricsStarted) }
  const resetMetrics = (preserveBaseline = false) => {
    const now = performance.now()
    metricsStarted = now
    if (preserveBaseline) {
      for (const kind of ['usb', 'mic'] as const) {
        const prev = stats[kind]
        stats[kind] = { ...freshStat(now), workerId: prev.workerId, lastSeq: prev.lastSeq, drops: prev.drops }
      }
    } else {
      stats = { usb: freshStat(now), mic: freshStat(now) }
    }
  }
  const validSpl = (spl?: Level[]) =>
    Array.isArray(spl) && spl.length === 3 && spl.every((v) => v === '−∞' || (typeof v === 'number' && Number.isFinite(v)))
  const recordMetrics = (data: Snapshot) => {
    const now = performance.now()
    for (const kind of ['usb', 'mic'] as const) {
      const item = data[kind]
      const s = stats[kind]
      if (typeof item.workerId === 'number' && item.workerId > 0) {
        if (s.workerId && item.workerId !== s.workerId) {
          s.resets++
          s.lastSeq = 0
        }
        s.workerId = item.workerId
      }
      if (typeof item.drops === 'number') s.drops = Math.max(s.drops, item.drops)
      const hasLevel = item.status === '수신 중' && Array.isArray(item.readings) && item.readings.length > 0
      if (kind === 'mic' && hasLevel && !validSpl(item.spl)) s.splMissing++
      if (hasLevel && typeof item.seq === 'number' && item.seq > s.lastSeq) {
        s.maxGapMs = Math.max(s.maxGapMs, now - s.lastAt)
        s.lastAt = now
        s.lastSeq = item.seq
        s.updates++
      }
    }
  }
  ;(window as unknown as { monitorMetrics?: (reset?: boolean) => unknown }).monitorMetrics = (reset = false) => {
    if (reset) resetMetrics(true)
    const now = performance.now()
    const summary = (s: KindStat) => ({
      workerId: s.workerId,
      updates: s.updates,
      maxGapMs: Math.round(Math.max(s.maxGapMs, now - s.lastAt)),
      lastSeq: s.lastSeq,
      drops: s.drops,
      resets: s.resets,
      splMissing: s.splMissing,
    })
    return { elapsedMs: Math.round(now - metricsStarted), usb: summary(stats.usb), mic: summary(stats.mic) }
  }

  function render(failure = '') {
    const x = latest?.x32
    const items = [
      { id: 0, title: 'X32 현장', sub: 'Main LR', value: x?.main?.[0] },
      { id: -1, title: 'USB 방송', sub: '방송 PC', value: latest?.usb.readings?.[0].rms },
      { id: -2, title: 'UMIK-1 객석', sub: '단일 지점', value: latest?.mic.readings?.[0].rms },
    ]
    settings.channels.forEach((ch, i) => {
      if (ch.role === '미할당' || (ch.role === '기타 입력' && !ch.custom.trim())) return
      const id = 'CH ' + String(i + 1).padStart(2, '0')
      const name = x?.names?.[i]?.trim()
      items.push({
        id: i + 1,
        title: name || id,
        sub: (name ? id + ' · ' : '') + (ch.role === '기타 입력' ? ch.custom : ch.role),
        value: x?.channels?.[i],
      })
    })
    if (!items.some((item) => item.id === selected)) {
      selected = 0
      selectGen++
    }
    const channels = el('live-channels')
    if (items.length === 3) channels.textContent = '장비 체크에서 입력 채널에 역할을 지정하세요.'
    else if (channels.children.length !== items.length-3 || items.some(({id})=>id>0 && !document.getElementById('signal-'+id))) channels.replaceChildren()
    for (const { id, title, sub, value } of items) {
      const button = document.querySelector<HTMLButtonElement>('#signal-'+id) ?? document.createElement('button')
      button.id = 'signal-' + id
      button.className = 'live-meter'
      button.setAttribute('aria-pressed', String(selected === id))
      button.innerHTML = '<strong></strong><output></output><small></small>'
      button.children[0].textContent = title
      button.children[1].textContent = value == null ? '—' : fmt(value) + ' dB'
      button.children[2].textContent = sub
      if (value != null) {
        const meter = document.createElement('meter')
        meter.min = -60
        meter.max = 6
        meter.value = typeof value === 'number' ? value : -60
        meter.setAttribute('aria-label', title)
        button.append(meter)
      }
      button.onclick = () => {
        if (selected === id) return
        selected = id
        selectGen++
        if (latest) {
          latest.x32.detail = {}
          latest.x32.gr = latest.x32.sends = []
          delete latest.usb.input
        }
        render()
      }
      if (!button.isConnected) el(id > 0 ? 'live-channels' : 'live-signals').append(button)
      if (selected === id) el('detail-title').textContent = title
    }
    el('signal-status').textContent = latest
      ? 'X32 ' + x!.status + ' · USB 방송 입력 ' + latest.usb.status + ' · UMIK-1 ' + latest.mic.status
      : failure || (view ? '수집 확인 중' : '인증 필요 · 방송 PC에서 예배음향 시작을 다시 실행하세요.')
    el('live-routing').innerText = x?.routing?.join('\n') || 'Main LR · 방송 버스 · 무대 모니터 · FX 미감지'
    detail.replaceChildren()
    el('calibration').hidden = selected !== -2 || !local
    if (!calError)
      el('cal-message').textContent = latest ? (latest.mic.spl ? '보정 적용' : (latest.mic.calibration ?? '')) : ''
    if (selected >= 0) {
      desk(x ?? { status: '' }, selected)
      if (selected) {
        if (latest?.usb.input) {
          line('개별 원음')
          audio(latest.usb.input, false)
        } else
          line(
            latest?.usb.delayed
              ? '개별 원음 분석 지연'
              : latest?.usb.width === 2 ||
                  ([settings.usb.left, settings.usb.right].includes(selected) && x?.matched)
                ? '방송 입력 · 개별 원음 제외'
                : '개별 원음 · CARD 라우팅 확인 불가',
          )
      }
    } else if (selected === -1) {
      line(settings.usb.device + ' · L ' + settings.usb.left + ' / R ' + settings.usb.right)
      if (latest?.usb.readings) audio(latest.usb, false)
      else line('정밀 LUFS · 클리핑 · PC 파형은 X-USB 연결 필요')
      if (!x?.buses?.length) line('방송 버스 미감지')
      else {
        if (!latest?.usb.readings) line('OSC 대체 모드')
        if (!x.matched) line('설정 불일치 또는 CARD 확인 불가 · PC 입력과 방송 버스 분리 표시')
        const [l, r] = x.buses.map((b) => b.level)
        if (typeof l === 'number' && typeof r === 'number')
          line('방송 버스 좌우 차이 ' + signed(l - r) + ' dB')
        else if (l === '−∞' || r === '−∞') line(l === r ? '양쪽 무음' : l === '−∞' ? '왼쪽 무음' : '오른쪽 무음')
        for (const bus of x.buses) {
          line('Bus ' + bus.number + ' · ' + fmt(bus.level) + ' dB')
          desk({ ...bus, status: '' }, 0)
        }
      }
      if (!latest?.usb.readings) {
        line('내장 RTA는 단일 소스 · ' + (x?.rtaSource ?? '출처 미확인'))
        if (x?.rta?.length)
          plot('X32 내장 RTA', (ctx, w) =>
            x.rta!.forEach((v, i) => {
              const h = ((128 + v) * 144) / 128
              ctx.fillRect((i * w) / 100, 144 - h, w / 100, h)
            }),
          )
      }
      line('방송 PC 측정값과 최종 YouTube 송출 결과는 다를 수 있습니다.')
    } else {
      const positions = editor.micPositions()
      line(
        !positions.length
          ? '위치 미지정'
          : positions.length > 1
            ? '복수 위치'
            : '좌상단 기준 중심 (' + positions[0].x + ', ' + positions[0].y + ') m · 단일 지점 측정',
      )
      if (latest) audio(latest.mic, true)
      line(latest?.mic.spl ? '보정 적용' : (latest?.mic.calibration ?? '미적용') + ' · 상대 측정')
      line('방송 PC 입력 볼륨(macOS·Windows) 변경 시 마이크와 기준을 재확인하세요.')
      line(
        'USB 시리얼 ‘1’만으로 본체를 구분할 수 없습니다. 방송 PC에서 본체에 맞는 .txt 파일을 등록하고 검증한 입력 볼륨을 유지하세요.',
      )
    }
  }

  async function poll() {
    const current = (request = new AbortController())
    const selGen = selectGen
    const channel = Math.max(selected, 0)
    const timeout = window.setTimeout(() => current.abort(), 3000)
    try {
      const { x32, usb, mic } = settings
      const body = JSON.stringify({ view, ip: x32.ip, usb, mic, channel, retry })
      retry = false
      const response = await fetch('/api/monitor', { method: 'POST', body, signal: current.signal })
      if (current !== request) return
      if (response.status === 401) return expired()
      if (!response.ok) throw Error()
      const data = await response.json()
      if (current !== request || selGen !== selectGen) return
      latest = data
      render()
      recordMetrics(data)
    } catch {
      if (current === request) {
        latest = undefined
        render('연동 프로그램 연결 실패 · 수집 재시도')
      }
    } finally {
      clearTimeout(timeout)
      if (current === request && view) timer = window.setTimeout(poll, 250)
    }
  }

  function stop() {
    clearTimeout(timer)
    request?.abort()
    request = undefined
    calGen++
    calBusy = false
    calError = ''
    if (view)
      void fetch('/api/monitor', {
        method: 'POST',
        body: JSON.stringify({ view, stop: true }),
        keepalive: true,
      }).catch(() => {})
    view = identity = ''
    latest = undefined
    resetMetrics()
  }
  window.addEventListener('pagehide', stop)
  window.addEventListener('resize', () => {
    if (identity && latest) render()
  })
  el('live-retry').onclick = () => {
    retry = true
  }
  for (const action of ['register', 'apply', 'remove']) {
    el('cal-' + action).onclick = async () => {
      if (calBusy) return
      const current = view
      const startGen = calGen
      const device = settings.mic.device
      let myCal = 0
      let locked = false
      try {
        const f = file.files?.[0]
        if (action === 'register' && !f) throw Error('보정 파일을 선택하세요.')
        if (action === 'register' && f!.size > 262144) throw Error('보정 파일 용량 초과 (256 KiB)')
        if (!local) return
        calBusy = locked = true
        let content = ''
        if (action === 'register') {
          for (const b of new Uint8Array(await f!.arrayBuffer())) content += String.fromCharCode(b)
        }
        if (view !== current || calGen !== startGen || !local) return
        myCal = ++calGen
        const response = await fetch('/api/calibration', {
          method: 'POST',
          body: JSON.stringify({
            action,
            device,
            name: f?.name,
            content: btoa(content),
            offset: offset.valueAsNumber,
          }),
        })
        if (current !== view || myCal !== calGen) return
        if (response.status === 401) return expired()
        const data = await response.json()
        if (view !== current || myCal !== calGen) return
        if (!response.ok) throw Error(data.error)
        calError = ''
        el('cal-name').textContent = data.name ?? '미등록'
        setCalRef(data.offset)
        el('cal-message').textContent = action === 'apply' ? '보정 적용' : '미적용'
        offset.value = file.value = ''
      } catch (e) {
        if (view === current && (myCal ? myCal === calGen : calGen === startGen)) {
          calError = e instanceof Error ? e.message : '저장 실패'
          el('cal-message').textContent = calError
        }
      } finally {
        if (locked && view === current && (myCal ? myCal === calGen : calGen === startGen)) calBusy = false
      }
    }
  }
  return (active: boolean, role: string | null, generation: number) => {
    if (!active) {
      selected = 0
      selectGen++
      return stop()
    }
    const next = inputs.readSettings()
    const key = JSON.stringify([generation, role, inputs.getCurrentProfileId(), next])
    if (key === identity) return
    stop()
    identity = key
    local = role === 'local'
    settings = next
    offset.value = file.value = ''
    el('cal-name').textContent = el('cal-message').textContent = ''
    setCalRef(null)
    if (role) {
      const started = view = newId('monitor')
      const myCal = ++calGen
      resetMetrics()
      if (local)
        void fetch('/api/calibration?detail=1')
          .then(async (r) => {
            const data = await r.json()
            if (view === started && myCal === calGen) {
              const item = data[next.mic.device]
              const name = typeof item === 'string' ? item : item?.name
              const savedOffset = typeof item === 'object' ? item?.offset : null
              el('cal-name').textContent = r.ok ? (name ?? '미등록') : data.error
              setCalRef(r.ok ? savedOffset : null)
            }
          })
          .catch(() => {})
      void poll()
    }
    render()
  }
}
