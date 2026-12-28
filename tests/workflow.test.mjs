import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const sampleRoom = (name = '본당', width = 18, depth = 14) => ({
  name,
  width,
  depth,
  items: [
    { type: 'stage', x: width / 2, y: 2, w: Math.min(10, width - 2), h: 3, angle: 0 },
    { type: 'main', x: 2, y: 3, w: 0.9, h: 1, angle: 0 },
    { type: 'mic', x: width / 2, y: depth / 2, w: 0.8, h: 0.8, angle: 0 },
  ],
})

const sampleSettings = (ip = '192.168.0.2', ch1Name = '리드') => ({
  x32: { ip },
  usb: { device: 'USB', left: 1, right: 2 },
  mic: { device: 'UMIK' },
  channels: Array.from({ length: 32 }, (_, i) => ({
    name: i === 0 ? ch1Name : '',
    role: i === 0 ? '리드 보컬' : '미할당',
    custom: '',
  })),
})

async function createApp(t, initialStore, opts = {}) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: opts.viewport ?? { width: 1280, height: 800 },
    hasTouch: !!opts.tablet,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  page.setDefaultTimeout(5000)

  let store = structuredClone(
    initialStore ?? { rooms: {}, profiles: {}, state: { lastRoomId: null, lastProfileId: null } },
  )
  const calls = []
  const stateUpdates = []
  const hooks = {
    getStoreHandler: null,
    failRoomSave: false,
    failProfileSave: false,
    x32Handler: null,
    session: null,
  }

  await page.route('http://localhost/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    if (!path.startsWith('/api/')) {
      const target = path === '/' || path === '/inputs.html' ? '/index.html' : path
      return route.fulfill({ path: fileURLToPath(new URL('..' + target, import.meta.url)) })
    }
    if (path === '/api/session') return route.fulfill({ json: hooks.session })
    calls.push({ method: req.method(), path, at: performance.now(), auth: req.headers().authorization })
    if (!hooks.session) {
      return route.fulfill({ status: 401 })
    }
    if (path === '/api/store' && req.method() === 'GET') {
      if (hooks.getStoreHandler) return hooks.getStoreHandler(route, store)
      return route.fulfill({ json: store })
    }
    const rename = path.match(/^\/api\/store\/(rooms|profiles)\/([^/]+)\/name$/)
    if (rename && req.method() === 'PUT') {
      const [, collection, id] = rename
      const entry = store[collection][id]
      const target = collection === 'rooms' ? entry.room : entry
      target.name = req.postDataJSON().name
      return route.fulfill({ json: store })
    }
    if (path.startsWith('/api/store/rooms/') && req.method() === 'PUT') {
      if (hooks.failRoomSave) {
        hooks.failRoomSave = false
        return route.fulfill({ status: 500, json: { error: '디스크 쓰기 실패' } })
      }
      const id = decodeURIComponent(path.slice('/api/store/rooms/'.length))
      const body = req.postDataJSON()
      store.rooms[id] = { id, room: body.room }
      if (body.select !== false) store.state.lastRoomId = id
      return route.fulfill({ json: store })
    }
    if (path.startsWith('/api/store/rooms/') && req.method() === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/store/rooms/'.length))
      delete store.rooms[id]
      for (const p of Object.values(store.profiles)) {
        if (p.roomId === id) p.roomId = null
      }
      if (store.state.lastRoomId === id) {
        const ids = Object.keys(store.rooms).sort()
        store.state.lastRoomId = ids[0] ?? null
      }
      return route.fulfill({ json: store })
    }
    if (path.startsWith('/api/store/profiles/') && req.method() === 'PUT') {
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
    if (path.startsWith('/api/store/profiles/') && req.method() === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/store/profiles/'.length))
      delete store.profiles[id]
      if (store.state.lastProfileId === id) store.state.lastProfileId = null
      return route.fulfill({ json: store })
    }
    if (path === '/api/store/state' && req.method() === 'PUT') {
      const patch = req.postDataJSON()
      stateUpdates.push(patch)
      Object.assign(store.state, patch)
      return route.fulfill({ json: store })
    }
    if (path === '/api/devices') return route.fulfill({ body: JSON.stringify({ USB: 2, UMIK: 1 }) + '\n' })
    if (path === '/api/x32') {
      if (hooks.x32Handler) return hooks.x32Handler(route)
      return route.fulfill({ body: '"연결됨"\n' + JSON.stringify([-6, -18]) + '\n' })
    }
    if (path === '/api/usb') return route.fulfill({ body: '"수신 중"\n' })
    if (path === '/api/mic') return route.fulfill({ body: '"수신 중"\n' })
    return route.fulfill({ status: 404 })
  })

  await page.goto('http://localhost' + (opts.path ?? '/'))
  await page.locator('#auth').filter({ hasText: /인증 필요/ }).waitFor()
  hooks.session = 'local'
  return { page, calls, stateUpdates, hooks, getStore: () => store, setStore: (s) => (store = s) }
}

test('SPEC-006-AC8 SPEC-006-AC9 SPEC-003-AC1 SPEC-003-AC2 SPEC-003-AC3 SPEC-003-AC4 SPEC-003-AC5 SPEC-003-AC6 SPEC-003-AC9 SPEC-003-AC45 단일 화면 4단계 흐름과 미저장 편집 보존', async (t) => {
  const { page, calls } = await createApp(t)
  // SPEC-007-AC64 SPEC-004-AC12 SPEC-004-AC13 SPEC-004-AC62 SPEC-004-AC63 SPEC-003-AC20: 인증 전 자동 조회 없음
  assert.equal(calls.length, 0)
  assert.match(await page.innerText('#auth'), /인증 필요.*예배음향 시작을 다시 실행/)

  // SPEC-003-AC1: 4단계 순서 및 상단 고정
  const labels = await page.locator('#step-nav .step-btn .step-head').allInnerTexts()
  assert.deepEqual(
    labels.map((s) => s.replace(/\s+/g, ' ').trim()),
    ['1 공간 설정', '2 장비 체크', '3 원하는 소리', '4 메인화면'],
  )
  await page.evaluate(() => window.scrollTo(0, 500))
  const headerTop = await page.locator('.app-header').evaluate((el) => el.getBoundingClientRect().top)
  assert.ok(headerTop <= 1)
  assert.ok(await page.locator('.step-footer').evaluate(e=>e.getBoundingClientRect().bottom===innerHeight))

  // SPEC-003-AC3: 1단계 이전 비활성, 다음 활성
  assert.ok(await page.isDisabled('#prev-step'))
  assert.ok(!(await page.isDisabled('#next-step')))

  // SPEC-003-AC6: 공간 설정 미저장 편집 생성
  await page.selectOption('#list', '3')
  await page.fill('#angle', '45')
  await page.locator('#angle').blur()

  // SPEC-003-AC2: 다음 버튼 -> 2단계
  await page.click('#next-step')
  assert.equal(await page.locator('#step-nav [aria-current="step"]').getAttribute('data-step'), 'devices')
  assert.ok(!(await page.isDisabled('#prev-step')))
  assert.ok(!(await page.isDisabled('#next-step')))

  // 2단계 미저장 입력 이름 편집
  await page.getByLabel('CH 01 입력 이름').fill('인도자 마이크')

  // 3단계(원하는 소리) -> 4단계(메인화면)
  await page.click('#next-step')
  assert.equal(await page.locator('#step-nav [aria-current="step"]').getAttribute('data-step'), 'sound')
  // SPEC-003-AC9: 3단계 요약 표시
  assert.match(await page.locator('#ctx-btn [data-summary="room"]').innerText(), /본당/)
  assert.equal(await page.locator('#ctx-btn [data-summary="profile"]').innerText(), '미선택')
  assert.match(await page.locator('#cc-btn').innerText(), /연결 0\/3/)

  await page.click('#next-step')
  assert.equal(await page.locator('#step-nav [aria-current="step"]').getAttribute('data-step'), 'main')
  assert.ok(!(await page.isDisabled('#prev-step')))
  assert.ok(await page.isDisabled('#next-step'))
  assert.match(await page.locator('#step-main [data-summary="room"]').innerText(), /본당/)

  assert.equal(calls.length, 0)

  // SPEC-003-AC2: 메인화면에서 이전 버튼 -> 원하는 소리
  await page.click('#prev-step')
  assert.equal(await page.locator('#step-nav [aria-current="step"]').getAttribute('data-step'), 'sound')

  // SPEC-003-AC4: 단계 목차에서 추가 확인 없이 공간 설정으로 즉시 전환
  const dialogs = []
  page.on('dialog', (d) => {
    dialogs.push(d.type())
    return d.dismiss()
  })
  await page.click('#step-nav [data-step="main"]')
  await page.click('#step-nav [data-step="room"]')
  assert.deepEqual(dialogs, [])
  assert.equal(await page.locator('#step-nav [aria-current="step"]').getAttribute('data-step'), 'room')

  // SPEC-003-AC6: 두 단계 미저장 편집 모두 유지
  assert.equal(await page.inputValue('#angle'), '45')
  await page.click('#step-nav [data-step="devices"]')
  assert.equal(await page.getByLabel('CH 01 입력 이름').inputValue(), '인도자 마이크')

  // SPEC-003-AC5: /inputs.html 직접 접속 시 장비 체크 초기 표시
  const { page: p2 } = await createApp(t, undefined, { path: '/inputs.html' })
  assert.equal(await p2.locator('#step-nav [aria-current="step"]').getAttribute('data-step'), 'devices')
  assert.ok(await p2.isVisible('#step-devices'))
  assert.ok(await p2.isHidden('#step-room'))
})

