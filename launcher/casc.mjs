// Reads files out of the player's own StarCraft, a little at a time. Nothing in it is written.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const lines = file => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean)

function readAt(file, at, length) {
  const data = Buffer.alloc(length)
  const handle = fs.openSync(file, 'r')
  try {
    fs.readSync(handle, data, 0, length, at)
  } finally {
    fs.closeSync(handle)
  }
  return data
}

/** Where what is stored in `folder` is, by the first 9 bytes of its key. */
function readIndex(folder) {
  // Each of the 16 parts of the index can be there in several versions, of which the last counts.
  const newest = {}
  for (const x of fs.readdirSync(folder).filter(x => /^[0-9a-f]{10}\.idx$/i.test(x)).sort()) newest[x.slice(0, 2)] = x
  const places = new Map()
  for (const x of Object.values(newest)) {
    const data = fs.readFileSync(path.join(folder, x))
    const start = (data.readUInt32LE(0) + 8 + 15) & ~15
    const end = start + 8 + data.readUInt32LE(start)
    for (let at = start + 8; at + 18 <= end; at += 18) {
      const low = data.readUInt32BE(at + 10)
      const file = data[at + 9] * 4 + (low >>> 30)
      places.set(data.toString('hex', at, at + 9), {
        file: path.join(folder, `data.${String(file).padStart(3, '0')}`),
        at: (low & 0x3fffffff) + 30,
        size: data.readUInt32LE(at + 14) - 30,
      })
    }
  }
  return places
}

/** What is stored at a place: how long it is, and any part of it. */
function openStored({ file, at, size }) {
  const head = readAt(file, at, 12)
  if (head.toString('latin1', 0, 4) !== 'BLTE') throw new Error('Not stored in a way that is known here')
  const headSize = head.readUInt32BE(4)
  const blocks = []
  if (headSize) {
    const table = readAt(file, at, headSize)
    for (let i = 12, from = at + headSize, to = 0; i + 24 <= headSize; i += 24) {
      const packed = table.readUInt32BE(i)
      const length = table.readUInt32BE(i + 4)
      blocks.push({ from, packed, start: to, end: to + length })
      from += packed
      to += length
    }
  } else blocks.push({ from: at + 8, packed: size - 8, start: 0, end: Infinity })
  const unpack = ({ from, packed }) => {
    const data = readAt(file, from, packed)
    const kind = String.fromCharCode(data[0])
    if (kind === 'N') return data.subarray(1)
    if (kind === 'Z') return zlib.inflateSync(data.subarray(1))
    throw new Error('Not stored in a way that is known here')
  }
  return {
    size: blocks.at(-1).end,
    /** The part from `start` up to but without `end`. */
    read(start = 0, end = Infinity) {
      const needed = blocks.filter(x => x.end > start && x.start < end)
      if (!needed.length) return Buffer.alloc(0)
      return Buffer.concat(needed.map(unpack)).subarray(start - needed[0].start, end - needed[0].start)
    },
  }
}

/** The files with these names in the StarCraft in `game`, or undefined for one that isn't there. */
export function openFiles(game, names) {
  const [titles, ...builds] = lines(path.join(game, '.build.info')).map(x => x.split('|'))
  const column = name => titles.findIndex(x => x.startsWith(`${name}!`))
  const build = (builds.find(x => x[column('Active')] === '1') ?? builds[0])[column('Build Key')]
  const data = path.join(game, 'Data')
  const config = Object.fromEntries(
    lines(path.join(data, 'config', build.slice(0, 2), build.slice(2, 4), build)).map(x => x.split(' = ')),
  )
  const places = readIndex(path.join(data, 'data'))
  const stored = key => {
    const place = places.get(key.slice(0, 18))
    return place && openStored(place)
  }

  // From what a file has in it to the key it is stored under.
  const table = stored(config.encoding.split(' ')[1]).read()
  const [short, long] = [table[3], table[4]]
  const page = table.readUInt16BE(5) * 1024
  const pages = table.readUInt32BE(9)
  const first = 22 + table.readUInt32BE(18) + pages * 32
  const keyOf = hash => {
    const wanted = Buffer.from(hash, 'hex')
    for (let i = 0; i < pages; i++) {
      const end = first + (i + 1) * page
      for (let at = first + i * page; at + 6 + short <= end && table[at]; at += 6 + short + table[at] * long) {
        if (table.compare(wanted, 0, short, at + 6, at + 6 + short) === 0) {
          return table.toString('hex', at + 6 + short, at + 6 + short + long)
        }
      }
    }
  }
  const find = hash => {
    const key = keyOf(hash)
    return key && stored(key)
  }
  const list = new Map(find(config.root.trim()).read().toString('latin1').split(/\r?\n/)
    .map(x => x.split('|')).map(([name, hash]) => [name.toLowerCase(), hash]))
  return names.map(name => {
    const hash = list.get(name.toLowerCase())
    return hash && find(hash.trim())
  })
}
