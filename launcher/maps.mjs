// What a map file says about itself: its size, its terrain, and where players start and resources are.
// Maps are MPQ archives with one file that matters here, whose sections "DIM ", "ERA " and "UNIT"
// hold them.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const SCENARIO = 'staredit\\scenario.chk'
const TERRAINS = [
  'badlands', 'space', 'installation', 'ashworld', 'jungle', 'desert', 'ice', 'twilight',
]

const CRYPT = new Uint32Array(0x500)
for (let i = 0, seed = 0x100001; i < 0x100; i++) {
  for (let j = i; j < 0x500; j += 0x100) {
    seed = (seed * 125 + 3) % 0x2aaaab
    const high = (seed & 0xffff) << 16
    seed = (seed * 125 + 3) % 0x2aaaab
    CRYPT[j] = high | (seed & 0xffff)
  }
}
function hash(text, kind) {
  let a = 0x7fed7fed
  let b = 0xeeeeeeee
  for (const x of Buffer.from(text.toUpperCase(), 'latin1')) {
    a = (CRYPT[kind * 0x100 + x] ^ (a + b)) >>> 0
    b = (x + a + b + (b << 5) + 3) >>> 0
  }
  return a
}
function decrypt(data, key) {
  const out = Buffer.from(data)
  let b = 0xeeeeeeee
  for (let i = 0; i + 4 <= out.length; i += 4) {
    b = (b + CRYPT[0x400 + (key & 0xff)]) >>> 0
    const x = (out.readUInt32LE(i) ^ (key + b)) >>> 0
    key = (((~key << 21) + 0x11111111) | (key >>> 11)) >>> 0
    b = (x + b + (b << 5) + 3) >>> 0
    out.writeUInt32LE(x, i)
  }
  return out
}

// The codes of PKWARE's implode, as runs of (length, how many less one).
function codes(runs) {
  const lengths = runs.flatMap(x => Array((x >> 4) + 1).fill(x & 15))
  const count = Array(14).fill(0)
  for (const x of lengths) count[x]++
  const at = [0, 0]
  for (let i = 1; i < 13; i++) at[i + 1] = at[i] + count[i]
  const symbols = []
  lengths.forEach((x, i) => {
    if (x) symbols[at[x]++] = i
  })
  return { count, symbols }
}
const LITERALS = codes([
  11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8, 9, 7, 6, 7, 8, 7, 6, 55, 8,
  23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5, 7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11,
  8, 11, 9, 12, 8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27, 44, 253, 253,
  253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45, 44, 173,
])
const LENGTHS = codes([2, 35, 36, 53, 38, 23])
const DISTANCES = codes([2, 20, 53, 230, 247, 151, 248])
const LENGTH_BASE = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264]
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]

function explode(data, size) {
  const out = Buffer.alloc(size)
  let at = 2
  let done = 0
  let held = 0
  let have = 0
  const bits = n => {
    while (have < n) {
      if (at >= data.length) throw new Error('The map ends early')
      held |= data[at++] << have
      have += 8
    }
    const x = held & ((1 << n) - 1)
    held >>>= n
    have -= n
    return x
  }
  const decode = ({ count, symbols }) => {
    let code = 0
    let first = 0
    let index = 0
    for (let i = 1; i <= 13; i++) {
      code |= bits(1) ^ 1
      if (code < first + count[i]) return symbols[index + code - first]
      index += count[i]
      first = (first + count[i]) << 1
      code <<= 1
    }
    throw new Error('A code that does not exist')
  }
  const [coded, dictionary] = data
  while (done < size) {
    if (!bits(1)) {
      out[done++] = coded ? decode(LITERALS) : bits(8)
      continue
    }
    const symbol = decode(LENGTHS)
    const length = LENGTH_BASE[symbol] + bits(LENGTH_EXTRA[symbol])
    if (length === 519) break
    const low = length === 2 ? 2 : dictionary
    const back = (decode(DISTANCES) << low) + bits(low) + 1
    if (back > done) throw new Error('Copies from before the start')
    for (let i = 0; i < length && done < size; i++, done++) out[done] = out[done - back]
  }
  return out.subarray(0, done)
}

function unpack(data, size) {
  if (data[0] === 2) return zlib.inflateSync(data.subarray(1))
  if (data[0] === 8) return explode(data.subarray(1), size)
  throw new Error(`Packed in another way (${data[0]})`)
}