test('SPEC-003-AC7 SPEC-003-AC8 문맥형 속성 패널 3분기(미선택·무대·주 스피커)', async (t) => {
  const { page } = await createApp(t)
  // 미선택: 공간 정보·편집 도구만 표시, 항목 입력란 숨김
  assert.ok(await page.isVisible('#space'))
  assert.ok(await page.isVisible('#width'))
  assert.ok(await page.isVisible('#outline'))
  assert.ok(await page.isHidden('#props'))
  assert.ok(await page.isHidden('#x'))

  // 무대 선택: 좌표·크기·각도 표시, 공간 정보 숨김
  await page.selectOption('#list', '0')
  assert.ok(await page.isHidden('#space'))
  assert.ok(await page.isVisible('#props'))
  assert.ok(await page.isVisible('#x'))
  assert.ok(await page.isVisible('#w'))
  assert.ok(await page.isVisible('#h'))
  assert.ok(await page.isVisible('#angle'))

  // 주 스피커 선택: 좌표·각도만 표시, 크기(#w, #h) 숨김
  await page.selectOption('#list', '3')
  assert.ok(await page.isHidden('#space'))
  assert.ok(await page.isVisible('#props'))
  assert.ok(await page.isVisible('#x'))
  assert.ok(await page.isVisible('#angle'))
  assert.ok(await page.isHidden('#dimensions'))
  assert.ok(await page.isHidden('#w'))
})

test('SPEC-003-AC10 SPEC-003-AC11 SPEC-003-AC43 SPEC-003-AC44 상태색·세 필터 개수·수준 막대와 채널별 3초 중단', async (t) => {
  const { page } = await createApp(t, undefined, { path: '/inputs.html' })
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()

  // SPEC-003-AC10: 역할 변경 시 전체·할당됨·미할당 세 개수 갱신
  assert.equal(await page.innerText('#count'), '전체 32 · 할당됨 0 · 미할당 32')
  await page.getByLabel('CH 01 역할').selectOption('피아노')
  await page.getByLabel('CH 02 역할').selectOption('드럼')
  assert.equal(await page.innerText('#count'), '전체 32 · 할당됨 2 · 미할당 30')

  // SPEC-003-AC11: 연결 상태 색상 구분 + X32 수준 막대 표시
  await page.fill('#x32', '192.168.0.2')
  await page.selectOption('#usb', 'USB')
  await page.selectOption('#mic', 'UMIK')
  await page.click('#check')
  await page.locator('#status-x32.state-good').waitFor()
  await page.locator('#status-usb.state-good').waitFor()
  await page.locator('#status-mic.state-good').waitFor()
  const bar1 = page.locator('#rows .row').nth(0).locator('.level-bar')
  const bar2 = page.locator('#rows .row').nth(1).locator('.level-bar')
  assert.ok(await bar1.isVisible())
  assert.ok(await bar2.isVisible())
  assert.equal(await page.locator('#rows .row').nth(0).locator('.level-text').innerText(), '-6 dBFS')

  // SPEC-003-AC43: X32 연결 해제 시 모든 수준 막대 비움
  await page.fill('#x32', '192.168.0.9')
  await page.locator('#status-x32.state-neutral').waitFor()
  assert.ok(await bar1.isHidden())
  assert.ok(await bar2.isHidden())
  assert.equal(await page.locator('#rows .row').nth(0).locator('.level-text').innerText(), '확인 불가')

  // SPEC-003-AC44: 한 채널 미터만 3초 미도착 시 해당 채널만 확인 불가
  await page.evaluate(() => {
    window.fetch = async (url) => {
      if (!String(url).endsWith('/api/x32')) return new Response('"수신 중"\n')
      return new Response(
        new ReadableStream({
          start(controller) {
            const enc = new TextEncoder()
            controller.enqueue(enc.encode('"연결됨"\n' + JSON.stringify([-6, -12]) + '\n'))
            const id = setInterval(() => {
              // CH 01만 계속 도착하고 CH 02는 미도착
              controller.enqueue(enc.encode(JSON.stringify([-8, null]) + '\n'))
            }, 600)
            setTimeout(() => {
              clearInterval(id)
              controller.close()
            }, 3600)
          },
        }),
      )
    }
  })
  await page.click('#check-x32')
  await page.locator('#rows .row').nth(0).locator('.level-text').filter({ hasText: '-6 dBFS' }).waitFor()
  await page.locator('#rows .row').nth(1).locator('.level-text').filter({ hasText: '확인 불가' }).waitFor()
  assert.ok(await bar2.isHidden())
  assert.ok(await bar1.isVisible())
  assert.equal(await page.locator('#rows .row').nth(0).locator('.level-text').innerText(), '-8 dBFS')
})

test('SPEC-006-AC25 SPEC-003-AC12 SPEC-003-AC13 SPEC-003-AC14 SPEC-003-AC18 SPEC-003-AC26 SPEC-003-AC31 SPEC-003-AC39 SPEC-003-AC40 SPEC-003-AC41 내부 저장 CRUD·복제·삭제·보조 JSON', async (t) => {
  const { page, hooks, getStore } = await createApp(t)
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()

  // SPEC-003-AC12, AC39: 공간 저장, 덮어쓰기, 다른 이름으로 저장, 전체 값 복원
  await page.click('#room-save')
  await page.locator('#message').filter({ hasText: '저장 완료' }).waitFor()
  const firstRoomId = getStore().state.lastRoomId
  assert.ok(firstRoomId)
  await page.fill('#width', '20')
  await page.locator('#width').blur()
  await page.click('#room-save')
  await page.locator('#message').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(getStore().state.lastRoomId, firstRoomId)
  assert.equal(Object.keys(getStore().rooms).length, 1)

  // 다른 이름으로 저장 -> 모달 내 오류 표시 및 독립된 새 공간 생성
  await page.click('#ctx-btn')
  await page.click('#room-save-as')
  await page.fill('#save-as-name', '   ')
  await page.click('#save-as-form .primary')
  await page.locator('#save-as-error').filter({ hasText: /저장 실패/ }).waitFor()
  assert.ok(await page.isVisible('#save-as-error'))
  await page.fill('#save-as-name', '소예배실')
  await page.click('#save-as-form .primary')
  await page.locator('#title').filter({ hasText: '소예배실' }).waitFor()
  await page.locator('#message').filter({ hasText: '저장 완료' }).waitFor()
  const secondRoomId = getStore().state.lastRoomId
  assert.notEqual(secondRoomId, firstRoomId)
  assert.equal(Object.keys(getStore().rooms).length, 2)

  // 저장 실패 시 미저장 편집 유지 (SPEC-003-AC31)
  await page.fill('#width', '22')
  await page.locator('#width').blur()
  hooks.failRoomSave = true
  await page.click('#room-save')
  await page.locator('#message').filter({ hasText: /저장 실패/ }).waitFor()
  assert.equal(await page.inputValue('#width'), '22')

  // SPEC-003-AC26: 보조 JSON 내보내기 및 가져오기 (내보내기 후에도 미저장 상태 유지)
  const dlPromise = page.waitForEvent('download')
  await page.click('#ctx-btn')
  await page.click('#room-export')
  const exported = JSON.parse(await readFile(await (await dlPromise).path(), 'utf8'))
  assert.equal(exported.width, 22)
  assert.equal(exported.name, '소예배실')
  // 보조 메뉴 JSON 가져오기 왕복 (미저장 편집 교체 확인 수락)
  await page.click('#ctx-btn')
  const chooserPromise = page.waitForEvent('filechooser')
  page.once('dialog', (d) => d.accept())
  await page.click('#room-import')
  const chooser = await chooserPromise
  await chooser.setFiles({
    name: 'imported.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...exported, name: '가져온 예배당' })),
  })
  await page.locator('#title').filter({ hasText: '가져온 예배당' }).waitFor()
  assert.equal(await page.inputValue('#width'), '22')

  // 원래 첫 공간 선택 -> width 20 복원 (AC39)
  await page.click('#ctx-btn')
  await page.selectOption('#room-select', firstRoomId)
  assert.equal(await page.inputValue('#width'), '20')

  // 2단계 예배 프로필: 이름 경계값 (SPEC-003-AC14)
  await page.click('#step-nav [data-step="devices"]')
  await page.fill('#x32', '192.168.0.2')
  await page.selectOption('#usb', 'USB')
  await page.selectOption('#mic', 'UMIK')
  await page.selectOption('#profile-room', firstRoomId)
  await page.getByLabel('CH 01 입력 이름').fill('메인보컬')
  await page.getByLabel('CH 01 역할').selectOption('리드 보컬')

  for (const bad of ['', '   ', '가'.repeat(61)]) {
    await page.fill('#profile-name', bad)
    await page.click('#save')
    assert.match(await page.innerText('#note'), /1~60자/)
  }
  await page.fill('#profile-name', '  주일 1부  ')
  await page.click('#save')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  const p1Id = getStore().state.lastProfileId
  assert.equal(getStore().profiles[p1Id].name, '주일 1부')

  // 60자 이름 허용 & 덮어쓰기 식별자 유지 (SPEC-003-AC13, AC14)
  await page.fill('#profile-name', '가'.repeat(60))
  await page.click('#save')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(getStore().state.lastProfileId, p1Id)

  // 복제 후 수정 저장 시 원본 유지 (SPEC-003-AC13, AC41)
  await page.click('#ctx-btn')
  await page.click('#profile-duplicate')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  const p2Id = getStore().state.lastProfileId
  assert.notEqual(p2Id, p1Id)
  await page.fill('#profile-name', '주일 2부')
  await page.getByLabel('CH 01 입력 이름').fill('2부 보컬')
  await page.click('#save')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  assert.equal(getStore().profiles[p1Id].settings.channels[0].name, '메인보컬')
  assert.equal(getStore().profiles[p2Id].settings.channels[0].name, '2부 보컬')

  // SPEC-003-AC40: 다시 불러오기 시 프로필 이름·연결 공간·입력 설정 복원
  await page.click('#ctx-btn')
  await page.selectOption('#profile-select', p1Id)
  assert.equal(await page.inputValue('#profile-name'), '가'.repeat(60))
  assert.equal(await page.inputValue('#profile-room'), firstRoomId)
  assert.equal(await page.getByLabel('CH 01 입력 이름').inputValue(), '메인보컬')

  // SPEC-003-AC18: 두 예배 프로필이 참조하는 공간 삭제 -> 둘 다 미지정
  await page.click('#step-nav [data-step="room"]')
  page.once('dialog', (d) => d.accept())
  await page.click('#ctx-btn')
  await page.click('#room-delete')
  await page.locator('#message').filter({ hasText: '공간을 삭제했습니다.' }).waitFor()
  assert.equal(getStore().profiles[p1Id].roomId, null)
  assert.equal(getStore().profiles[p2Id].roomId, null)
  await page.click('#step-nav [data-step="devices"]')
  assert.equal(await page.inputValue('#profile-room'), '')

  // SPEC-003-AC13: 예배 프로필 삭제
  page.once('dialog', (d) => d.accept())
  await page.click('#ctx-btn')
  await page.click('#profile-delete')
  await page.locator('#note').filter({ hasText: '삭제했습니다' }).waitFor()
  assert.ok(!getStore().profiles[p1Id])
  assert.equal(await page.inputValue('#profile-select'), '')
})

