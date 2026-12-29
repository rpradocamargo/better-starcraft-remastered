// What a map looks like from above, painted from the terrain of the player's own StarCraft. The game
// keeps its files in a CASC storage: "root" knows the content of each name, "encoding" where to look
// for that content, and the index files in which of the data files that is.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const unpack = part => {
  if (part[0] === 0x4e) return part.subarray(1)
  if (part[0] === 0x5a) return zlib.inflateSync(part.subarray(1))
  throw new Error('Packed in another way')
}
/** What is in a file of the storage. */
export function unpackFile(file) {
  if (file.toString('latin1', 0, 4) !== 'BLTE') throw new Error('Not a stored file')
  const start = file.readUInt32BE(4)
  if (!start) return unpack(file.subarray(8))
  const parts = []
  for (let i = 0, at = start; i < file.readUIntBE(9, 3); i++) {
    const size = file.readUInt32BE(12 + i * 24)
    parts.push(unpack(file.subarray(at, at + size)))
    at += size
  }
  return Buffer.concat(parts)
}

export function openStorage(folder) {
  const data = path.join(folder, 'Data', 'data')
  const [names, ...rows] = fs.readFileSync(path.join(folder, '.build.info'), 'utf8').split(/\r?\n/)
    .filter(Boolean).map(x => x.split('|'))
  const column = name => names.findIndex(x => x.startsWith(`${name}!`))
  const info = name => (rows.find(x => x[column('Active')] === '1') ?? rows[0])[column(name)]
  const readConfig = key => {
    const config = fs.readFileSync(path.join(folder, 'Data', 'config', key.slice(0, 2), key.slice(2, 4), key), 'utf8')
    return name => new RegExp(`^${name} = (.+)$`, 'm').exec(config)[1].trim().split(' ')
  }
  const setting = readConfig(info('Build Key'))

  // The newest index of each of the 16.
  const newest = {}
  for (const x of fs.readdirSync(data).sort()) if (/^[0-9a-f]{10}\.idx$/i.test(x)) newest[x.slice(0, 2)] = x
  const places = new Map()
  for (const x of Object.values(newest)) {
    const file = fs.readFileSync(path.join(data, x))
    const size = file.readUInt32LE(32)
    for (let at = 40; at + 18 <= 40 + size; at += 18) {
      const place = file.readUIntBE(at + 9, 5)
      places.set(file.toString('hex', at, at + 9), {
        file: Math.floor(place / 2 ** 30), at: place % 2 ** 30, size: file.readUInt32LE(at + 14),
      })
    }
  }
  const readStored = key => {
    const place = places.get(key.slice(0, 18))
    if (!place) throw new Error('Not on this PC')
    const own = 30
    const file = Buffer.alloc(place.size - own)
    const open = fs.openSync(path.join(data, `data.${String(place.file).padStart(3, '0')}`))
    try {
      fs.readSync(open, file, 0, file.length, place.at + own)
    } finally {
      fs.closeSync(open)
    }
    return unpackFile(file)
  }

  const encoding = readStored(setting('encoding')[1])
  const [contentLength, storedLength] = [encoding[3], encoding[4]]
  const pageSize = encoding.readUInt16BE(5) * 1024
  const pages = encoding.readUInt32BE(9)
  const firstPage = 22 + encoding.readUInt32BE(18) + pages * 32
  const stored = new Map()
  for (let page = 0; page < pages; page++) {
    let at = firstPage + page * pageSize
    const end = at + pageSize
    while (at + 6 + contentLength + storedLength <= end && encoding[at]) {
      const key = at + 6
      stored.set(encoding.toString('hex', key, key + contentLength),
        encoding.toString('hex', key + contentLength, key + contentLength + storedLength))
      at = key + contentLength + encoding[at] * storedLength
    }
  }
  const readContent = key => readStored(stored.get(key))
  const root = new Map()
  for (const line of readContent(setting('root')[0]).toString('latin1').split(/\r?\n/)) {
    const [name, key] = line.split('|')
    if (key) root.set(name.toLowerCase().replaceAll('\\', '/'), key.slice(0, 32).toLowerCase())
  }
  const read = name => {
    const key = root.get(name.toLowerCase())
    if (!key) throw new Error(`StarCraft has no ${name}`)
    return readContent(key)
  }
  // For mac.mjs, which also needs what isn't in the storage here.
  return Object.assign(read, { info, setting, servers: name => readConfig(info('CDN Key'))(name), stored, readStored })
}

