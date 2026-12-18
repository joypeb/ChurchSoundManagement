import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

async function setup(t) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 768, height: 1024 }, hasTouch: true })
  page.setDefaultTimeout(4500)
  const calls = []
  let store = { rooms: {}, profiles: {}, state: { lastRoomId: null, lastProfileId: null } }
  let failNextSave = false
  await page.route('http://localhost/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (!path.startsWith('/api/')) {
      const target = path === '/' || path === '/inputs.html' ? '/index.html' : path
      return route.fulfill({ path: fileURLToPath(new URL('..' + target, import.meta.url)) })
    }
    if (path === '/api/session') return route.fulfill({json:'remote'})
    calls.push(path)
    assert.equal(req.headers().authorization, undefined)
    if (path === '/api/store') return route.fulfill({ json: store })
    if (path.startsWith('/api/store/profiles/') && req.method() === 'PUT') {
      if (failNextSave) {
        failNextSave = false
        return route.fulfill({ status: 500, json: { error: '저장 공간 오류' } })
      }
      const id = path.slice('/api/store/profiles/'.length)
      const body = req.postDataJSON()
      if (!body.soundGoal) return route.fulfill({ status: 400, json: { error: '소리 목표를 입력하세요.' } })
      store.profiles[id] = {
        id,
        name: body.name,
        roomId: body.roomId ?? null,
        settings: {
          x32: { ip: body.settings.x32.ip },
          usb: { ...body.settings.usb },
          mic: { device: body.settings.mic.device },
          channels: body.settings.channels,
        },
        soundGoal: body.soundGoal,
      }
      store.state.lastProfileId = id
      return route.fulfill({ json: store })
    }
    if (path === '/api/store/state' && req.method() === 'PUT') {
      Object.assign(store.state, req.postDataJSON())
      return route.fulfill({ json: store })
    }
    const response = { devices: { USB: 2, UMIK: 1 }, usb: '장치 점유', mic: '수신 중', x32: '연결됨' }[
      path.slice(5)
    ]
    return route.fulfill({
      body: JSON.stringify(response) + '\n' + (path.endsWith('x32') ? JSON.stringify([-6]) + '\n' : ''),
    })
  })
  await page.goto('http://localhost/inputs.html')
  // SPEC-004-AC37 SPEC-004-AC79 SPEC-004-AC86
  assert.equal(await page.locator('#token, #pair:visible, #shutdown:visible').count(), 0)
  await page.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  assert.match(await page.textContent('#cc-auth'), /인증 완료 · 입력 장치 2개/)
  await page.selectOption('#usb', 'USB')
  await page.selectOption('#mic', 'UMIK')
  await page.fill('#x32', '192.168.0.2')
  return { page, calls, getStore: () => store, setFailNextSave: (v) => (failNextSave = v) }
}

test('SPEC-002-AC1 SPEC-002-AC2 SPEC-002-AC5 SPEC-002-AC8 SPEC-002-AC9 SPEC-002-AC10 SPEC-002-AC25 SPEC-002-AC28 SPEC-002-AC30 SPEC-002-AC31 SPEC-002-AC32 SPEC-002-AC33 SPEC-002-AC35 SPEC-002-AC38 SPEC-002-AC39 연결 확인', async (t) => {
  const { page: p, calls } = await setup(t)
  for (const ip of ['1.2.3', '1.2.3.256', '01.2.3.4', ' 1.2.3.4']) {
    await p.fill('#x32', ip)
    assert.ok(await p.isDisabled('#check-x32'))
  }
  await p.fill('#x32', '0.1.2.255')
  assert.deepEqual(calls.filter((c) => !c.startsWith('/api/store')), ['/api/devices'])
  await p.click('#check')
  await p.getByText('-6 dBFS', { exact: true }).waitFor()
  await p
    .locator('#status-usb')
    .filter({ hasText: /장치 점유.*\d\d:\d\d:\d\d/ })
    .waitFor()
  assert.equal(await p.innerText('#check-usb'), '재시도')
  await p.fill('#x32', '1.2.3.4')
  assert.equal(await p.innerText('#status-x32'), '미확인')
  assert.match(await p.innerText('#status-mic'), /수신 중/)
  assert.equal(await p.locator('.level').first().innerText(), '확인 불가')
  await p.fill('#right', '3')
  await p.click('#check')
  assert.match(await p.innerText('#status-usb'), /입력 오류/)
  await p.fill('#right', '1')
  await p.click('#save')
  assert.match(await p.innerText('#note'), /실패/)
  await p.route('**/api/x32', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    await route.fulfill({ body: '"연결됨"\n' })
  })
  await p.click('#check-x32')
  assert.equal(await p.innerText('#status-x32'), '확인 중')
  await p.fill('#x32', '')
  await p.waitForTimeout(400)
  assert.equal(await p.innerText('#status-x32'), '미확인')
})

test('SPEC-002-AC11 SPEC-002-AC12 SPEC-002-AC13 SPEC-002-AC14 SPEC-002-AC15 SPEC-002-AC26 SPEC-002-AC34 SPEC-002-AC42 SPEC-002-AC43 SPEC-002-AC44 역할', async (t) => {
  const { page: p } = await setup(t)
  const rows = p.locator('#rows .row:visible')
  assert.equal(await rows.count(), 32)
  const role = p.getByLabel('CH 01 역할')
  assert.deepEqual(
    await role.locator('option').allTextContents(),
    '미할당,리드 보컬,서브 보컬,어쿠스틱 기타,일렉 기타,베이스,피아노,세컨 피아노,드럼,기타 입력'.split(','),
  )
  const name = p.getByLabel('CH 32 입력 이름')
  await name.fill('a'.repeat(41))
  assert.equal((await name.inputValue()).length, 40)
  await role.selectOption('기타 입력')
  const custom = p.getByLabel('CH 01 직접 입력 역할명')
  for (const text of ['   ', '가'.repeat(41)]) {
    await custom.fill(text)
    await p.click('#save')
    assert.match(await p.innerText('#note'), /역할명/)
  }
  await role.selectOption('피아노')
  assert.equal(await custom.inputValue(), '')
  await p.getByLabel('CH 02 역할').selectOption('피아노')
  await p.selectOption('#filter', '할당됨')
  assert.equal(await rows.count(), 2)
  await p.selectOption('#filter', '미할당')
  assert.equal(await rows.count(), 30)
})