function scenario(file) {
  let base = 0
  while (file.readUInt32LE(base) !== 0x1a51504d) base += 512
  const u32 = at => file.readUInt32LE(base + at)
  const sector = 512 << file.readUInt16LE(base + 14)
  const table = (at, count, name) =>
    decrypt(file.subarray(base + at, base + at + count * 16), hash(name, 3))
  const hashes = table(u32(16), u32(24), '(hash table)')
  const blocks = table(u32(20), u32(28), '(block table)')
  const [a, b] = [hash(SCENARIO, 1), hash(SCENARIO, 2)]
  let block
  for (let i = 0; i + 16 <= hashes.length; i += 16) {
    if (hashes.readUInt32LE(i) !== a || hashes.readUInt32LE(i + 4) !== b) continue
    block = hashes.readUInt32LE(i + 12)
    if (block * 16 + 16 <= blocks.length) break
  }
  const [at, packed, size, flags] = [0, 4, 8, 12].map(x => blocks.readUInt32LE(block * 16 + x))
  const [imploded, compressed, encrypted, moved] = [0x100, 0x200, 0x10000, 0x20000]
    .map(x => !!(flags & x))
  let key = hash(path.win32.basename(SCENARIO), 3)
  if (moved) key = ((key + at) ^ size) >>> 0
  const data = file.subarray(base + at, base + at + packed)
  const open = (x, i) => (encrypted ? decrypt(x, (key + i) >>> 0) : x)
  const count = Math.ceil(size / sector)
  const offsets = imploded || compressed ? open(data.subarray(0, (count + 1) * 4), -1) : undefined
  const parts = []
  for (let i = 0; i < count; i++) {
    const from = offsets?.readUInt32LE(i * 4) ?? i * sector
    const to = offsets?.readUInt32LE(i * 4 + 4) ?? from + sector
    const full = Math.min(sector, size - i * sector)
    const part = open(data.subarray(from, to), i)
    if (!offsets || part.length >= full) parts.push(part.subarray(0, full))
    else parts.push(imploded ? explode(part, full) : unpack(part, full))
  }
  return Buffer.concat(parts)
}

const START = 214
const RESOURCES = new Set([176, 177, 178, 188])

// Each section of the map: its name, and its bytes.
export function* sections(file) {
  const data = scenario(fs.readFileSync(file))
  for (let at = 0; at + 8 <= data.length; ) {
    const size = data.readInt32LE(at + 4)
    yield [data.toString('latin1', at, at + 4), data.subarray(at + 8, size < 0 ? data.length : at + 8 + size)]
    if (size < 0) break
    at += 8 + size
  }
}

/** The tiles of the ground, from the upper left on, as the game numbers them. */
export function readTiles(file, count) {
  const tiles = new Uint16Array(count)
  for (const [name, data] of sections(file)) {
    if (name === 'MTXM') for (let i = 0; i < Math.min(count, data.length >> 1); i++) tiles[i] = data.readUInt16LE(i * 2)
  }
  return tiles
}

// `{ width, height, terrain, starts, resources }`, or the last two alone for a map that can't be read.
// Those are the places in tiles, one after the other: x, y, x, y...
export function describeMap(file) {
  try {
    const found = { starts: [], resources: [] }
    for (const [name, data] of sections(file)) {
      if (name === 'DIM ' && data.length >= 4) {
        found.width = data.readUInt16LE(0)
        found.height = data.readUInt16LE(2)
      } else if (name === 'ERA ' && data.length >= 2) {
        found.terrain = TERRAINS[data.readUInt16LE(0) & 7]
      } else if (name === 'UNIT') {
        for (let i = 0; i + 36 <= data.length; i += 36) {
          const [x, y, kind] = [4, 6, 8].map(n => data.readUInt16LE(i + n))
          const into = kind === START ? found.starts : RESOURCES.has(kind) ? found.resources : undefined
          into?.push(Math.round(x / 32), Math.round(y / 32))
        }
      }
    }
    return found
  } catch {
    return { starts: [], resources: [] }
  }
}

/** The number that the game has for the terrain of a map; that of space for a map that can't be read. */
export function terrainOf(file) {
  const found = TERRAINS.indexOf(describeMap(file).terrain)
  return found < 0 ? TERRAINS.indexOf('space') : found
}
