// Writes a map file: an MPQ archive, with everything in it as it is.
const table = new Uint32Array(0x500)
for (let i = 0, seed = 0x100001; i < 0x100; i++) {
  for (let j = 0; j < 5; j++) {
    seed = (seed * 125 + 3) % 0x2aaaab
    const high = (seed & 0xffff) << 16
    seed = (seed * 125 + 3) % 0x2aaaab
    table[i + j * 0x100] = (high | (seed & 0xffff)) >>> 0
  }
}

/** `kind`: 0 for the place in the table, 1 and 2 to tell names apart, 3 for a key. */
export function hash(name, kind) {
  let a = 0x7fed7fed
  let b = 0xeeeeeeee
  for (const x of Buffer.from(name.toUpperCase().replaceAll('/', '\\'), 'latin1')) {
    a = (table[kind * 0x100 + x] ^ (a + b)) >>> 0
    b = (x + a + b + (b << 5) + 3) >>> 0
  }
  return a
}

function encrypt(words, key) {
  let seed = 0xeeeeeeee
  return words.map(plain => {
    seed = (seed + table[0x400 + (key & 0xff)]) >>> 0
    const out = (plain ^ (key + seed)) >>> 0
    key = (((~key << 21) + 0x11111111) | (key >>> 11)) >>> 0
    seed = (plain + seed + (seed << 5) + 3) >>> 0
    return out
  })
}

const words = list => {
  const out = Buffer.alloc(list.length * 4)
  list.forEach((x, i) => out.writeUInt32LE(x >>> 0, i * 4))
  return out
}

/** `files`: pairs of a name and what is in it. */
export function writeMpq(files) {
  const HEADER = 32
  let size = 16
  while (size < files.length * 2) size *= 2
  const hashes = Array(size * 4).fill(0xffffffff)
  const blocks = []
  let at = HEADER
  files.forEach(([name, data], i) => {
    let place = hash(name, 0) % size
    while (hashes[place * 4 + 3] !== 0xffffffff) place = (place + 1) % size
    hashes.splice(place * 4, 4, hash(name, 1), hash(name, 2), 0, i)
    // It exists, and isn't packed or locked.
    blocks.push(at, data.length, data.length, 0x80000000)
    at += data.length
  })
  const hashAt = at
  const blockAt = hashAt + size * 16
  const header = Buffer.alloc(HEADER)
  header.write('MPQ\x1a', 0, 'latin1')
  header.writeUInt32LE(HEADER, 4)
  header.writeUInt32LE(blockAt + blocks.length * 4, 8)
  header.writeUInt16LE(0, 12)
  header.writeUInt16LE(3, 14)
  header.writeUInt32LE(hashAt, 16)
  header.writeUInt32LE(blockAt, 20)
  header.writeUInt32LE(size, 24)
  header.writeUInt32LE(files.length, 28)
  return Buffer.concat([
    header,
    ...files.map(x => x[1]),
    words(encrypt(hashes, hash('(hash table)', 3))),
    words(encrypt(blocks, hash('(block table)', 3))),
  ])
}
