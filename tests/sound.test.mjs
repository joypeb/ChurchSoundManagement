import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

function sampleSettings(ip = '192.168.0.2') {
  return {
    x32: { ip },
    usb: { device: 'USB', left: 1, right: 2 },
    mic: { device: 'UMIK' },
    channels: Array.from({ length: 32 }, (_, i) => ({
      name: i === 0 ? '리드' : '',
      role: i === 0 ? '리드 보컬' : '미할당',
      custom: '',
    })),
  }
}

function defaultSoundGoal() {
  return {
    hall: {
      style: '예배 균형형',
      axes: { tone: '균형', space: '자연스럽게', balance: '보컬 중심', dynamics: '자연스럽게' },
      symptoms: [],
      memo: '',
    },
    online: {
      style: '예배 균형형',
      axes: { tone: '균형', space: '자연스럽게', balance: '보컬 중심', dynamics: '자연스럽게' },
      symptoms: [],
      memo: '',
    },
  }
}

async function createApp(t, initialStore, opts = {}) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: opts.viewport ?? { width: 1280, height: 800 },
    hasTouch: opts.tablet ?? false,
  })
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  t.after(() => assert.deepEqual(pageErrors, []))
  page.setDefaultTimeout(5000)

  let store = structuredClone(
    initialStore ?? { rooms: {}, profiles: {}, state: { lastRoomId: null, lastProfileId: null } },
  )
  const calls = []
  const hooks = {
    session: 'session' in opts ? opts.session : 'local',
    failProfileSave: false,
    storeHandler: null,
    profilePutHandler: null,
  }

  await page.route('http://localhost/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (!path.startsWith('/api/')) {
      const target = path === '/' || path === '/inputs.html' ? '/index.html' : path
      return route.fulfill({ path: fileURLToPath(new URL('..' + target, import.meta.url)) })
    }
    if (path === '/api/session') return route.fulfill({ json: hooks.session })
    if (!hooks.session) return route.fulfill({ status: 401, json: { error: '인증 필요' } })
    calls.push({ method: req.method(), path })

    if (path === '/api/store' && req.method() === 'GET') {
      if (hooks.storeHandler) return hooks.storeHandler(route, store)
      return route.fulfill({ json: store })
    }
    if (path.startsWith('/api/store/profiles/') && req.method() === 'PUT') {
      if (hooks.profilePutHandler) return hooks.profilePutHandler(route, store, req)
      if (hooks.failProfileSave) {
        hooks.failProfileSave = false
        return route.fulfill({ status: 500, json: { error: '프로필 저장 실패' } })
      }
      const id = decodeURIComponent(path.slice('/api/store/profiles/'.length))
      const body = req.postDataJSON()
      if (!body.soundGoal) return route.fulfill({ status: 400, json: { error: '소리 목표를 입력하세요.' } })
      store.profiles[id] = {
        id,
        name: body.name.trim(),
        roomId: body.roomId ?? null,
        settings: body.settings,
        soundGoal: body.soundGoal,
      }
      if (body.select !== false) store.state.lastProfileId = id
      return route.fulfill({ json: store })
    }
    if (path.startsWith('/api/store/rooms/') && req.method() === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/store/rooms/'.length))
      delete store.rooms[id]
      for (const p of Object.values(store.profiles)) {
        if (p.roomId === id) p.roomId = null
      }
      if (store.state.lastRoomId === id) store.state.lastRoomId = null
      return route.fulfill({ json: store })
    }
    if (path.startsWith('/api/store/profiles/') && req.method() === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/store/profiles/'.length))
      delete store.profiles[id]
      if (store.state.lastProfileId === id) store.state.lastProfileId = null
      return route.fulfill({ json: store })
    }
    if (path === '/api/store/state' && req.method() === 'PUT') {
      Object.assign(store.state, req.postDataJSON())
      return route.fulfill({ json: store })
    }
    if (path === '/api/devices') return route.fulfill({ body: JSON.stringify({ USB: 2, UMIK: 1 }) + '\n' })
    if (path === '/api/x32') return route.fulfill({ body: '"연결됨"\n' + JSON.stringify([-6]) + '\n' })
    if (path === '/api/usb') return route.fulfill({ body: '"수신 중"\n' })
    if (path === '/api/mic') return route.fulfill({ body: '"수신 중"\n' })
    return route.fulfill({ status: 404 })
  })

  await page.goto('http://localhost/')
  if (hooks.session) {
    await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  } else {
    await page.locator('#auth').filter({ hasText: /인증 필요/ }).waitFor()
  }
  return { page, calls, hooks, getStore: () => store, setStore: (s) => (store = s) }
}