test('SPEC-003-AC17 SPEC-003-AC20 SPEC-003-AC21 SPEC-003-AC22 SPEC-003-AC23 SPEC-003-AC34 SPEC-003-AC35 SPEC-003-AC36 SPEC-003-AC37 SPEC-003-AC47 자동 복원·취소·대체·검증 실패', async (t) => {
  // 1) A 저장 후 B 선택 -> 재접속·인증 시 B 복원 + 1초 이내 3연결 1회씩 (AC21, AC47)
  const seeded = {
    rooms: {
      'room-a': { id: 'room-a', room: sampleRoom('본당 A', 16, 12) },
      'room-b': { id: 'room-b', room: sampleRoom('교육관 B', 10, 8) },
    },
    profiles: {
      'prof-a': { id: 'prof-a', name: '예배 A', roomId: 'room-a', settings: sampleSettings('192.168.0.2', 'A보컬') },
      'prof-b': { id: 'prof-b', name: '예배 B', roomId: 'room-a', settings: sampleSettings('192.168.0.3', 'B보컬') },
    },
    state: { lastRoomId: 'room-b', lastProfileId: 'prof-b' },
  }
  const { page, calls } = await createApp(t, seeded)
  // 인증 전에는 조회 없음 (AC20)
  assert.equal(calls.length, 0)
  // SPEC-004-AC14 SPEC-004-AC15 SPEC-004-AC16 SPEC-004-AC17
  const authAt = performance.now()
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#title').filter({ hasText: '교육관 B' }).waitFor()
  assert.equal(await page.inputValue('#width'), '10')
  await page.click('#step-nav [data-step="devices"]')
  await page.locator('#status-x32.state-good').waitFor()
  await page.locator('#status-usb.state-good').waitFor()
  await page.locator('#status-mic.state-good').waitFor()
  assert.equal(await page.inputValue('#profile-name'), '예배 B')
  assert.equal(await page.getByLabel('CH 01 입력 이름').inputValue(), 'B보컬')
  for (const kind of ['/api/x32', '/api/usb', '/api/mic']) {
    const matched = calls.filter((c) => c.path === kind)
    assert.equal(matched.length, 1, kind)
    assert.ok(matched[0].at - authAt < 1000, kind)
  }

  // 2) 마지막 선택 없음(room) -> 오름차순 첫 배치(AC34), 삭제된 lastProfileId -> 미선택·미조회(AC23)
  const { page: p2, calls: calls2 } = await createApp(t, {
    rooms: {
      'room-z': { id: 'room-z', room: sampleRoom('Z홀', 15, 10) },
      'room-a': { id: 'room-a', room: sampleRoom('A홀', 12, 9) },
    },
    profiles: {
      'prof-a': { id: 'prof-a', name: '예배 A', roomId: null, settings: sampleSettings() },
    },
    state: { lastRoomId: null, lastProfileId: 'deleted-prof' },
  })
  await p2.click('#cc-btn')
  await p2.click('#refresh')
  await p2.locator('#title').filter({ hasText: 'A홀' }).waitFor()
  await p2.waitForTimeout(200)
  assert.equal(await p2.inputValue('#profile-select'), '')
  assert.equal(calls2.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)

  // 3) 빈 저장소 -> 18x14 예시 본당 6종 항목 (AC22)
  const { page: p3 } = await createApp(t)
  await p3.click('#cc-btn')
  await p3.click('#refresh')
  await p3.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  assert.match(await p3.innerText('#title'), /본당/)
  assert.equal(await p3.inputValue('#width'), '18')
  assert.equal(await p3.inputValue('#depth'), '14')
  const itemLabels = await p3.locator('#items .item').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') || ''))
  for (const kindLabel of ['무대', '객석', '주 스피커', '모니터 스피커', '서브 스피커', 'UMIK-1']) {
    assert.ok(itemLabels.some((l) => l.startsWith(kindLabel)), kindLabel)
  }

  // 4) 지연 자동 복원 취소 -> 편집·선택 유지 + 자동 연결 확인 0회 (AC17, AC35)
  const { page: p4, calls: calls4, stateUpdates: su4 } = await createApp(t, seeded)
  await p4.fill('#width', '19')
  await p4.locator('#width').blur()
  await p4.click('#step-nav [data-step="devices"]')
  await p4.getByLabel('CH 01 입력 이름').fill('미저장 편집')
  const prompts = []
  p4.on('dialog', async (d) => {
    prompts.push(d.type())
    await d.dismiss()
  })
  await p4.click('#cc-btn')
  await p4.click('#refresh')
  await p4.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  await p4.waitForTimeout(200)
  assert.deepEqual(prompts, ['confirm', 'confirm'])
  assert.equal(await p4.getByLabel('CH 01 입력 이름').inputValue(), '미저장 편집')
  assert.equal(calls4.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)
  assert.deepEqual(su4, [])

  // 5) 손상된 예배 프로필 선택 시 거부 + 선택 기록 유지 + 연결 확인 0회 (AC16, AC36, AC37)
  const { page: p5, calls: calls5, stateUpdates: su5 } = await createApp(t, {
    rooms: {},
    profiles: {
      'prof-bad': { id: 'prof-bad', name: '깨짐', roomId: null, settings: { x32: { ip: 'bad' } } },
    },
    state: { lastRoomId: null, lastProfileId: 'prof-bad' },
  })
  await p5.click('#cc-btn')
  await p5.click('#refresh')
  await p5.click('#step-nav [data-step="devices"]')
  await p5.locator('#note').filter({ hasText: /불러오기 실패/ }).waitFor()
  assert.equal(calls5.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)
  assert.deepEqual(su5, [])
})

