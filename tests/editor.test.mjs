import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { before, after, test } from 'node:test'
import { chromium } from 'playwright'

const server = createServer(async ({ url }, response) => {
  const path = url === '/' || url === '/inputs.html' ? 'index.html' : url.slice(1)
  if (
    !['index.html', 'app.css', 'dist/app.js', 'dist/monitor.js', 'dist/qr.js', 'dist/editor.js', 'dist/inputs.js', 'dist/model.js', 'dist/sound.js', 'dist/store.js'].includes(
      path,
    )
  ) {
    return response.writeHead(404).end()
  }
  try {
    const bytes = await readFile(new URL('../' + path, import.meta.url))
    const mime = path.endsWith('.js')
      ? 'text/javascript; charset=utf-8'
      : path.endsWith('.css')
        ? 'text/css; charset=utf-8'
        : 'text/html; charset=utf-8'
    response.writeHead(200, { 'Content-Type': mime }).end(bytes)
  } catch {
    response.writeHead(500).end()
  }
})
let browser
before(async () => {
  browser = await chromium.launch()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
})
after(async () => {
  server.close()
  await browser?.close()
})

async function editor(t, tablet = false) {
  const page = await browser.newPage({
    viewport: tablet ? { width: 768, height: 1024 } : { width: 1280, height: 720 },
    hasTouch: tablet,
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  page.setDefaultTimeout(5000)
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForSelector('.item')
  return page
}

async function create(page, width, depth) {
  await page.click('#ctx-btn')
  await page.click('#create')
  await page.fill('[name=width]', String(width))
  await page.fill('[name=depth]', String(depth))
  await page.click('#form .primary')
}

async function save(page) {
  const download = page.waitForEvent('download')
  await page.click('#ctx-btn')
  await page.click('#room-export')
  return JSON.parse(await readFile(await (await download).path(), 'utf8'))
}

function load(page, layout) {
  return page.setInputFiles('#file', {
    name: '배치.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof layout === 'string' ? layout : JSON.stringify(layout)),
  })
}

async function enter(page, selector, value) {
  await page.fill(selector, String(value))
  await page.locator(selector).blur()
}

async function drag(page, selector, dx, dy, during) {
  const { x, y, scale } = await page.locator(selector).evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      scale: el.ownerSVGElement.getScreenCTM().a,
    }
  })
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx * scale, y + dy * scale)
  await during?.()
  await page.mouse.up()
}

test('SPEC-001-AC1 SPEC-001-AC2 SPEC-001-AC3 예시에서 빈 공간을 생성하고 모서리로 늘린다', async (t) => {
  const page = await editor(t)
  assert.match(await page.textContent('#title'), /본당/)
  assert.equal(await page.inputValue('#width'), '18')
  assert.equal(await page.inputValue('#depth'), '14')
  assert.equal(new Set((await save(page)).items.map((item) => item.type)).size, 6)
  await create(page, 12, 8)
  assert.equal(await page.locator('.item').count(), 0)
  assert.equal(await page.inputValue('#width'), '12')
  assert.equal(await page.inputValue('#depth'), '8')
  await drag(page, '[data-action=room][data-index="2"]', 3, 0)
  assert.equal(await page.inputValue('#width'), '15')
})

test('SPEC-001-AC7 SPEC-001-AC8 SPEC-001-AC27 무대 위 모니터 스피커 이동과 선택 삭제', async (t) => {
  const page = await editor(t)
  await create(page, 12, 8)
  await page.locator('nav button').filter({ hasText: '무대' }).click()
  await enter(page, '#w', 4)
  await drag(page, '[data-action=resize][data-index="2"]', 1, 0)
  assert.equal(await page.inputValue('#w'), '5')
  const stage = (await save(page)).items[0]
  for (const key of ['Delete', 'Backspace', 'button']) {
    await page.locator('nav button').filter({ hasText: '모니터' }).click()
    await drag(page, '.item.active', 1, 0)
    const { items } = await save(page)
    assert.deepEqual(items[0], stage)
    assert.equal(items[1].type, 'monitor')
    assert.ok(Math.abs(items[1].x - 7) < 0.001)
    assert.equal(items[1].y, 4)
    await page.focus('#x')
    await page.keyboard.press('Delete')
    assert.equal(await page.locator('.item').count(), 2)
    await page.locator('#x').blur()
    if (key === 'button') await page.click('#remove')
    else await page.keyboard.press(key)
    assert.deepEqual((await save(page)).items, [stage])
  }
})