export const FILES = {
  badlands: 'badlands', space: 'platform', installation: 'install', ashworld: 'ashworld',
  jungle: 'jungle', desert: 'desert', ice: 'ice', twilight: 'twilight',
}
const TERRAIN_VERSION = 1

/** The colors of a terrain's tiles: four for each, in the order of reading. */
function readColors(folder, terrain) {
  const read = openStorage(folder)
  const [groups, pictures, palette] = ['cv5', 'vr4', 'wpe'].map(x => read(`TileSet/${FILES[terrain]}.${x}`))
  // Later versions have more pictures than the older format can count.
  let [parts, wide] = [undefined, true]
  try {
    parts = read(`TileSet/${FILES[terrain]}.vx4ex`)
  } catch {
    ;[parts, wide] = [read(`TileSet/${FILES[terrain]}.vx4`), false]
  }
  const mean = new Map()
  const picture = index => {
    let color = mean.get(index)
    if (!color) {
      color = [0, 0, 0]
      for (let i = 0; i < 64; i++) {
        const at = pictures[index * 64 + i] * 4
        for (let c = 0; c < 3; c++) color[c] += palette[at + c]
      }
      mean.set(index, color)
    }
    return color
  }
  const each = 52
  const count = Math.floor(groups.length / each)
  const colors = Buffer.alloc(count * 16 * 12)
  const done = new Map()
  for (let tile = 0; tile < count * 16; tile++) {
    const index = groups.readUInt16LE((tile >> 4) * each + 20 + (tile & 15) * 2)
    let four = done.get(index)
    if (!four) {
      four = Buffer.alloc(12)
      if ((index + 1) * (wide ? 64 : 32) <= parts.length) {
        for (let q = 0; q < 4; q++) {
          const sum = [0, 0, 0]
          for (let i = 0; i < 4; i++) {
            const n = ((q >> 1) * 2 + (i >> 1)) * 4 + (q & 1) * 2 + (i & 1)
            const part = wide ? parts.readUInt32LE(index * 64 + n * 4) : parts.readUInt16LE(index * 32 + n * 2)
            picture(part >>> 1).forEach((x, c) => (sum[c] += x))
          }
          for (let c = 0; c < 3; c++) four[q * 3 + c] = sum[c] / 256
        }
      }
      done.set(index, four)
    }
    four.copy(colors, tile * 12)
  }
  return colors
}

function png(width, height, pixels) {
  const part = (name, data) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(zlib.crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) pixels.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', zlib.deflateSync(rows)), part('IEND', Buffer.alloc(0)),
  ])
}

const known = new Map()
/** Paints `{ width, height, terrain, tiles }`, two dots for each side of a tile. `kept` is where the colors are kept. */
export function paintMap(folder, kept, { width, height, terrain, tiles }) {
  if (!known.has(terrain)) {
    const file = path.join(kept, `${terrain}-${TERRAIN_VERSION}.bin`)
    let colors
    try {
      colors = fs.readFileSync(file)
    } catch {
      colors = readColors(folder, terrain)
      fs.mkdirSync(kept, { recursive: true })
      fs.writeFileSync(file, colors)
    }
    known.set(terrain, colors)
  }
  const colors = known.get(terrain)
  const pixels = Buffer.alloc(width * height * 12)
  for (let i = 0; i < width * height; i++) {
    const from = tiles[i] * 12
    const [x, y] = [i % width, Math.floor(i / width)]
    for (let q = 0; q < 4 && from + 12 <= colors.length; q++) {
      colors.copy(pixels, ((y * 2 + (q >> 1)) * width * 2 + x * 2 + (q & 1)) * 3, from + q * 3, from + q * 3 + 3)
    }
  }
  return png(width * 2, height * 2, pixels)
}