test('SPEC-002-AC16 SPEC-002-AC17 SPEC-002-AC18 SPEC-002-AC19 SPEC-002-AC20 SPEC-002-AC21 SPEC-002-AC36 SPEC-002-AC37 SPEC-003-AC42 저장과 복원 및 기존 브라우저 데이터 보존', async (t) => {
  const { page: p, calls, getStore, setFailNextSave } = await setup(t)
  await p.evaluate(() => localStorage.setItem('device-inputs-v1', '{"legacy":true}'))
  await p.click('#load')
  assert.match(await p.innerText('#note'), /실패/)
  const role = p.getByLabel('CH 01 역할')
  await role.selectOption('기타 입력')
  const custom = p.getByLabel('CH 01 직접 입력 역할명')
  await custom.fill(' 비올라 ')
  await p.click('#save')
  await p.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  const savedProfile = () => {
    const id = getStore().state.lastProfileId
    return structuredClone(getStore().profiles[id])
  }
  const original = savedProfile()
  assert.deepEqual(Object.keys(original.settings).sort(), ['channels', 'mic', 'usb', 'x32'])
  await role.selectOption('드럼')
  await p.fill('#x32', '')
  await p.click('#save')
  assert.deepEqual(savedProfile(), original)
  p.once('dialog', (d) => d.accept())
  await p.click('#load')
  await p
    .locator('#status-mic')
    .filter({ hasText: /수신 중/ })
    .waitFor()
  assert.equal(await custom.inputValue(), '비올라')
  assert.equal(calls.filter((x) => x === '/api/x32').length, 1)
  setFailNextSave(true)
  await role.selectOption('베이스')
  await p.click('#save')
  await p.locator('#note').filter({ hasText: /실패/ }).waitFor()
  assert.deepEqual(savedProfile(), original)
  const badId = getStore().state.lastProfileId
  getStore().profiles[badId].settings = {}
  await p.click('#cc-btn')
  await p.click('#refresh')
  await p.locator('#note').filter({ hasText: /불러오기 실패/ }).waitFor()
  assert.equal(await role.inputValue(), '베이스')
  assert.equal(await p.evaluate(() => localStorage.getItem('device-inputs-v1')), '{"legacy":true}')
})

test('SPEC-002-AC24 SPEC-002-AC27 SPEC-002-AC40 SPEC-002-AC45 인증과 장치 제거 및 태블릿 화면', async (t) => {
  const { page: p } = await setup(t)
  await p.click('#save')
  await p.locator('#note').filter({ hasText: '저장 완료' }).waitFor()
  await p.route('**/api/devices', (route) => route.fulfill({ body: '{"USB":2}\n' }))
  await p.click('#cc-btn')
  await p.click('#refresh')
  await p.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  assert.match(await p.textContent('#cc-auth'), /인증 완료 · 입력 장치 1개/)
  await p.locator('#status-mic').filter({ hasText: /장치 없음/ }).waitFor()
  assert.equal(await p.inputValue('#mic'), 'UMIK')
  await p.route('**/api/x32', route => route.fulfill({status:401}))
  await p.click('#check-x32')
  await p.locator('#status-x32').filter({ hasText: '인증 필요' }).waitFor()
  await p.unroute('**/api/x32')
  await p.click('#cc-btn')
  await p.click('#refresh')
  await p.locator('#cc-btn[data-auth-state="ok"]').waitFor()
  await p.route('**/api/x32', () => {})
  await p.click('#check-x32')
  await p.locator('#status-x32').filter({ hasText: '연동 프로그램 연결 실패' }).waitFor()
  for (const width of [1280, 768, 375]) {
    await p.setViewportSize({ width, height: 900 })
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width))
  }
})

test('SPEC-002-AC10 SPEC-002-AC35 미터가 만료되어도 마지막 제어 확인 결과는 유지한다', async (t) => {
  const { page: p } = await setup(t)
  await p.click('#check-x32')
  await p.getByText('-6 dBFS', { exact: true }).waitFor()
  await p.locator('.level').first().filter({ hasText: '확인 불가' }).waitFor()
  assert.match(await p.innerText('#status-x32'), /연결됨/)
})

test('SPEC-004-AC88 장치 조회가 401이면 복원을 중단한다', async (t) => {
  const { page: p, calls } = await setup(t)
  await p.route('**/api/devices', route => route.fulfill({status:401}))
  calls.length = 0
  await p.click('#cc-btn')
  await p.click('#refresh')
  await p.locator('#auth').filter({hasText:/인증 필요/}).waitFor()
  assert.deepEqual(calls, [])
})

test('SPEC-002-AC7 SPEC-002-AC24 헤더 응답 후 늦게 전달된 무수신 결과를 표시한다', async (t) => {
  const { page: p } = await setup(t)
  await p.evaluate(() => {
    window.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(new TextEncoder().encode('"3초간 데이터 없음"\n'))
          controller.close()
        }, 3400)
      },
    }))
  })
  await p.click('#check-usb')
  await p.locator('#status-usb').filter({ hasText: '3초간 데이터 없음' }).waitFor()
})