test('SPEC-003-AC28 SPEC-003-AC32 SPEC-003-AC33 저장소 손상 안내, 복원 중 인증 만료 및 이전 인증 지연 응답 무시', async (t) => {
  // SPEC-003-AC28: 저장소 손상 시 오류 원인 표시
  const { page, hooks } = await createApp(t)
  hooks.getStoreHandler = (route) =>
    route.fulfill({ status: 500, json: { error: '내부 저장소를 읽을 수 없습니다: JSON 손상' } })
  await page.click('#cc-btn')
  await page.click('#refresh')
  await page.locator('#auth').filter({ hasText: /JSON 손상/ }).waitFor()

  // SPEC-004-AC18 SPEC-004-AC19 SPEC-003-AC32: 자동 복원 중 401 만료 -> 기존 편집 보존
  const { page: p2, hooks: hooks2 } = await createApp(t)
  await p2.fill('#width', '17')
  await p2.locator('#width').blur()
  hooks2.getStoreHandler = (route) => route.fulfill({ status: 401 })
  await p2.click('#cc-btn')
  await p2.click('#refresh')
  await p2.locator('#auth').filter({ hasText: /만료/ }).waitFor()
  assert.equal(await p2.inputValue('#width'), '17')

  // SPEC-003-AC33: 재인증 후 이전 인증 세대의 지연 복원 응답 무시
  const { page: p3, hooks: hooks3 } = await createApp(t)
  let firstReqCount = 0
  hooks3.getStoreHandler = async (route) => {
    firstReqCount++
    if (firstReqCount === 1) {
      await new Promise((r) => setTimeout(r, 350))
      return route.fulfill({
        json: {
          rooms: { 'room-old': { id: 'room-old', room: sampleRoom('오래된 공간', 9, 9) } },
          profiles: {},
          state: { lastRoomId: 'room-old', lastProfileId: null },
        },
      })
    }
    return route.fulfill({
      json: {
        rooms: { 'room-new': { id: 'room-new', room: sampleRoom('새 인증 공간', 14, 10) } },
        profiles: {},
        state: { lastRoomId: 'room-new', lastProfileId: null },
      },
    })
  }
  await p3.click('#cc-btn')
  await p3.click('#refresh')
  await p3.waitForTimeout(50)
  // 세션 변경 후 재인증

  await p3.click('#cc-btn')
  await p3.click('#refresh')
  await p3.locator('#title').filter({ hasText: '새 인증 공간' }).waitFor()
  await p3.waitForTimeout(450)
  assert.equal(await p3.innerText('#title'), '새 인증 공간')

  // 프로필 수동 선택 시 세션 만료(401)이면 장치 조회를 실행하지 않고 중단한다
  const { page: p4, calls: calls4, hooks: hooks4 } = await createApp(
    t,
    {
      rooms: {},
      profiles: {
        'prof-a': { id: 'prof-a', name: '예배 A', roomId: null, settings: sampleSettings('192.168.0.2') },
      },
      state: { lastRoomId: null, lastProfileId: null },
    },
    { path: '/inputs.html' },
  )
  await p4.click('#cc-btn')
  await p4.click('#refresh')
  await p4.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  hooks4.session = null
  await p4.click('#ctx-btn')
  await p4.selectOption('#profile-select', 'prof-a')
  await p4.locator('#note').filter({ hasText: /인증 필요/ }).waitFor()
  await p4.waitForTimeout(150)
  assert.equal(calls4.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)
})

test('SPEC-003-AC27 PC(1280x800)와 태블릿(768x1024) 모든 단계 버튼·입력 요소 44x44 CSS 픽셀 이상', async (t) => {
  for (const [viewport, tablet] of [
    [{ width: 1280, height: 800 }, false],
    [{ width: 768, height: 1024 }, true],
  ]) {
    const { page } = await createApp(t, undefined, { viewport, tablet })
    for (const step of ['room', 'devices', 'sound', 'main']) {
      await page.click(`#step-nav [data-step="${step}"]`)
      const offenders = await page.evaluate(() => {
        const bad = []
        for (const el of document.querySelectorAll('button, input, select, textarea')) {
          const rect = el.getBoundingClientRect()
          if (rect.width === 0 && rect.height === 0) continue
          if (rect.width < 43.5 || rect.height < 43.5) {
            bad.push({ tag: el.tagName, id: el.id, w: rect.width, h: rect.height })
          }
        }
        return bad
      })
      assert.deepEqual(offenders, [], `${viewport.width}x${viewport.height} step=${step}`)
      const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      assert.ok(noOverflow, `overflow ${viewport.width}x${viewport.height} step=${step}`)
    }
  }
})

test('SPEC-004-AC11 SPEC-004-AC21 SPEC-004-AC22 SPEC-004-AC23 SPEC-004-AC24 SPEC-004-AC25 SPEC-004-AC77 SPEC-004-AC80 SPEC-004-AC81 SPEC-004-AC82 SPEC-004-AC83 SPEC-004-AC84 로컬 제어', async t => {
  const { page, calls } = await createApp(t)
  await page.reload()
  await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  assert.equal(calls[0].path, '/api/devices')
  let addresses = { '10.0.0.1': '유선 LAN', '192.168.1.2': 'Wi-Fi' }
  let bound
  await page.route('**/api/pair', route => route.fulfill({ json: {addresses, bound, pin:'000123', qr:'test'} }))
  for (const button of await page.locator('.step-btn').all()) {
    await button.click()
    await page.click('#cc-btn')
    assert.ok(await page.isVisible('#pair') && await page.isVisible('#shutdown'))
    for (const el of await page.locator('#pair,#shutdown').all()) {
      const box = await el.boundingBox()
      assert.ok(box.width >= 44 && box.height >= 44)
    }
  }
  await page.click('#pair')
  await page.locator('#matrix').waitFor()
  assert.match(await page.innerText('#pairing'), /방화벽/)
  assert.match(await page.innerText('#adapter'), /유선 LAN.*Wi-Fi/s)
  const path = await page.getAttribute('#matrix','d')
  await page.selectOption('#adapter','192.168.1.2')
  assert.notEqual(await page.getAttribute('#matrix','d'), path)
  assert.match(await page.innerText('#address'), /192\.168\.1\.2/)
  assert.equal(await page.innerText('#pin'), '000123')
  for (const el of await page.locator('#pairing button,#adapter').all()) {
    const box = await el.boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44)
  }
  bound = '10.0.0.1'
  await page.click('#renew')
  await page.locator('#address').filter({ hasText: /10\.0\.0\.1/ }).waitFor()
  assert.ok(await page.locator('#adapter option').nth(1).isDisabled())
  bound = '127.0.0.1'
  await page.click('#renew')
  await page.getByText(/HTTPS 실행 주소/).waitFor()
  assert.ok(await page.isHidden('#pair-details'))
  bound = null
  addresses = {}
  await page.click('#renew')
  await page.getByText(/교회 내부망에 연결한 뒤/).waitFor()
  await page.keyboard.press('Escape')
  page.once('dialog', d => {
    assert.match(d.message(), /저장.*태블릿/)
    return d.dismiss()
  })
  await page.click('#cc-btn')
  await page.click('#shutdown')
  assert.equal(calls.filter(c=>c.path==='/api/shutdown').length,0)
  await page.route('**/api/shutdown', route => route.fulfill({json:{}}))
  await page.route('**/api/session', route => route.abort())
  page.once('dialog', d => d.accept())
  await page.click('#cc-btn')
  await page.click('#shutdown')
  await page.getByText(/종료 완료/).waitFor()
})

test('SPEC-004-AC65 SPEC-004-AC57 장치 응답 오류, 시간 초과, 빈 목록에서도 각각 한 번 복원', async t => {
  const { page } = await createApp(t)
  let count = 0
  await page.route('**/api/store', route => {
    count++
    return route.fulfill({json:{rooms:{a:{id:'a',room:sampleRoom('저장 공간 '+count)}}, profiles:{},state:{lastRoomId:'a'}}})
  })
  for (const body of ['"장치 조회 실패"\n', null, '{}\n']) {
    const before = count
    await page.route('**/api/devices', route => body ? route.fulfill({body}) : undefined)
    await page.click('#cc-btn')
    await page.click('#refresh')
    await page.locator('#title').filter({hasText:'저장 공간 '+(before+1)}).waitFor()
    assert.equal(count, before+1)
  }
  assert.match(await page.innerText('#auth'),/입력 장치 0개/)
})

test('SPEC-004-AC20 SPEC-004-AC26 SPEC-004-AC27 SPEC-004-AC35 SPEC-004-AC81 태블릿 인증 화면', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:375,height:740},hasTouch:true})
  page.setDefaultTimeout(4000)
  const attempts = []
  await page.route('http://localhost/**', route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/exchange') {
      attempts.push(route.request().postDataJSON())
      return route.fulfill({status:attempts.length===1 ? 401 : 200})
    }
    if (attempts.length === 2) return route.fulfill({contentType:'text/html; charset=utf-8',body:'연결 성공'})
    return route.fulfill({path:fileURLToPath(new URL('../pair.html',import.meta.url))})
  })
  await page.goto('http://localhost/#qr=test')
  await page.getByText(/새 코드 발급/).waitFor()
  assert.equal(page.url(),'http://localhost/')
  for (const el of await page.locator('input,button').all()) {
    const box = await el.boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44)
  }
  await page.fill('input','000012')
  await page.tap('button')
  await page.getByText('연결 성공').waitFor()
  assert.deepEqual(attempts,[{qr:'test'},{pin:'000012'}])
})

test('SPEC-004-AC36 SPEC-004-AC37 원격 터치로 네 작업 단계 이동과 편집', async t => {
  const {page,hooks} = await createApp(t, undefined, {viewport:{width:768,height:1024},tablet:true})
  hooks.session = 'remote'
  await page.reload()
  await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  await page.fill('#width','19')
  await page.press('#width','Enter')
  await page.tap('#step-nav [data-step=devices]')
  await page.fill('#profile-name','새 예배')
  for (const step of ['sound','main','room']) await page.tap('#step-nav [data-step='+step+']')
  assert.equal(await page.inputValue('#width'),'19')
  assert.equal(await page.inputValue('#profile-name'),'새 예배')
  assert.equal(await page.locator('#pair:visible,#shutdown:visible').count(),0)
})