test('SPEC-001-AC10 SPEC-001-AC31 직접 입력한 각도와 정면 방향을 표시한다', async (t) => {
  const page = await editor(t)
  await page.locator('nav button').filter({ hasText: '주 스피커' }).click()
  for (const [input, display] of [
    [89, 89],
    [359, -1],
    [-180, 180],
    [360, 0],
    [89.5, 89.5],
  ]) {
    await enter(page, '#angle', input)
    assert.equal(await page.inputValue('#angle'), String(display))
    assert.ok((await page.textContent('#overlay')).includes(display + '°'))
    const beam = page.locator('#overlay [clip-path] g[transform]')
    assert.ok((await beam.getAttribute('transform')).includes('rotate(' + ((input + 360) % 360) + ')'))
    assert.ok((await beam.locator('path').count()) >= 2)
  }
})

test('SPEC-001-AC15 오목한 공간 외곽과 여섯 종류를 파일로 왕복한다', async (t) => {
  const page = await editor(t)
  const room = await save(page)
  room.name = '오목한 본당'
  room.points = [
    [0, 0],
    [18, 0],
    [18, 14],
    [15, 14],
    [15, 13.5],
    [12, 13.5],
    [12, 14],
    [0, 14],
  ]
  await load(page, room)
  await page.locator('#title').filter({ hasText: room.name }).waitFor()
  const file = await save(page)
  assert.deepEqual(file, room)
  await create(page, 12, 8)
  page.once('dialog', (d) => d.accept())
  await load(page, file)
  await page.locator('#title').filter({ hasText: room.name }).waitFor()
  assert.deepEqual(await save(page), room)
})

test('SPEC-001-AC16 잘못된 파일을 거부하고 원인을 알린다', async (t) => {
  const page = await editor(t)
  const room = await save(page)
  const alerts = []
  page.on('dialog', async (d) => {
    alerts.push(d.message())
    await d.dismiss()
  })
  for (const invalid of [
    '{',
    { ...room, items: undefined },
    { ...room, items: [{ ...room.items[0], type: 'other' }] },
    { ...room, depth: 101 },
  ]) {
    const previous = await page.textContent('#message')
    await load(page, invalid)
    for (
      let i = 0;
      i < 100 && !alerts.length && (await page.textContent('#message')) === previous;
      i++
    ) {
      await delay(20)
    }
    const reason = alerts.pop() || (await page.textContent('#message'))
    assert.ok(reason && reason !== previous)
    assert.deepEqual(await save(page), room)
  }
})

test('SPEC-001-AC17 SPEC-001-AC34 저장 전 새 공간과 변경한 항목을 교체 취소로 보존한다', async (t) => {
  const page = await editor(t)
  const file = await save(page)
  const dialogs = []
  page.on('dialog', async (d) => {
    dialogs.push(d.type())
    await d.dismiss()
  })
  await create(page, 3, 3)
  await Promise.all([page.waitForEvent('dialog'), load(page, file)])
  assert.deepEqual(dialogs, ['confirm'])
  assert.equal(await page.inputValue('#width'), '3')
  await page.locator('nav button').filter({ hasText: 'UMIK-1' }).click()
  await create(page, 12, 8)
  assert.deepEqual(dialogs, ['confirm', 'confirm'])
  assert.equal(await page.inputValue('#width'), '3')
  assert.equal(await page.locator('.item').count(), 1)
})