async function fillValidDevices(page) {
  await page.click('#step-nav [data-step="devices"]')
  await page.fill('#x32', '192.168.0.2')
  await page.selectOption('#usb', 'USB')
  await page.selectOption('#mic', 'UMIK')
}

test('SPEC-005-AC1 SPEC-005-AC2 SPEC-005-AC3 SPEC-005-AC4 SPEC-005-AC5 SPEC-005-AC6 SPEC-005-AC7 SPEC-005-AC8 SPEC-005-AC9 SPEC-005-AC10 SPEC-005-AC44 SPEC-005-AC45 현장·온라인 독립 편집, 5종 형식·4축 양방향 동기화, 증상 순서·메모 카운터', async (t) => {
  const { page } = await createApp(t)
  await page.click('#step-nav [data-step="sound"]')

  // AC1, AC2: 두 음향 경로 편집 영역과 상단 요약
  assert.equal(await page.locator('#step-sound [data-sound-path="hall"]').count(), 1)
  assert.equal(await page.locator('#step-sound [data-sound-path="online"]').count(), 1)
  assert.match(await page.locator('#ctx-btn [data-summary="room"]').innerText(), /본당/)
  assert.equal(await page.locator('#ctx-btn [data-summary="profile"]').innerText(), '미선택')
  assert.match(await page.locator('#cc-btn').innerText(), /연결 0\/3/)

  // AC3, AC45: 미선택 시 기본값 예배 균형형, 직접 설정은 직접 선택 차단
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.equal(await page.getAttribute('[data-path="online"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.ok(await page.isDisabled('[data-path="hall"][data-style="직접 설정"]'))
  assert.ok(await page.isDisabled('[data-path="online"][data-style="직접 설정"]'))

  // AC6, AC9, AC44: 증상·메모 입력 후 형식 변경해도 증상·메모 유지, 증상은 표준 순서 정규화
  await page.click('[data-path="hall"][data-symptom="음량 편차가 커서 듣기 불편함"]')
  await page.click('[data-path="hall"][data-symptom="큰 소리에서 무전기처럼 들림"]')
  await page.click('[data-path="online"][data-symptom="소리가 건조하고 뻣뻣함"]')
  await page.fill('#sound-memo-hall', '  🎵 보컬 부드럽게\r\n\r\n후렴 주의  ')
  assert.equal(await page.innerText('#sound-memo-count-hall'), '16 / 200')

  // AC4, AC5: 현장에서 5종 형식 모두 선택 시 표의 4축 일치 & 온라인은 불변
  const expectedStyles = [
    ['따뜻하고 부드러운 소리', { tone: '따뜻하게', space: '자연스럽게', balance: '보컬 중심', dynamics: '일정·안정적' }],
    ['선명하고 또렷한 소리', { tone: '선명하게', space: '깔끔·건조', balance: '보컬 중심', dynamics: '일정·안정적' }],
    ['음원·라이브 워십형', { tone: '균형', space: '넓고 풍성하게', balance: '보컬·악기 조화', dynamics: '일정·안정적' }],
    ['어쿠스틱·잔잔한 예배형', { tone: '따뜻하게', space: '자연스럽게', balance: '보컬·악기 조화', dynamics: '강약 살리기' }],
    ['예배 균형형', { tone: '균형', space: '자연스럽게', balance: '보컬 중심', dynamics: '자연스럽게' }],
  ]
  for (const [styleName, axes] of expectedStyles) {
    await page.click(`[data-path="hall"][data-style="${styleName}"]`)
    assert.equal(await page.getAttribute(`[data-path="hall"][data-style="${styleName}"]`, 'aria-pressed'), 'true')
    for (const [k, v] of Object.entries(axes)) {
      assert.equal(await page.getAttribute(`[data-path="hall"][data-axis="${k}"][data-value="${v}"]`, 'aria-pressed'), 'true')
    }
    assert.equal(await page.getAttribute('[data-path="online"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  }
  // AC6, AC9: 증상·메모 유지 및 온라인 독립성
  assert.equal(await page.getAttribute('[data-path="hall"][data-symptom="큰 소리에서 무전기처럼 들림"]', 'aria-pressed'), 'true')
  assert.equal(await page.getAttribute('[data-path="hall"][data-symptom="음량 편차가 커서 듣기 불편함"]', 'aria-pressed'), 'true')
  assert.equal(await page.getAttribute('[data-path="hall"][data-symptom="소리가 건조하고 뻣뻣함"]', 'aria-pressed'), 'false')
  assert.equal(await page.getAttribute('[data-path="online"][data-symptom="소리가 건조하고 뻣뻣함"]', 'aria-pressed'), 'true')
  assert.equal(await page.inputValue('#sound-memo-hall'), '  🎵 보컬 부드럽게\n\n후렴 주의  ')

  // AC7, AC8: 축 수정 → 직접 설정 자동 표시, 원래 조합 복귀 → 대표 사운드 형식 복귀
  await page.click('[data-path="hall"][data-axis="balance"][data-value="밴드 에너지"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="직접 설정"]', 'aria-pressed'), 'true')
  assert.ok(await page.isDisabled('[data-path="hall"][data-style="직접 설정"]'))
  await page.click('[data-path="hall"][data-axis="balance"][data-value="보컬 중심"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="직접 설정"]', 'aria-pressed'), 'false')
})

test('SPEC-005-AC11 SPEC-005-AC17 SPEC-005-AC18 SPEC-005-AC19 SPEC-005-AC20 SPEC-005-AC21 SPEC-005-AC22 SPEC-005-AC26 SPEC-005-AC32 SPEC-005-AC33 SPEC-005-AC34 SPEC-005-AC40 SPEC-005-AC42 통합 저장·새 저장·복제·검증·연결 상태 유지', async (t) => {
  const { page, calls, hooks, getStore } = await createApp(t)

  // SPEC-006-AC28 SPEC-006-AC58 두 저장 위치에서 같은 장비 체크 안내를 제공한다.
  await page.click('#step-nav [data-step="sound"]')
  await page.click('#ctx-btn')
  await page.click('#ctx-profile-save')
  assert.ok(await page.isVisible('#sound-go-devices'))
  await page.click('#sound-go-devices')

  // AC21: 2단계 입력 설정이 미완성일 때 3단계 저장 거부 + 장비 체크 이동 안내
  await page.click('#step-nav [data-step="sound"]')
  await page.click('#sound-save')
  assert.match(await page.innerText('#sound-note'), /저장 실패/)
  assert.ok(await page.isVisible('#sound-go-devices'))
  await page.click('#sound-go-devices')
  assert.ok(await page.isVisible('#step-devices'))

  // 2단계에서 유효한 입력 설정 입력 후 연결 확인 1회 수행(연결 상태 유지 확인용)
  await fillValidDevices(page)
  await page.click('#check')
  await page.locator('#status-x32').filter({ hasText: /연결됨/ }).waitFor()
  await page.locator('#status-usb').filter({ hasText: /수신 중/ }).waitFor()
  await page.locator('#status-mic').filter({ hasText: /수신 중/ }).waitFor()
  calls.length = 0

  // AC20, AC40, AC11, AC42: 미선택 상태에서 3단계 저장 → 대화상자 0/61자 거부, 201자 메모 거부, 200자 이모지 허용 & 1·60자 생성·선택·미저장 해제
  await page.click('#step-nav [data-step="sound"]')
  await page.click('[data-path="online"][data-style="음원·라이브 워십형"]')
  await page.fill('#sound-memo-hall', '🎵'.repeat(201))
  assert.equal(await page.innerText('#sound-memo-count-hall'), '201 / 200')
  await page.click('#sound-save')
  assert.match(await page.innerText('#sound-note'), /200자/)
  assert.ok(!(await page.isVisible('#profile-save-as-dialog')))

  // SPEC-006-AC26 미선택 저장 및 200자 이모지 허용
  await page.fill('#sound-memo-hall', '🎵' + '가'.repeat(199))
  assert.equal(await page.innerText('#sound-memo-count-hall'), '200 / 200')
  await page.click('#ctx-btn')
  await page.click('#ctx-profile-save')
  assert.ok(await page.isVisible('#profile-save-as-dialog'))
  await page.click('#profile-save-as-cancel')
  assert.equal(Object.keys(getStore().profiles).length, 0)
  await page.click('#sound-save')
  assert.ok(await page.isVisible('#profile-save-as-dialog'))
  for (const badName of ['   ', '가'.repeat(61)]) {
    await page.fill('#profile-save-as-name', badName)
    await page.click('#profile-save-as-form .primary')
    assert.match(await page.innerText('#profile-save-as-error'), /1~60자/)
    assert.ok(await page.isVisible('#profile-save-as-dialog'))
  }
  await page.fill('#profile-save-as-name', '주')
  await page.click('#profile-save-as-form .primary')
  await page.locator('#sound-note').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(await page.locator('#ctx-btn [data-summary="profile"]').innerText(), '주')
  assert.doesNotMatch(await page.innerText('#footer-status'), /프로필 미저장/)
  const firstId = getStore().state.lastProfileId
  assert.equal(getStore().profiles[firstId].soundGoal.online.style, '음원·라이브 워십형')
  assert.equal([...getStore().profiles[firstId].soundGoal.hall.memo].length, 200)

  // AC32, AC33: 편집·저장 중 X32 설정 변경이나 자동 연결 확인 호출 없고 기존 연결 상태 유지
  assert.equal(calls.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)
  assert.match(await page.locator('#cc-btn').innerText(), /연결 3\/3/)

  // AC17: 선택된 프로필에서 수정 후 저장 시 기존 ID 유지 덮어쓰기
  await page.click('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]')
  await page.fill('#sound-memo-hall', '')
  await page.click('#sound-save')
  await page.locator('#sound-note').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(getStore().state.lastProfileId, firstId)
  assert.equal(Object.keys(getStore().profiles).length, 1)
  assert.equal(getStore().profiles[firstId].soundGoal.hall.style, '따뜻하고 부드러운 소리')
  assert.equal(getStore().profiles[firstId].soundGoal.hall.memo, '')

  // AC19, AC40(60자): 새 예배 프로필로 저장 시 새 프로필 생성·선택·미저장 해제 & 원본 유지
  await page.click('[data-path="hall"][data-style="선명하고 또렷한 소리"]')
  await page.click('#sound-save-as')
  const name60 = '찬'.repeat(60)
  await page.fill('#profile-save-as-name', name60)
  await page.click('#profile-save-as-form .primary')
  await page.locator('#sound-note').filter({ hasText: '저장 완료' }).waitFor()
  const secondId = getStore().state.lastProfileId
  assert.notEqual(secondId, firstId)
  assert.equal(await page.locator('#ctx-btn [data-summary="profile"]').innerText(), name60)
  assert.doesNotMatch(await page.innerText('#footer-status'), /프로필 미저장/)
  assert.equal(getStore().profiles[firstId].soundGoal.hall.style, '따뜻하고 부드러운 소리')
  assert.equal(getStore().profiles[secondId].soundGoal.hall.style, '선명하고 또렷한 소리')

  // AC21 (선택된 프로필의 2단계 이름이 무효일 때 3단계 저장 거부 + 장비 체크 이동 안내)
  await page.click('#step-nav [data-step="devices"]')
  await page.fill('#profile-name', '   ')
  await page.click('#step-nav [data-step="sound"]')
  await page.click('#sound-save')
  assert.match(await page.innerText('#sound-note'), /저장 실패/)
  assert.ok(await page.isVisible('#sound-go-devices'))

  // AC18: 2단계에서 저장 및 복제 시 3단계 편집 내용 함께 저장
  await page.click('#sound-go-devices')
  await page.fill('#profile-name', '주일 2부')
  await page.click('#step-nav [data-step="sound"]')
  await page.click('[data-path="online"][data-style="어쿠스틱·잔잔한 예배형"]')
  await page.click('#step-nav [data-step="devices"]')
  await page.click('#save')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(getStore().profiles[secondId].soundGoal.online.style, '어쿠스틱·잔잔한 예배형')
  await page.click('#ctx-btn')
  await page.click('#profile-duplicate')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  const dupId = getStore().state.lastProfileId
  assert.notEqual(dupId, secondId)
  assert.equal(getStore().profiles[dupId].soundGoal.online.style, '어쿠스틱·잔잔한 예배형')

  // AC26: 서버 저장 실패 시 미저장 소리 목표와 기존 저장본 모두 유지
  await page.click('#step-nav [data-step="sound"]')
  await page.click('[data-path="hall"][data-style="예배 균형형"]')
  hooks.failProfileSave = true
  await page.click('#sound-save')
  await page.locator('#sound-note').filter({ hasText: /저장 실패/ }).waitFor()
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.equal(getStore().profiles[dupId].soundGoal.hall.style, '선명하고 또렷한 소리')

  // AC22, AC34: 원격 세션 재접속 시 마지막 예배 프로필의 소리 목표 복원 및 원격 저장 지원
  const savedStore = structuredClone(getStore())
  const { page: remotePage, getStore: getRemoteStore } = await createApp(t, savedStore, { session: 'remote' })
  await remotePage.click('#step-nav [data-step="sound"]')
  assert.equal(await remotePage.getAttribute('[data-path="hall"][data-style="선명하고 또렷한 소리"]', 'aria-pressed'), 'true')
  assert.equal(await remotePage.getAttribute('[data-path="online"][data-style="어쿠스틱·잔잔한 예배형"]', 'aria-pressed'), 'true')
  await remotePage.click('[data-path="online"][data-style="음원·라이브 워십형"]')
  await remotePage.click('#sound-save')
  await remotePage.locator('#sound-note').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(getRemoteStore().profiles[dupId].soundGoal.online.style, '음원·라이브 워십형')
})

test('SPEC-005-AC23 SPEC-005-AC27 SPEC-005-AC28 SPEC-005-AC29 SPEC-005-AC30 SPEC-005-AC31 SPEC-005-AC36 SPEC-005-AC41 SPEC-005-AC46 구버전 복원, 미저장 보호·복귀 해제, 미인증·만료·삭제 초기화', async (t) => {
  // AC41: 미인증 방송 PC에서 3단계 저장 클릭 시 입력 설정 검증보다 먼저 인증 필요 표시 및 미저장 편집 유지
  const { page: unauthPage } = await createApp(t, undefined, { session: null })
  await unauthPage.click('#step-nav [data-step="sound"]')
  await unauthPage.click('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]')
  await unauthPage.click('#sound-save')
  assert.match(await unauthPage.innerText('#sound-note'), /인증 필요/)
  assert.ok(!(await unauthPage.isVisible('#sound-go-devices')))
  assert.equal(await unauthPage.getAttribute('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]', 'aria-pressed'), 'true')

  // AC23: soundGoal 없는 구버전 프로필 불러오기 시 기본 소리 목표 복원
  const legacyStore = {
    rooms: {},
    profiles: {
      'p-legacy': { id: 'p-legacy', name: '구버전', roomId: null, settings: sampleSettings() },
      'p-other': {
        id: 'p-other',
        name: '다른 예배',
        roomId: null,
        settings: sampleSettings('192.168.0.3'),
        soundGoal: {
          hall: {
            style: '따뜻하고 부드러운 소리',
            axes: { tone: '따뜻하게', space: '자연스럽게', balance: '보컬 중심', dynamics: '일정·안정적' },
            symptoms: ['보컬이 악기에 묻힘', '큰 소리에서 무전기처럼 들림'],
            memo: '기존 메모',
          },
          online: defaultSoundGoal().online,
        },
      },
    },
    state: { lastRoomId: null, lastProfileId: 'p-legacy' },
  }
  const { page, calls, hooks, setStore } = await createApp(t, legacyStore)
  await page.click('#step-nav [data-step="sound"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.equal(await page.getAttribute('[data-path="online"][data-style="예배 균형형"]', 'aria-pressed'), 'true')

  // AC28, AC31: 소리 목표만 수정 후 단계 오갈 때 유지, 저장 당시 값으로 되돌리면 미저장 해제
  await page.click('[data-path="hall"][data-style="선명하고 또렷한 소리"]')
  assert.match(await page.innerText('#footer-status'), /프로필 미저장/)
  await page.click('#step-nav [data-step="room"]')
  await page.click('#step-nav [data-step="sound"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="선명하고 또렷한 소리"]', 'aria-pressed'), 'true')
  await page.click('[data-path="hall"][data-style="예배 균형형"]')
  assert.doesNotMatch(await page.innerText('#footer-status'), /프로필 미저장/)

  // AC29: 소리 목표만 수정한 뒤 전환·불러오기·선택 해제·삭제 확인 요청 및 취소 시 편집 유지
  await page.click('[data-path="hall"][data-style="선명하고 또렷한 소리"]')
  await page.click('#step-nav [data-step="devices"]')
  const dialogs = []
  const dismissHandler = (d) => {
    dialogs.push(d.message())
    d.dismiss()
  }
  page.on('dialog', dismissHandler)
  await page.click('#ctx-btn')
  await page.selectOption('#profile-select', 'p-other')
  await page.click('#load')
  await page.click('#ctx-btn')
  await page.selectOption('#profile-select', '')
  await page.click('#ctx-btn')
  await page.click('#profile-delete')
  page.off('dialog', dismissHandler)
  assert.equal(dialogs.length, 4)
  await page.click('#step-nav [data-step="sound"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="선명하고 또렷한 소리"]', 'aria-pressed'), 'true')

  // AC29, AC30: 지연 자동 복원 확인 취소 시 편집 유지 및 연결 확인 미시작
  calls.length = 0
  page.once('dialog', (d) => d.dismiss())
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.waitForTimeout(150)
  assert.equal(calls.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="선명하고 또렷한 소리"]', 'aria-pressed'), 'true')

  // AC36: 복원 중 인증 만료 및 이전 인증 지연 응답 도착 시 현재 소리 목표 편집 유지
  let releaseStale
  hooks.storeHandler = (route, cur) =>
    new Promise((resolve) => {
      releaseStale = () => {
        route.fulfill({ json: cur })
        resolve()
      }
    })
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.waitForTimeout(50)
  hooks.session = null
  hooks.storeHandler = null
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#auth').filter({ hasText: /인증 필요/ }).waitFor()
  releaseStale?.()
  await page.waitForTimeout(100)
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="선명하고 또렷한 소리"]', 'aria-pressed'), 'true')

  // AC27: p-other 불러오기(비정렬 증상 정규화 AC44 포함) 후 선택 해제 및 삭제 시 기본 소리 목표 초기화
  hooks.session = 'local'
  page.once('dialog', (d) => d.accept())
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  await page.click('#step-nav [data-step="devices"]')
  await page.click('#ctx-btn')
  await page.selectOption('#profile-select', 'p-other')
  await page.click('#step-nav [data-step="sound"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]', 'aria-pressed'), 'true')
  await page.click('#step-nav [data-step="devices"]')
  await page.click('#ctx-btn')
  await page.selectOption('#profile-select', '')
  await page.click('#step-nav [data-step="sound"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.equal(await page.inputValue('#sound-memo-hall'), '')

  await page.click('#step-nav [data-step="devices"]')
  await page.click('#ctx-btn')
  await page.selectOption('#profile-select', 'p-other')
  page.once('dialog', (d) => d.accept())
  await page.click('#ctx-btn')
  await page.click('#profile-delete')
  await page.locator('#note').filter({ hasText: /삭제/ }).waitFor()
  await page.click('#step-nav [data-step="sound"]')
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')

  // AC46: 재인증 자동 복원 시 마지막 예배 프로필이 삭제되었고 미저장 편집 없으면 기본 소리 목표로 초기화
  const s = structuredClone(legacyStore)
  s.profiles = { 'p-other': legacyStore.profiles['p-other'] }
  s.state.lastProfileId = 'p-other'
  setStore(s)
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#ctx-btn [data-summary="profile"]').filter({ hasText: '다른 예배' }).waitFor()
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]', 'aria-pressed'), 'true')
  setStore({ rooms: {}, profiles: {}, state: { lastRoomId: null, lastProfileId: 'p-other' } })
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#ctx-btn [data-summary="profile"]').filter({ hasText: '미선택' }).waitFor()
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
})