test('SPEC-004-AC33 SPEC-004-AC76 발급 중 연속 클릭과 대화상자 재진입은 같은 응답을 사용한다', async t => {
  const { page } = await createApp(t)
  await page.reload()
  const renew = page.locator('#renew')
  const requests = []
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/pair', async route => {
    const fresh = route.request().postDataJSON().new
    requests.push(fresh)
    if (fresh) await pending
    const pin = fresh ? '222222' : '111111'
    await route.fulfill({ json: { addresses: { '10.0.0.1': 'Wi-Fi' }, pin, qr: pin } })
  })
  await page.click('#cc-btn')
  await page.click('#pair')
  await page.getByText('111111').waitFor()
  const first = await page.getAttribute('#matrix', 'd')
  const sent = page.waitForRequest('**/api/pair')
  await renew.evaluate(button => { button.click(); button.click() })
  await sent
  const disabled = await renew.isDisabled()
  await page.keyboard.press('Escape')
  await page.click('#cc-btn')
  await page.click('#pair')
  release()
  assert.ok(disabled)
  await page.getByText('222222').waitFor()
  assert.notEqual(await page.getAttribute('#matrix', 'd'), first)
  assert.deepEqual(requests, [false, true])
  assert.ok(await renew.isEnabled())
  await page.route('**/api/pair', route => route.abort())
  await renew.click()
  await page.getByText(/코드를 가져오지 못했습니다/).waitFor()
  assert.ok(await renew.isEnabled())
})

test('SPEC-007-AC4 SPEC-007-AC5 SPEC-006-AC1 SPEC-006-AC2 SPEC-006-AC3 테마와 전역 메뉴', async t => {
  const {page} = await createApp(t)
  const theme = () => page.evaluate(()=>document.body.classList.contains('light')?'light':'dark')
  assert.equal(await theme(),'dark')
  await page.fill('#width','21')
  await page.click('#ctx-btn')
  // SPEC-006-AC10 SPEC-006-AC11 SPEC-006-AC12 SPEC-006-AC13
  for (const id of ['room-select','profile-select','room-rename','profile-rename','ctx-room-save','ctx-profile-save']) {
    assert.ok(await page.isVisible('#'+id))
  }
  for (const id of ['room-delete','profile-delete']) assert.ok(await page.isDisabled('#'+id))
  await page.click('#cc-btn')
  assert.ok(await page.isHidden('#ctx-pop'))
  await page.click('#theme-toggle')
  assert.equal(await theme(),'light')
  assert.equal(await page.inputValue('#width'),'21')
  await page.keyboard.press('Escape')
  assert.ok(await page.isHidden('#cc-pop'))
  await page.click('#ctx-btn')
  await page.click('#next-step')
  assert.ok(await page.isHidden('#ctx-pop'))
  await page.reload()
  assert.equal(await theme(),'light')
  await page.evaluate(()=>localStorage.setItem('worship-theme-v1','invalid'))
  await page.reload()
  assert.equal(await theme(),'dark')
})

test('SPEC-007-AC3 SPEC-006-AC4 SPEC-006-AC5 SPEC-006-AC6 SPEC-006-AC7 SPEC-006-AC57 화면 경계와 조작 영역', async (t) => {
  const { page } = await createApp(t)
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  for (const width of [1280, 1201, 1200, 1081, 1080, 768, 375]) {
    await page.setViewportSize({ width, height: width === 768 ? 1024 : width === 375 ? 900 : 800 })
    for (const menu of ['ctx', 'cc']) {
      await page.click('#' + menu + '-btn')
      const pop = page.locator('#' + menu + '-pop')
      assert.ok(
        await pop.evaluate((e) => {
          const r = e.getBoundingClientRect()
          return (
            r.left >= 0 &&
            r.right <= innerWidth &&
            e.scrollWidth <= e.clientWidth &&
            [...e.querySelectorAll('button,select')].every((c) => c.offsetWidth >= 44 && c.offsetHeight >= 44)
          )
        }),
        menu + width,
      )
    }
    await page.keyboard.press('Escape')
    // SPEC-006-AC45 SPEC-006-AC46 SPEC-006-AC47 SPEC-006-AC52 SPEC-006-AC53
    for (const [step, grid] of Object.entries({
      room: '.room-layout',
      devices: '#devices',
      sound: '#sound-grid',
      main: '.summary-grid',
    })) {
      await page.click('#step-nav [data-step=' + step + ']')
      const boxes = await page
        .locator(grid + ' > *')
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))
      assert.equal(boxes[0].x === boxes[1].x, width <= 1080, step + width)
      if (width > 1080) {
        assert.ok(boxes.every((b) => Math.abs(b.height - boxes[0].height) < 1))
        // SPEC-007-AC1 SPEC-007-AC2 SPEC-007-AC111
        const ratio = step === 'room' ? 3 : step === 'main' ? 3 / 5 : 1
        assert.ok(Math.abs(boxes[0].width + 16 - ratio * (boxes[1].width + 16)) < 1)
        if (step === 'main') {
          assert.equal(boxes.length, 3)
          assert.ok(Math.abs(boxes[2].width + 16 - (boxes[1].width + 16) * 4 / 5) < 1)
        }
      }
      if (step === 'devices') {
        assert.equal(await page.locator('#bank-a .row').count(), 16)
        assert.equal(await page.locator('#bank-b .row').count(), 16)
        assert.equal(
          await page.evaluate(
            () =>
              document.querySelector('#bank-a').offsetLeft === document.querySelector('#bank-b').offsetLeft,
          ),
          width <= 1200,
        )
      }
      if (step === 'sound') assert.equal(await page.locator('#step-sound [data-summary]').count(), 0)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), step + width)
    }
  }
})

test('SPEC-006-AC14 SPEC-006-AC15 SPEC-006-AC16 SPEC-006-AC17 SPEC-006-AC18 SPEC-006-AC19 SPEC-006-AC20 예배 프로필 초안', async (t) => {
  for (const session of [null, 'local', 'remote']) {
    const { page, hooks, calls, getStore } = await createApp(t)
    if (session) {
      hooks.session = session
      await page.reload()
      await page.waitForSelector('#cc-btn[data-auth-state=ok]')
      if (session === 'local') {
        await page.click('#room-save')
        await page.locator('#message').filter({ hasText: '저장 완료' }).waitFor()
      }
    }
    // SPEC-006-AC21 SPEC-006-AC22 SPEC-006-AC23 SPEC-006-AC24 SPEC-006-AC29 SPEC-006-AC54 SPEC-006-AC55 SPEC-006-AC56
    await page.click('#step-nav [data-step=main]')
    assert.equal(await page.isVisible('.auth-alert'), !session)
    assert.equal(await page.isVisible('#main-pair'), session === 'local')
    assert.equal(await page.locator('.bottom-actions .primary:visible').count(), 0)
    assert.equal(await page.locator('.legend i').count(), 6)
    assert.equal(await page.locator('#step-main [data-step]').count(), 3)
    await page.click('#cc-btn')
    for (const id of ['pair', 'shutdown']) assert.equal(await page.isVisible('#' + id), session === 'local')
    if (session) assert.match(await page.innerText('#cc-auth'), /입력 장치 2개/)
    await page.click('#ctx-btn')
    await page.click('#profile-create')
    const submit = async (name) => {
      await page.fill('#profile-create-name', name)
      await page.click('#profile-create-form .primary')
    }
    for (const name of ['  ', '🎵'.repeat(61)]) {
      await submit(name)
      assert.match(await page.innerText('#profile-create-error'), /1~60자/)
    }
    const name = '🎵'.repeat(60)
    await submit(' ' + name + ' ')
    assert.match(await page.innerText('#global-status'), /초안/)
    assert.equal(
      await page.inputValue('#profile-room'),
      session === 'local' ? getStore().state.lastRoomId : '',
    )
    assert.equal(await page.inputValue('#profile-select'), '__draft__')
    assert.equal(calls.filter((c) => ['/api/x32', '/api/usb', '/api/mic'].includes(c.path)).length, 0)
    await page.click('#ctx-btn')
    await page.click('#profile-create')
    page.once('dialog', (d) => d.dismiss())
    await submit('교체')
    assert.ok(await page.isHidden('#profile-create-dialog'))
    assert.equal(await page.innerText('#ctx-profile'), name)
    await page.click('#step-main [data-step=sound]')
    // SPEC-006-AC27 SPEC-006-AC28 SPEC-006-AC44
    await page.click('#sound-save')
    if (!session) {
      assert.match(await page.innerText('#sound-note'), /인증 필요/)
      assert.equal(await page.inputValue('#profile-name'), name)
      continue
    }
    await page.click('#sound-go-devices')
    await page.click('#load')
    assert.match(await page.innerText('#note'), /실패/)
    await page.fill('#x32', '192.168.0.2')
    await page.selectOption('#usb', 'USB')
    await page.selectOption('#mic', 'UMIK')
    await page.click('#next-step')
    hooks.failProfileSave = true
    await page.click('#sound-save')
    await page.locator('#sound-note').filter({ hasText: '프로필 저장 실패' }).waitFor()
    assert.equal(await page.inputValue('#profile-name'), name)
    assert.ok(await page.isVisible('.auth-alert'))
    await page.click('#sound-save')
    await page.locator('#sound-note').filter({ hasText: '저장 완료' }).waitFor()
    assert.ok(await page.isHidden('.auth-alert'))
    assert.equal(getStore().profiles[getStore().state.lastProfileId].name, name)
    assert.doesNotMatch(await page.innerText('#footer-status'), /미저장/)
    await page.click('#next-step')
    // SPEC-007-AC11 SPEC-007-AC94
    await page.click('#main-check')
    await page.locator('#cc-summary').filter({ hasText: '3/3' }).waitFor()
  }
})