test('SPEC-001-AC11 SPEC-001-AC18 SPEC-001-AC28 마우스와 터치로 맞춘 배치가 같고 유도선은 이동 중에만 보인다', async (t) => {
  const results = []
  for (const tablet of [false, true]) {
    const page = await editor(t, tablet)
    await page.click('#ctx-btn')
    for (const selector of ['#room-save', '#room-select', '#create', '#outline', '#snap', '#list']) {
      assert.ok(await page.isVisible(selector))
    }
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('nav button').count(), 6)
    assert.ok(await page.isChecked('#snap'))
    const right = page.locator('.item[aria-label="주 스피커 2"]')
    const guide = page.locator('#overlay path[stroke-dasharray]')
    assert.equal(await guide.count(), 0)
    if (tablet) {
      const session = await page.context().newCDPSession(page)
      const { x, y, width, height } = await right.boundingBox()
      const touch = (type, dx) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: x + width / 2 + dx, y: y + height / 2 }],
        })
      await touch('touchStart', 0)
      await touch('touchMove', -60)
      await touch('touchMove', -10)
      await guide.waitFor()
      await touch('touchEnd')
    } else {
      await drag(page, '.item[aria-label="주 스피커 2"]', -0.3, 0, () => guide.waitFor())
    }
    await guide.waitFor({ state: 'detached' })
    assert.equal(await page.inputValue('#x'), '16')
    assert.equal(await page.inputValue('#y'), '3')
    results.push(await save(page))
  }
  assert.deepEqual(results[0], results[1])
})

test('SPEC-001-AC4 SPEC-001-AC32 왼쪽 벽을 돌출시킨 뒤 삭제해 원점을 복원한다', async (t) => {
  const page = await editor(t)
  const original = await save(page)
  await page.click('#outline')
  await page.click('[data-action=add][data-index="3"]')
  await drag(page, '[data-action=vertex][data-index="4"]', -2, 0)
  const extended = await save(page)
  assert.equal(extended.width, 20)
  assert.deepEqual(
    extended.items,
    original.items.map((item) => ({ ...item, x: item.x + 2 })),
  )
  await page.click('#removeVertex')
  const restored = await save(page)
  assert.deepEqual(restored.points, [
    [0, 0],
    [18, 0],
    [18, 14],
    [0, 14],
  ])
  assert.deepEqual(restored.items, original.items)
})

test('SPEC-001-AC13 SPEC-001-AC14 작은 객석에서 모서리를 유지하고 의자를 중앙에 복원한다', async (t) => {
  const page = await editor(t)
  await page.locator('nav button').filter({ hasText: '객석' }).click()
  const chairs = page.locator('.active rect[fill="url(#seats)"]')
  await enter(page, '#w', 0.5)
  await enter(page, '#h', 0.5)
  assert.equal(await chairs.count(), 0)
  assert.equal(await page.locator('[data-action=resize]').count(), 4)
  await drag(page, '[data-action=resize][data-index="2"]', 0.5, 0.5)
  assert.equal(await chairs.getAttribute('width'), '0.6')
  assert.equal(await chairs.getAttribute('height'), '0.61')
  const center = await chairs.evaluate((el) => {
    const box = el.getBBox()
    return new DOMPoint(box.x + box.width / 2, box.y + box.height / 2)
      .matrixTransform(el.transform.baseVal.getItem(0).matrix)
      .toJSON()
  })
  assert.ok(Math.abs(center.x - 0.5) < 1e-6 && Math.abs(center.y - 0.5) < 1e-6)
})

test('SPEC-001-AC17 예시 각도를 되돌리면 교체 확인을 생략한다', async (t) => {
  const page = await editor(t)
  const dialogs = []
  page.on('dialog', async (d) => {
    dialogs.push(d.type())
    await d.dismiss()
  })
  await page.selectOption('#list', '3')
  await enter(page, '#angle', 89)
  await enter(page, '#angle', 0)
  await create(page, 12, 8)
  assert.deepEqual(dialogs, [])
  assert.equal(await page.locator('.item').count(), 0)
})