test('SPEC-005-AC37 SPEC-005-AC38 PC(1280x800)와 태블릿(768x1024) 원하는 소리 44x44px 및 가로 넘침 없음', async (t) => {
  for (const [viewport, tablet] of [
    [{ width: 1280, height: 800 }, false],
    [{ width: 768, height: 1024 }, true],
  ]) {
    const { page } = await createApp(t, undefined, { viewport, tablet })
    await page.click('#step-nav [data-step="sound"]')
    const offenders = await page.evaluate(() => {
      const bad = []
      for (const el of document.querySelectorAll('#step-sound button, #step-sound input, #step-sound select, #step-sound textarea')) {
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        if (rect.width < 43.5 || rect.height < 43.5) {
          bad.push({ tag: el.tagName, id: el.id, text: el.textContent?.trim(), w: rect.width, h: rect.height })
        }
      }
      return bad
    })
    assert.deepEqual(offenders, [], `${viewport.width}x${viewport.height}`)
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    assert.ok(noOverflow, `overflow ${viewport.width}x${viewport.height}`)
  }
})

test('SPEC-005-AC26 SPEC-005-AC31 SPEC-005-AC38 SPEC-005-AC40 SPEC-005-AC46 새 저장 모달 실패·중복 방지, 연결 공간 삭제 후 미저장·초기화, 60자 영숫자 카드 줄바꿈', async (t) => {
  const sampleRoom = {
    name: '본당',
    width: 18,
    depth: 14,
    items: [{ type: 'stage', x: 9, y: 2, w: 12, h: 3, angle: 0 }],
  }
  const initialStore = {
    rooms: { 'room-a': { id: 'room-a', room: sampleRoom } },
    profiles: {
      'p-linked': {
        id: 'p-linked',
        name: 'A'.repeat(60),
        roomId: 'room-a',
        settings: sampleSettings(),
        soundGoal: {
          hall: {
            style: '따뜻하고 부드러운 소리',
            axes: { tone: '따뜻하게', space: '자연스럽게', balance: '보컬 중심', dynamics: '일정·안정적' },
            symptoms: [],
            memo: '',
          },
          online: defaultSoundGoal().online,
        },
      },
    },
    state: { lastRoomId: 'room-a', lastProfileId: 'p-linked' },
  }
  const { page, hooks, getStore, setStore } = await createApp(t, initialStore)
  await page.click('#step-nav [data-step="sound"]')

  // Low 1: 공백 없는 60자 영숫자 프로필 이름이 컨텍스트 메뉴 경계를 넘지 않음
  const fitsCard = await page.evaluate(() => {
    const h3 = document.querySelector('#ctx-btn [data-summary="profile"]')
    const card = h3.closest('#ctx-btn')
    return h3.clientWidth <= card.clientWidth && card.scrollWidth <= card.clientWidth + 1
  })
  assert.ok(fitsCard, '60-char ASCII profile name must fit inside context button')

  // Medium 1: 새 예배 프로필로 저장 500 실패 시 모달 유지·오류 표시 및 연타 중복 방지
  await page.click('#sound-save-as')
  await page.fill('#profile-save-as-name', '실패 테스트 예배')
  hooks.failProfileSave = true
  await page.click('#profile-save-as-form .primary')
  await page.locator('#profile-save-as-error').filter({ hasText: /저장 실패/ }).waitFor()
  assert.ok(await page.isVisible('#profile-save-as-dialog'))
  assert.equal(await page.inputValue('#profile-save-as-name'), '실패 테스트 예배')

  let putCount = 0
  let releasePut
  hooks.profilePutHandler = (route, cur, req) => {
    putCount++
    const id = decodeURIComponent(new URL(req.url()).pathname.slice('/api/store/profiles/'.length))
    const body = req.postDataJSON()
    return new Promise((resolve) => {
      releasePut = () => {
        cur.profiles[id] = { id, name: body.name.trim(), roomId: body.roomId ?? null, settings: body.settings, soundGoal: body.soundGoal }
        cur.state.lastProfileId = id
        route.fulfill({ json: cur })
        resolve()
      }
    })
  }
  await page.click('#profile-save-as-form .primary')
  await page.evaluate(() => document.getElementById('profile-save-as-form').requestSubmit())
  await page.waitForTimeout(50)
  assert.equal(putCount, 1)
  releasePut()
  hooks.profilePutHandler = null
  await page.locator('#sound-note').filter({ hasText: '저장 완료' }).waitFor()
  assert.ok(!(await page.isVisible('#profile-save-as-dialog')))

  // Medium 2 (AC31): 3단계 편집 중 1단계 연결 공간 삭제 후 원래 소리 목표로 되돌리면 미저장 해제
  await page.click('[data-path="hall"][data-style="선명하고 또렷한 소리"]')
  assert.match(await page.innerText('#footer-status'), /프로필 미저장/)
  await page.click('#step-nav [data-step="room"]')
  page.once('dialog', (d) => d.accept())
  await page.click('#ctx-btn')
  await page.click('#room-delete')
  await page.locator('#message').filter({ hasText: /삭제/ }).waitFor()
  await page.click('#step-nav [data-step="sound"]')
  await page.click('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]')
  assert.doesNotMatch(await page.innerText('#footer-status'), /프로필 미저장/)

  // Medium 2 (AC46): 연결 공간과 마지막 프로필이 함께 삭제된 뒤 재인증 자동 복원 시 기본 소리 목표 초기화
  setStore(structuredClone(initialStore))
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#ctx-btn [data-summary="profile"]').filter({ hasText: 'A'.repeat(60) }).waitFor()
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="따뜻하고 부드러운 소리"]', 'aria-pressed'), 'true')
  setStore({ rooms: {}, profiles: {}, state: { lastRoomId: null, lastProfileId: 'p-linked' } })
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#ctx-btn [data-summary="profile"]').filter({ hasText: '미선택' }).waitFor()
  assert.equal(await page.getAttribute('[data-path="hall"][data-style="예배 균형형"]', 'aria-pressed'), 'true')
  assert.equal(Object.keys(getStore().profiles).length, 0)
})