test('SPEC-006-AC48 SPEC-006-AC49 SPEC-006-AC50 SPEC-006-AC51 두 뱅크의 미터 정렬', async (t) => {
  const { page } = await createApp(t)
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  await page.click('#next-step')
  await page.fill('#x32', '192.168.0.2')
  await page.click('#check-x32')
  await page.waitForSelector('.level-bar:visible')
  const row = page.locator('#bank-b .row').nth(1)
  const pos = () => row.evaluate((e) => [e.offsetTop, e.offsetHeight])
  const before = await pos()
  await page.getByLabel('CH 01 역할').selectOption('기타 입력')
  assert.ok(
    await page
      .locator('.custom')
      .first()
      .evaluate((e) => e.offsetTop > e.parentNode.querySelector('select').offsetTop),
  )
  assert.deepEqual(await pos(), before)
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: width === 768 ? 1024 : 800 })
    for (const selector of ['.level-bar', '.level-text']) {
      const positions = await page
        .locator('#bank-a ' + selector + ':visible')
        .evaluateAll((els) => els.map((e) => e.offsetLeft))
      assert.ok(positions.length >= 2 && positions[0] === positions[1])
    }
  }
})

test('SPEC-006-AC58 SPEC-006-AC59 메뉴 저장과 이름 변경은 같은 저장본 및 미저장 편집을 유지한다', async (t) => {
  const { page, getStore } = await createApp(t)
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  const menu = async (id) => {
    await page.click('#ctx-btn')
    await page.click('#' + id)
  }
  const rename = async (kind, name) => {
    await menu(kind + '-rename')
    await page.fill('#rename-name', name)
    await page.click('#rename-form .primary')
    await page.waitForSelector('#rename-dialog', { state: 'hidden' })
  }
  await rename('room', '예배당')
  await menu('ctx-room-save')
  await page.locator('#message').filter({ hasText: '저장 완료' }).waitFor()
  const rid = getStore().state.lastRoomId
  assert.equal(getStore().rooms[rid].room.name, '예배당')
  await menu('profile-create')
  await page.fill('#profile-create-name', '예배')
  await page.click('#profile-create-form .primary')
  await rename('profile', '오전 예배')
  await page.click('#next-step')
  await page.fill('#x32', '192.168.0.2')
  await page.selectOption('#usb', 'USB')
  await page.selectOption('#mic', 'UMIK')
  await menu('ctx-profile-save')
  await page.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  const pid = getStore().state.lastProfileId
  assert.equal(getStore().profiles[pid].name, '오전 예배')
  await page.fill('#x32', '192.168.0.3')
  await page.click('#prev-step')
  await page.fill('#width', '20')
  await page.locator('#width').blur()
  await page.click('#step-nav [data-step=main]')
  await menu('room-rename')
  await page.fill('#rename-name', '  ')
  await page.click('#rename-form .primary')
  assert.match(await page.innerText('#rename-error'), /1~60/)
  await page.click('#rename-cancel')
  assert.equal(await page.innerText('#ctx-room'), '예배당')
  // SPEC-006-AC59 구버전에서 식별자 오류가 나도 전체 저장으로 편집 내용을 덮어쓰지 않는다.
  for (const [kind, collection, label] of [['room', 'rooms', '공간'], ['profile', 'profiles', '예배 프로필']]) {
    await page.route('**/api/store/' + collection + '/*/name', route =>
      route.fulfill({ status: 400, json: { error: label + ' 식별자가 올바르지 않습니다.' } }), { times: 1 })
    await menu(kind + '-rename')
    await page.fill('#rename-name', '변경 시도')
    await page.click('#rename-form .primary')
    await page.locator('#rename-error').filter({ hasText: '다시 실행' }).waitFor()
    assert.equal(await page.inputValue('#rename-name'), '변경 시도')
    await page.click('#rename-cancel')
  }
  await rename('room', '  본당  ')
  await rename('profile', '주일 1부')
  const { rooms, profiles } = getStore()
  assert.deepEqual(Object.keys(rooms), [rid])
  assert.deepEqual(Object.keys(profiles), [pid])
  assert.equal(rooms[rid].room.name, '본당')
  assert.equal(rooms[rid].room.width, 18)
  assert.equal(profiles[pid].name, '주일 1부')
  assert.equal(profiles[pid].roomId, rid)
  assert.equal(profiles[pid].settings.x32.ip, '192.168.0.2')
  assert.equal(await page.inputValue('#width'), '20')
  assert.equal(await page.inputValue('#x32'), '192.168.0.3')
  assert.match(await page.innerText('#footer-status'), /배치 미저장.*프로필 미저장/)
  assert.equal(await page.innerText('#ctx-profile'), '주일 1부')
  assert.equal(await page.textContent('#profile-room option:checked'), '본당')
  await menu('ctx-room-save')
  await page.locator('#global-status').filter({hasText:'저장 완료'}).waitFor()
  await menu('ctx-profile-save')
  await page.locator('#global-status').filter({hasText:'저장 완료'}).waitFor()
  assert.doesNotMatch(await page.innerText('#footer-status'), /미저장/)
  assert.equal(rooms[rid].room.width, 20)
  assert.equal(profiles[pid].settings.x32.ip, '192.168.0.3')
})

test('SPEC-007-AC6 SPEC-007-AC7 SPEC-007-AC8 SPEC-007-AC9 SPEC-007-AC10 SPEC-007-AC12 SPEC-007-AC13 SPEC-007-AC14 SPEC-007-AC15 SPEC-007-AC16 SPEC-007-AC17 SPEC-007-AC18 SPEC-007-AC19 SPEC-007-AC84 SPEC-007-AC88 SPEC-007-AC110 SPEC-007-AC111 실시간 선택과 세션 만료', async t => {
  const {page,hooks} = await createApp(t)
  hooks.session = 'remote'
  let expired = false
  const names = ['', '', '긴 채널 이름 '.repeat(12)]
  await page.route('**/api/monitor', route => route.fulfill(expired ? {status:401} : {json:{
    x32:{status:'연결됨', names, channels:[null,null,-12], detail:{eq:'ON','eq/1':'PEQ 1k +3 2'}},
    usb:{status:'장치 없음'},mic:{status:'권한 거부'}
  }}))
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  const go = step => page.click('#step-nav [data-step='+step+']')
  await go('main')
  await page.locator('#signal-status').filter({hasText:/연결됨.*장치 없음.*권한 거부/}).waitFor()
  assert.equal(await page.locator('#live-signals button').count(),3)
  assert.match(await page.innerText('#live-channels'),/역할/)
  assert.match(await page.innerText('#main-sound'),/현장.*온라인/)
  assert.ok(await page.isHidden('#main-pair'))
  assert.equal(await page.locator('#step-main .legend > *').count(),6)
  await page.click('#signal--2')
  assert.ok(await page.isHidden('#calibration'))
  await page.click('#step-main [data-step=devices]')
  for (const n of ['22','03','04']) await page.getByLabel('CH '+n+' 역할',{exact:true}).selectOption(n==='04'?'기타 입력':'리드 보컬')
  await page.getByLabel('CH 04 직접 입력 역할명').fill('   ')
  await page.getByLabel('CH 03 입력 이름').fill('미저장')
  await go('main')
  await page.locator('#signal-3').filter({hasText:/긴 채널 이름/}).waitFor()
  assert.deepEqual(await page.locator('#live-channels button').evaluateAll(nodes=>nodes.map(n=>n.id)),['signal-3','signal-22'])
  assert.equal((await page.innerText('#signal-22')).match(/CH 22/g).length,1)
  for (const width of [375,1081]) {
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if (width === 1081) {
      const box = await page.locator('#signal-3').evaluate(el => {
        const rect = s => el.querySelector(s).getBoundingClientRect()
        return { name: rect('strong'), value: rect('output'), meter: rect('meter') }
      })
      assert.ok(box.meter.top >= box.name.bottom - 1 && box.meter.top >= box.value.bottom - 1)
    }
  }
  await page.locator('#signal-3').press('Enter')
  assert.match(await page.innerText('#detail-title'),/긴 채널 이름/)
  await go('devices')
  await page.getByLabel('CH 03 역할',{exact:true}).selectOption('미할당')
  await go('main')
  assert.equal(await page.innerText('#detail-title'),'X32 현장')
  expired = true
  await page.locator('#signal-status').filter({hasText:/인증 필요/}).waitFor()
  await go('devices')
  assert.equal(await page.getByLabel('CH 03 입력 이름').inputValue(),'미저장')
})