test('SPEC-006-AC30 SPEC-006-AC31 SPEC-006-AC32 SPEC-006-AC33 십자 보조선과 선택 외곽선', async (t) => {
  const page = await editor(t)
  assert.equal(await page.locator('#boundary').count(), 1)
  const cross = page.locator('#drawing > #crosshair:last-child')
  assert.equal(await cross.getAttribute('opacity'), '0.5')
  assert.equal(await cross.getAttribute('pointer-events'), 'none')
  assert.equal(await cross.textContent(), '')
  assert.equal(await cross.locator('path').getAttribute('d'), 'M9 0V14 M0 7H18')
  assert.equal(await cross.evaluate((e) => getComputedStyle(e).stroke), 'rgb(191, 90, 242)')
  const colors = (selector) =>
    page.locator(selector).evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))
  const dock = await colors('nav i')
  assert.equal(new Set(dock).size, 6)
  assert.deepEqual(await colors('.legend i'), dock)
  assert.deepEqual(
    await page
      .locator('#wood rect,#seats rect:first-child')
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).fill).reverse()),
    dock.slice(0, 2),
  )
  await page.click('.item[aria-label="UMIK-1 1"]')
  assert.equal(await page.getAttribute('.sel-outline', 'r'), '0.4')
  assert.equal(
    await page.locator('.sel-outline').evaluate((e) => getComputedStyle(e).stroke),
    'rgb(0, 113, 227)',
  )
})

test('SPEC-006-AC34 SPEC-006-AC35 SPEC-006-AC36 SPEC-006-AC37 SPEC-006-AC38 크기 조절과 벽 모양 편집', async (t) => {
  const page = await editor(t)
  const handles = page.locator('.sel-handle-sq')
  assert.equal(await handles.count(), 8)
  await drag(page, '[data-action=room][data-index="5"]', -4, 1)
  assert.equal(await page.inputValue('#width'), '18')
  await drag(page, '[data-action=room][data-index="5"]', 1, 1)
  assert.equal(await page.inputValue('#width'), '19')
  assert.equal(await page.inputValue('#depth'), '14')
  await page.click('#outline')
  assert.equal(await handles.count(), 0)
  assert.equal(await page.locator('[data-action=vertex],[data-action=add]').count(), 8)
  await drag(page, '[data-action=vertex][data-index="0"]', 20, 7)
  assert.equal(await page.getAttribute('polygon.sel-outline', 'points'), '0,0 19,0 19,14 0,14')
  await page.click('#reset')
  assert.equal(await handles.count(), 8)
  for (const i of [0, 1, 3, 5, 7, 9]) {
    await page.selectOption('#list', String(i))
    assert.equal((await handles.count()) > 0, i < 2)
    const turn = await page.locator('[data-action=turn]').boundingBox()
    assert.ok(turn.width >= 43.99 && turn.height >= 43.99)
  }
})

test('SPEC-006-AC39 SPEC-006-AC40 SPEC-006-AC41 SPEC-006-AC42 SPEC-006-AC43 회전 화살표 위치와 각도 동기화', async (t) => {
  const page = await editor(t)
  const turn = page.locator('[data-action=turn]')
  assert.equal(await turn.count(), 0)
  await page.selectOption('#list', '1')
  const inside = () =>
    turn.evaluate(
      (e) =>
        e.getBoundingClientRect().bottom <=
        document.querySelector('.sel-outline').getBoundingClientRect().bottom,
    )
  assert.ok(await inside())
  await enter(page, '#h', 1)
  assert.ok(!(await inside()))
  await page.selectOption('#list', '9')
  const rotate = async (angle) => {
    const box = await page.locator('.sel-outline').boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const r = await turn.locator('path').boundingBox()
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      x - 70 * Math.sin((angle * Math.PI) / 180),
      y + 70 * Math.cos((angle * Math.PI) / 180),
    )
    const value = await page.inputValue('#angle')
    await page.mouse.up()
    return value
  }
  assert.equal(await rotate(87), '90')
  await enter(page, '#angle', 20)
  assert.match(await turn.getAttribute('transform'), /rotate\(20\)/)
  await page.click('#rotate')
  assert.match(await turn.getAttribute('transform'), /rotate\(110\)/)
  await page.selectOption('#list', '0')
  assert.equal(await rotate(90), '0')
})
