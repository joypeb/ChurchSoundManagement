// QR version 4-L, byte mode, one Reed–Solomon block, mask 0.
export function qrPath(url: string) {
  const bytes = new TextEncoder().encode(url)
  if (bytes.length > 78) throw Error('접속 주소가 너무 깁니다.')
  const data = [0x40 | (bytes.length >> 4)]
  let tail = bytes.length << 4
  for (const byte of bytes) {
    data.push((tail & 240) | (byte >> 4))
    tail = byte << 4
  }
  data.push(tail & 240)
  for (let i = 0; data.length < 80; i++) data.push(i % 2 ? 17 : 236)

  function multiply(a: number, b: number) {
    let result = 0
    while (b) {
      if (b & 1) result ^= a
      a = (a << 1) ^ (a & 128 ? 0x11d : 0)
      b >>= 1
    }
    return result
  }
  let generator = [1]
  for (let i = 0, root = 1; i < 20; i++, root = multiply(root, 2)) {
    generator = [...generator, 0].map((v, j) => v ^ multiply(generator[j - 1] ?? 0, root))
  }
  const parity = Array(20).fill(0)
  for (const byte of data) {
    const factor = byte ^ parity.shift()
    parity.push(0)
    for (let j = 0; j < 20; j++) parity[j] ^= multiply(generator[j + 1], factor)
  }
  const words = data.concat(parity)
  const grid = Array.from({ length: 33 }, () => Array<boolean>(33))
  for (let i = 0; i < 33; i++) grid[6][i] = grid[i][6] = i % 2 === 0
  for (const [cx, cy] of [[3,3],[29,3],[3,29],[26,26]]) {
    const r = cx === 26 ? 2 : 4
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        const d = Math.max(Math.abs(x), Math.abs(y))
        if (grid[cy+y] && cx+x >= 0 && cx+x < 33)
          grid[cy+y][cx+x] = r === 2 ? d !== 1 : d !== 2 && d !== 4
      }
    }
  }
  for (let i = 0; i < 15; i++) {
    const dark = Boolean(0x77c4 & (1 << i))
    if (i < 8) grid[i < 6 ? i : i+1][8] = grid[8][32-i] = dark
    else grid[8][i === 8 ? 7 : 14-i] = grid[18+i][8] = dark
  }
  grid[25][8] = true
  let bit = 0
  let up = true
  for (let right = 32; right > 0; right -= 2) {
    if (right === 6) right--
    for (let row = 0; row < 33; row++) {
      const y = up ? 32-row : row
      for (const x of [right,right-1]) {
        if (grid[y][x] !== undefined) continue
        const value = (words[bit >> 3] >> (7 - bit % 8)) & 1
        grid[y][x] = value === (x+y) % 2
        bit++
      }
    }
    up = !up
  }
  return grid.map((row,y) => row.map((dark,x) => dark ? `M${x} ${y}h1v1h-1z` : '').join('')).join('')
}