test('SPEC-007-AC20 SPEC-007-AC21 SPEC-007-AC22 SPEC-007-AC23 SPEC-007-AC24 SPEC-007-AC27 SPEC-007-AC32 SPEC-007-AC33 SPEC-007-AC37 SPEC-007-AC38 SPEC-007-AC39 SPEC-007-AC40 SPEC-007-AC41 SPEC-007-AC46 SPEC-007-AC53 SPEC-007-AC55 SPEC-007-AC72 SPEC-007-AC85 SPEC-007-AC87 SPEC-007-AC112 방송·객석 상세와 대체 모드', async t => {
  const initial = {rooms:{a:{id:'a',room:sampleRoom()}},profiles:{},state:{lastRoomId:'a',lastProfileId:null}}
  const {page} = await createApp(t,initial)
  const detail = {eq:'ON', mix:'ON -5',dyn:'ON -20',insert:'PRE FX8',headamp:'+10 ON',preamp:'ON 80'}
  for (let i=1;i<=6;i++) detail['eq/'+i] = i === 1 ? 'PEQ 1.00k +3 2' : i === 2 ? 'PEQ 4k47 -2 1.5' : 'PEQ 1k +3 2'
  const buses = [11,12].map(number=>({number,detail,level:-12,gr:[-4]}))
  const reading = {rms:-18,peak:-5,clips:0}
  const snapshot = {
    x32:{status:'연결됨',detail,buses,gr:[-3],sends:['Bus 1 PRE'],rtaSource:'Bus 1 · 방송 버스와 불일치'},
    usb:{status:'수신 중',width:2,lufs:-16,rate:48000,readings:[reading,{...reading,rms:-21}],wave:[[[0,1]]]},
    mic:{status:'수신 중',readings:[reading],rate:48000,spl:[79,85,95]}
  }
  let pausePoll = false
  let releasePoll
  await page.route('**/api/monitor', async route => {
    if (pausePoll) await new Promise(resolve => { releasePoll = resolve })
    await route.fulfill({json:snapshot})
  })
  await page.route('**/api/calibration*', route=>route.fulfill({json:{}}))
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  await page.click('#next-step')
  await page.getByLabel('CH 01 역할',{exact:true}).selectOption('피아노')
  await page.click('#step-nav [data-step=main]')
  const wait = re=>page.locator('#live-detail').filter({hasText:re}).waitFor()
  const measureCanvas = () => page.locator('#live-detail canvas').evaluate(c=>{
    const ctx=c.getContext('2d'), r=c.getBoundingClientRect()
    const xs=[]
    for(let i=0;i<c.width;i++) if(ctx.getImageData(i,4,1,1).data[3]>127) xs.push(i)
    return {xs,scale:(r.width/c.width)/(r.height/c.height)}
  })
  for (const [width,id,bands] of [[1081,0,6],[375,1,4]]) {
    await page.setViewportSize({width,height:900})
    await page.click('#signal-'+id)
    await wait(/1000 Hz/)
    await wait(/4470 Hz/)
    assert.equal((await page.innerText('#live-detail')).match(/PEQ/g).length,bands)
    const {xs,scale} = await measureCanvas()
    assert.ok(Math.abs(scale-1)*10<=1)
    assert.equal(xs.length,4)
    const gaps=xs.slice(1).map((x,i)=>x-xs[i])
    assert.ok(Math.max(...gaps)-Math.min(...gaps)<=1)
  }
  pausePoll = true
  await page.setViewportSize({width:1280,height:900})
  const resized = await measureCanvas()
  assert.ok(Math.abs(resized.scale-1)*10<=1)
  pausePoll = false
  releasePoll?.()
  await wait(/HA Gain.*\+10 ON.*HPF.*ON 80.*Bus 1 PRE.*개별 원음 제외/s)
  await page.click('#signal--1')
  await wait(/\+3.0 dB.*−14 LUFS 대비 -2.0 LU.*Bus 11.*GR.*-4.0.*YouTube/s)
  snapshot.usb.readings[1].rms='−∞'
  await wait(/오른쪽 무음/)
  snapshot.usb={status:'장치 없음'}
  await wait(/X-USB 연결 필요.*OSC 대체 모드.*방송 버스와 불일치/s)
  assert.doesNotMatch(await page.innerText('#live-detail'),/-16.0 LUFS/)
  snapshot.x32={status:'응답 없음'}
  await page.click('#signal--2')
  await wait(/단일 지점.*저역 비중 6.0 dB.*USB 시리얼/s)
  assert.ok(await page.isVisible('#calibration'))
  snapshot.mic={status:'장치 없음'}
  await wait(/상대 측정/)
  assert.equal(await page.locator('#step-main meter').count(),0)
  assert.doesNotMatch(await page.innerText('#live-detail'),/dBA/)
})

test('SPEC-007-AC54 SPEC-007-AC70 SPEC-007-AC73 위치 미지정·복수 위치 및 이탈 후 지연 응답', async t => {
  for (const count of [0,2]) {
    const room = sampleRoom()
    room.items.pop()
    for(let i=0;i<count;i++) room.items.push({type:'mic',x:6+i*3,y:9,w:.8,h:.8,angle:0})
    const {page} = await createApp(t,{rooms:{a:{id:'a',room}},profiles:{},state:{lastRoomId:'a',lastProfileId:null}})
    let release
    const pending = new Promise(resolve=>release=resolve)
    await page.route('**/api/monitor', async route=>{
      const req = route.request().postDataJSON()
      if(req.stop) return route.fulfill({json:{}})
      await pending
      await route.fulfill({json:{x32:{status:'연결됨'},mic:{status:'미설정'},usb:{status:'미설정'}}})
    })
    await page.reload()
    await page.waitForSelector('#cc-btn[data-auth-state=ok]')
    await page.click('#step-nav [data-step=main]')
    await page.click('#signal--2')
    assert.match(await page.innerText('#live-detail'),count===0?/위치 미지정/:/복수 위치/)
    if (!count) await page.locator('#signal-status').filter({hasText:/연동 프로그램 연결 실패/}).waitFor()
    await page.click('#prev-step')
    release()
    await page.click('#next-step')
    await page.locator('#signal-status').filter({hasText:/연결됨/}).waitFor()
    assert.equal(await page.innerText('#detail-title'),'X32 현장')
  }
})

test('SPEC-008-AC9 SPEC-008-AC10 SPEC-008-AC11 pagehide 후 visibilitychange 복귀·중복 차단·재선택 지연 응답 무시·만료/타단계 비재개', async t => {
  const {page,hooks} = await createApp(t)
  hooks.session = 'remote'
  let calls = 0
  let expired = false
  let holdNext = false
  let holdNewCh1 = false
  let releaseStale, releaseNewCh1
  const staleGate = new Promise(r => { releaseStale = r })
  const newCh1Gate = new Promise(r => { releaseNewCh1 = r })
  await page.route('**/api/monitor', async route => {
    const req = route.request().postDataJSON()
    if (req.stop) return route.fulfill({json:{}})
    calls++
    if (expired) return route.fulfill({status:401})
    if (holdNext) {
      holdNext = false
      await staleGate
      return route.fulfill({json:{
        x32:{status:'연결됨', names:['채널1','채널2'], channels:[-5,-6], detail:{mix:'STALE'}},
        usb:{status:'수신 중', readings:[{rms:-18,peak:-10,clips:0}], seq:1, drops:0, workerId:1},
        mic:{status:'수신 중', readings:[{rms:-25,peak:-20,clips:0}], seq:1, drops:0, workerId:2}
      }})
    }
    if (holdNewCh1 && req.channel === 1) {
      holdNewCh1 = false
      await newCh1Gate
    }
    await route.fulfill({json:{
      x32:{status:'연결됨', names:['채널1','채널2'], channels:[-5,-6], detail:{mix:'FRESH-' + req.channel}},
      usb:{status:'수신 중', readings:[{rms:-18,peak:-10,clips:0}], seq:calls, drops:0, workerId:1},
      mic:{status:'수신 중', readings:[{rms:-25,peak:-20,clips:0}], seq:calls, drops:0, workerId:2}
    }})
  })
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  await page.click('#next-step')
  await page.getByLabel('CH 01 역할',{exact:true}).selectOption('피아노')
  await page.getByLabel('CH 02 역할',{exact:true}).selectOption('리드 보컬')
  await page.click('#step-nav [data-step=main]')
  await page.locator('#signal-1').waitFor()
  await page.click('#signal-1')
  await page.locator('#live-detail').filter({hasText:/FRESH-1/}).waitFor()
  // AC9(단독): pagehide 후 visibilitychange 단독 복귀 시 pageshow 없이도 1회 재개
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  const afterHide1 = calls
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.locator('#live-detail').filter({hasText:/FRESH-1/}).waitFor()
  assert.ok(calls > afterHide1)
  // AC9(동반) + AC10 + M9: pagehide → visibilitychange+pageshow 동반 1회만 재개, CH 1→CH 2→CH 1 재선택 시 이전 CH 1 지연 응답 차단
  holdNext = true
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  const afterHide2 = calls
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
  })
  await page.waitForTimeout(80)
  assert.equal(calls, afterHide2 + 1)
  assert.equal(await page.innerText('#detail-title'), 'CH 01')
  await page.click('#signal-2')
  holdNewCh1 = true
  await page.click('#signal-1')
  releaseStale()
  await page.waitForTimeout(80)
  // 새 CH 1 응답 보류 중에도 이전 CH 1 지연 응답(STALE)이 표시되지 않음 (M9, AC10, AC17)
  assert.doesNotMatch(await page.innerText('#live-detail'), /STALE/)
  releaseNewCh1()
  await page.locator('#live-detail').filter({hasText:/FRESH-1/}).waitFor()
  // AC11: 다른 작업 단계에서 복귀 시 메인화면 조회 비재개
  await page.click('#step-nav [data-step=devices]')
  const beforeOther = calls
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
  })
  await page.waitForTimeout(350)
  assert.equal(calls, beforeOther)
  // AC11 + M10: 401 만료 후 모든 요청 집계로 폴링 완전 중단 확인
  await page.click('#step-nav [data-step=main]')
  expired = true
  await page.locator('#signal-status').filter({hasText:/인증 필요/}).waitFor()
  const beforeExpired = calls
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
  })
  await page.waitForTimeout(600)
  assert.equal(calls, beforeExpired)
})

