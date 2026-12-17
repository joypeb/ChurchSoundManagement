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