test('SPEC-008-AC17 SPEC-008-AC21 SPEC-008-AC22 SPEC-008-AC23 보정 경합·양방향 안내·즉시 제거 및 정확한 화면별 계측', async t => {
  const {page} = await createApp(t)
  let micState = {status:'수신 중', rate:48000, readings:[{rms:-25,peak:-22,clips:0}], bands:Array(31).fill(-60), calibration:'확인 필요', seq:1, drops:0, workerId:10}
  let calDetail = {UMIK:{name:'umik.txt', offset:119.5}}
  let x32State = {status:'연결됨', names:['보컬'], channels:[-10], detail:{mix:'ON -5'}, gr:[-2]}
  let usbState = {status:'수신 중', rate:48000, readings:[{rms:-18,peak:-10,clips:0},{rms:-18,peak:-10,clips:0}], seq:1, drops:0, workerId:1}
  let holdInitialGet = false
  let failMonitor = false
  let releaseInitialGet
  const initialGetGate = new Promise(r => { releaseInitialGet = r })
  // H3 & M1 검증용 시퀀스: 정상(1), 반복(1), 오류(readings 없음, seq=2→갱신 제외), 건너뜀(4), 동일워커 역순(2→무시), 워커재시작(workerId=2, seq=1→resets=1), 새워커(2)
  const usbEvents = [
    {status:'수신 중', readings:usbState.readings, seq:1, drops:0, workerId:1},
    {status:'수신 중', readings:usbState.readings, seq:1, drops:0, workerId:1},
    {status:'분석 지연 · 표본 누락', seq:2, drops:1, workerId:1},
    {status:'수신 중', readings:usbState.readings, seq:4, drops:1, workerId:1},
    {status:'수신 중', readings:usbState.readings, seq:2, drops:1, workerId:1},
    {status:'수신 중', readings:usbState.readings, seq:1, drops:0, workerId:2},
    {status:'수신 중', readings:usbState.readings, seq:2, drops:0, workerId:2},
  ]
  let idx = 0
  await page.route('**/api/calibration*', async route => {
    const req = route.request()
    if (req.method() === 'GET') {
      if (holdInitialGet) {
        holdInitialGet = false
        await initialGetGate
        return route.fulfill({json:{UMIK:{name:'old.txt', offset:119.5}}})
      }
      return route.fulfill({json:calDetail})
    }
    const body = req.postDataJSON()
    if (body.action === 'apply') {
      calDetail = {UMIK:{name:'umik.txt', offset:body.offset}}
      micState = {...micState, spl:[79,85,95], calibration:'보정 적용'}
      return route.fulfill({json:{name:'umik.txt', offset:body.offset}})
    }
    if (body.action === 'register') {
      calDetail = {UMIK:{name:body.name, offset:null}}
      delete micState.spl
      micState.calibration = '확인 필요'
      return route.fulfill({json:{name:body.name, offset:null}})
    }
    calDetail = {}
    delete micState.spl
    micState.calibration = '미등록'
    return route.fulfill({json:{name:null, offset:null}})
  })
  await page.route('**/api/monitor', route => {
    const req = route.request().postDataJSON()
    if (req.stop) return route.fulfill({json:{}})
    if (failMonitor) return route.fulfill({status:500})
    const usb = usbEvents[Math.min(idx++, usbEvents.length - 1)]
    return route.fulfill({json:{
      x32:x32State,
      usb:{...usb, rate:48000},
      mic:{...micState},
    }})
  })
  await page.reload()
  await page.waitForSelector('#cc-btn[data-auth-state=ok]')
  await page.click('#next-step')
  await page.selectOption('#mic', 'UMIK')
  await page.getByLabel('CH 01 역할',{exact:true}).selectOption('리드 보컬')
  await page.click('#step-nav [data-step=main]')
  await page.click('#signal--2')
  // AC22: 입력란 비어 있고 직전 K 참고값 표시, 자동 적용 금지
  await page.locator('#cal-ref').filter({hasText:/119\.5 dB/}).waitFor()
  assert.equal(await page.inputValue('#cal-offset'), '')
  assert.match(await page.innerText('#live-detail'), /확인 필요 · 상대 측정/)
  // AC21 + M2: 적용 → 재연결/누락(spl 소멸) → 복구(spl 복원) → 통신 실패 시 보정 안내 양방향 동기화
  await page.fill('#cal-offset', '119.5')
  await page.click('#cal-apply')
  await page.locator('#cal-message').filter({hasText:'보정 적용'}).waitFor()
  await page.locator('#live-detail').filter({hasText:/dBA/}).waitFor()
  const beforeMissing = (await page.evaluate(() => window.monitorMetrics())).mic.splMissing
  delete micState.spl
  micState.calibration = '확인 필요'
  await page.locator('#live-detail').filter({hasText:/확인 필요 · 상대 측정/}).waitFor()
  assert.notEqual(await page.innerText('#cal-message'), '보정 적용')
  // H3: 동일 seq에서도 spl이 없으면 splMissing이 실제 증가함
  const afterMissing = (await page.evaluate(() => window.monitorMetrics())).mic.splMissing
  assert.ok(afterMissing > beforeMissing)
  // M2: 정상 복구 시 보정 안내 복원, 통신 실패(latest 소멸) 시 '보정 적용' 제거
  micState = {...micState, spl:[79,85,95], calibration:'보정 적용'}
  await page.locator('#cal-message').filter({hasText:'보정 적용'}).waitFor()
  failMonitor = true
  await page.locator('#signal-status').filter({hasText:/연동 프로그램 연결 실패/}).waitFor()
  assert.notEqual(await page.innerText('#cal-message'), '보정 적용')
  failMonitor = false
  await page.locator('#cal-message').filter({hasText:'보정 적용'}).waitFor()
  // Low-1: 파일 미선택 등록 검증 실패가 지연 중인 초기 GET을 무효화하지 않음
  let releaseInitialGet1
  const gate1 = new Promise(r => { releaseInitialGet1 = r })
  const holdOnce = async route => {
    const req = route.request()
    if (req.method() === 'GET') {
      await page.unroute('**/api/calibration*', holdOnce)
      await gate1
      return route.fulfill({json:{UMIK:{name:'old.txt', offset:119.5}}})
    }
    return route.fallback()
  }
  await page.route('**/api/calibration*', holdOnce)
  await page.click('#step-nav [data-step=devices]')
  await page.click('#step-nav [data-step=main]')
  await page.click('#signal--2')
  await page.click('#cal-register')
  await page.locator('#cal-message').filter({hasText:/선택/}).waitFor()
  releaseInitialGet1()
  await page.locator('#cal-ref').filter({hasText:/119\.5 dB/}).waitFor()
  assert.equal(await page.innerText('#cal-name'), 'old.txt')
  // 3차 리뷰: 파일 읽기 중에는 제거 클릭이 차단돼 등록/제거 순서 역전이 발생하지 않음
  await page.evaluate(() => {
    const input = document.getElementById('cal-file')
    const dt = new DataTransfer()
    const file = new File(['Sens Factor =-0.456dB\n10 0\n1000 0\n'], 'new.txt', { type: 'text/plain' })
    const orig = file.arrayBuffer.bind(file)
    file.arrayBuffer = () => new Promise(resolve => { window.__resumeRead = () => resolve(orig()) })
    dt.items.add(file)
    input.files = dt.files
  })
  await page.click('#cal-register')
  await page.click('#cal-remove')
  await page.evaluate(() => window.__resumeRead())
  await page.locator('#cal-name').filter({hasText:'new.txt'}).waitFor()
  // H1 + AC23: 실제 제거 실행 후 지연된 초기 GET 도착해도 이전 파일명과 K 미복원
  holdInitialGet = true
  await page.click('#step-nav [data-step=devices]')
  await page.click('#step-nav [data-step=main]')
  await page.click('#signal--2')
  await page.click('#cal-remove')
  await page.locator('#cal-name').filter({hasText:'미등록'}).waitFor()
  releaseInitialGet()
  await page.waitForTimeout(80)
  assert.equal(await page.innerText('#cal-name'), '미등록')
  assert.ok(await page.isHidden('#cal-ref'))
  // H3(기준 보존): 마지막 이벤트 고정 후 monitorMetrics(true) 호출 시 동일 seq 반복은 신규 갱신 0회
  idx = usbEvents.length - 1
  await page.waitForTimeout(300)
  const repeatCur = await page.evaluate(() => window.monitorMetrics(true).usb.lastSeq)
  assert.equal(repeatCur, 2)
  await page.waitForTimeout(320)
  assert.equal((await page.evaluate(() => window.monitorMetrics())).usb.updates, 0)
  // H3 + M1: usbEvents 전체 소화(새 워커 시작부터) — 유효 갱신 4회(seq 1,4 + 새워커 1,2), resets=1, lastSeq=2, workerId=2
  await page.click('#step-nav [data-step=devices]')
  idx = 0
  await page.click('#step-nav [data-step=main]')
  await page.waitForTimeout(2100)
  const m = await page.evaluate(() => window.monitorMetrics())
  assert.equal(m.usb.workerId, 2)
  assert.equal(m.usb.resets, 1)
  assert.equal(m.usb.updates, 4)
  assert.equal(m.usb.lastSeq, 2)
  assert.equal(m.usb.drops, 1)
  // AC17: 선택 변경·신호 단절 시 이전 표시 즉시 제거
  await page.click('#signal-1')
  await page.locator('#live-detail').filter({hasText:/ON -5/}).waitFor()
  x32State = {status:'응답 없음'}
  await page.locator('#live-detail').filter({hasText:/확인 불가/}).waitFor()
})
