// What a Mac needs before a match. The mod is a Windows program inside the Windows StarCraft, so both
// run through Wine, which the app brings along. The player's own StarCraft has everything but the
// Windows programs, and Blizzard's servers have those. All of it is put together in a folder of its
// own, and the installed StarCraft stays as it is.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { finished } from 'node:stream/promises'
import { promisify } from 'node:util'

import { ROOT, SETTINGS_FILE, readJson } from './folder.mjs'
import { openStorage, unpackFile } from './terrain.mjs'

const APP = path.dirname(import.meta.dirname)
export const WINE = path.join(APP, 'wine')
export const ICONS = path.join(WINE, 'share', 'wine', 'fonts', 'uno-fluentui-assets.ttf')
export const GAME = path.join(ROOT, 'game')
export const PREFIX = path.join(ROOT, 'wine')
// Written last, so what is only half done is done again. Says what it was made from.
const MADE = '.made-from'
const madeFrom = folder => {
  try {
    return fs.readFileSync(path.join(folder, MADE), 'utf8')
  } catch {
    return undefined
  }
}

const isInstalled = folder =>
  !!folder && ['.build.info', 'Data', 'Maps'].every(x => fs.existsSync(path.join(folder, x)))
export const findInstalled = (chosen = readJson(SETTINGS_FILE).folder) =>
  [chosen, chosen && path.dirname(chosen), '/Applications/StarCraft', path.join(os.homedir(), 'Applications', 'StarCraft')]
    .find(isInstalled)
/** The StarCraft in the folder the player chose, or in the one around it or inside it. */
export const installedIn = chosen =>
  [chosen, path.dirname(chosen), path.join(chosen, 'StarCraft')].find(isInstalled)

/** The files of an installation, out of the list the game's storage has: names, contents and tags. */
function readInstall(list) {
  const [tagCount, fileCount] = [list.readUInt16BE(4), list.readUInt32BE(6)]
  const bytes = Math.ceil(fileCount / 8)
  let at = 10
  const text = () => {
    const end = list.indexOf(0, at)
    const x = list.toString('utf8', at, end)
    at = end + 1
    return x
  }
  const tags = Array.from({ length: tagCount }, () => {
    const name = text()
    const has = list.subarray(at + 2, at + 2 + bytes)
    at += 2 + bytes
    return { name, has }
  })
  return Array.from({ length: fileCount }, (_, i) => {
    const name = text().replaceAll('\\', '/')
    const file = { name, key: list.toString('hex', at, at + 16), size: list.readUInt32BE(at + 16) }
    at += 20
    file.tags = tags.filter(x => x.has[i >> 3] & (0x80 >> (i & 7))).map(x => x.name)
    return file
  })
}
// The 64-bit game with what it loads. Of the languages of its browser, one is enough.
const isPlayed = ({ name, tags }) => tags.includes('Windows') && !tags.includes('OSX') &&
  (/enUS\.Local\.dll$/.test(name) || (name.startsWith('x86_64/') && (!/cef\/locales/.test(name) || name.includes('en-US'))))

/** Runs `work` for each of `list`, a few at a time. */
async function each(list, work) {
  const left = [...list]
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (left.length) await work(left.pop())
  }))
}

/** Gets the Windows programs of this very build from Blizzard, and checks each of them. */
export async function getPrograms(storage, to, progress, isWanted = isPlayed) {
  const { info } = storage
  const servers = info('CDN Servers').split(' ').filter(x => x.startsWith('https://')).map(x => new URL(x).origin)
  const get = async (key, range) => {
    let last
    for (const server of [...servers, ...servers]) {
      try {
        const answer = await fetch(`${server}/${info('CDN Path')}/data/${key.slice(0, 2)}/${key.slice(2, 4)}/${key}`, {
          headers: range ? { range: `bytes=${range.at}-${range.at + range.size - 1}` } : {},
          signal: AbortSignal.timeout(180000),
        })
        if (answer.ok) return Buffer.from(await answer.arrayBuffer())
        last = `${answer.status}`
      } catch (err) {
        last = err.message
      }
    }
    throw new Error(`Blizzard's server didn't send StarCraft's Windows files (${last}).`)
  }
  const all = readInstall(storage.readStored(storage.setting('install')[1]))
  if (!all.some(x => x.name === 'x86_64/StarCraft.exe')) throw new Error('This StarCraft has no list of its Windows files.')
  const wanted = all.filter(isWanted).map(x => ({ ...x, stored: storage.stored.get(x.key) }))

  // Many files are in one archive. Its index says where: pages of 170 entries.
  const places = new Map()
  const needed = new Set(wanted.map(x => x.stored))
  await each(storage.servers('archives'), async archive => {
    const index = await get(`${archive}.index`)
    for (let page = 0; page + 4096 <= index.length; page += 4096) {
      for (let at = page; at < page + 170 * 24; at += 24) {
        const key = index.toString('hex', at, at + 16)
        if (needed.has(key)) places.set(key, { archive, size: index.readUInt32BE(at + 16), at: index.readUInt32BE(at + 20) })
      }
    }
  })
  const total = wanted.reduce((n, x) => n + x.size, 0)
  let done = 0
  await each(wanted, async ({ name, key, size, stored }) => {
    const place = places.get(stored)
    const file = unpackFile(await (place ? get(place.archive, place) : get(stored)))
    if (createHash('md5').update(file).digest('hex') !== key) throw new Error(`${name} arrived damaged.`)
    const target = path.resolve(to, name)
    if (!target.startsWith(to + path.sep)) throw new Error(`${name} is outside of the game's folder.`)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, file)
    progress((done += size) / total)
  })
}

/** Puts the game together, if that wasn't done yet for this version of the installed StarCraft. */
async function prepareGame(installed, progress) {
  const storage = openStorage(installed)
  const from = JSON.stringify({ installed, build: storage.info('Build Key'), tags: storage.info('Tags') })
  if (madeFrom(GAME) === from) return
  const part = `${GAME}.part`
  fs.rmSync(part, { recursive: true, force: true })
  fs.mkdirSync(part, { recursive: true })
  await getPrograms(storage, part, progress)
  // The Mac's disk shares what two copies have in common, so this one takes no space there.
  await fs.promises.cp(path.join(installed, 'Data'), path.join(part, 'Data'), {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    // What a StarCraft that is open keeps there for itself.
    filter: x => !/^(shmem|index\.lock.*)$/.test(path.basename(x)),
  })
  fs.copyFileSync(path.join(installed, '.build.info'), path.join(part, '.build.info'))
  // The player's own maps, with those that come later.
  fs.symlinkSync(path.join(installed, 'Maps'), path.join(part, 'Maps'))
  fs.writeFileSync(path.join(part, MADE), from)
  fs.rmSync(GAME, { recursive: true, force: true })
  fs.renameSync(part, GAME)
}

/**
 * The ntdll.dll of an ARM Windows holds two views of itself: as an ARM64 file, and as the x64 one that
 * x64 programs see when they read it. Windows changes one into the other by a list in the file. Wine
 * shows everyone the first. StarCraft reads the file, so it gets the second.
 */
export function x64View(file) {
  const out = Buffer.from(file)
  const header = file.readUInt32LE(60) + 24
  const sections = Array.from({ length: file.readUInt16LE(header - 18) }, (_, i) => {
    const at = header + file.readUInt16LE(header - 4) + i * 40
    return { start: file.readUInt32LE(at + 12), size: file.readUInt32LE(at + 16), at: file.readUInt32LE(at + 20) }
  })
  const place = address => {
    const x = sections.find(x => address >= x.start && address < x.start + x.size)
    return x ? address - x.start + x.at : address
  }
  const config = place(file.readUInt32LE(header + 112 + 8 * 10))
  const section = sections[file.readUInt16LE(config + 0xe4) - 1]
  if (!section) throw new Error('This ntdll.dll has one view only.')
  let at = section.at + file.readUInt32LE(config + 0xe0)
  const end = at + 8 + file.readUInt32LE(at + 4)
  let changes = 0
  for (at += 8; at < end;) {
    const symbol = file.readBigUInt64LE(at)
    const symbolEnd = at + 12 + file.readUInt32LE(at + 8)
    at += 12
    while (symbol === 6n && at < symbolEnd) {
      const page = file.readUInt32LE(at)
      const pageEnd = at + file.readUInt32LE(at + 4)
      at += 8
      while (at < pageEnd) {
        const entry = file.readUInt16LE(at)
        at += 2
        if (!entry && at >= pageEnd) break
        const target = place(page + (entry & 0xfff))
        const [kind, more] = [(entry >> 12) & 3, entry >> 14]
        if (kind === 0) out.fill(0, target, target + (1 << more))
        else if (kind === 1) {
          file.copy(out, target, at, at + (1 << more))
          at += Math.max(2, 1 << more)
        } else if (kind === 2) {
          const by = file.readUInt16LE(at) * (more & 2 ? 8 : 4) * (more & 1 ? -1 : 1)
          out.writeUInt32LE((file.readUInt32LE(target) + by) >>> 0, target)
          at += 2
        } else throw new Error('This ntdll.dll has a change of an unknown kind.')
        changes++
      }
      at = pageEnd
    }
    at = symbolEnd
  }
  if (!changes) throw new Error('This ntdll.dll has one view only.')
  return out
}

export const windowsPath = x => `Z:${x.replaceAll('/', '\\')}`
export const wineEnv = () => ({
  ...process.env,
  WINEPREFIX: PREFIX,
  WINEDEBUG: '-all',
  // No menu entries for Windows programs, and no parts that ask to be downloaded.
  WINEDLLOVERRIDES: 'winemenubuilder.exe,mscoree,mshtml=',
  MVK_CONFIG_LOG_LEVEL: '0',
})
export const wine = (program, args) =>
  promisify(execFile)(path.join(WINE, 'bin', program), args, { env: wineEnv(), maxBuffer: 2 ** 26, timeout: 180000 })

const BLIZZARD = path.join(os.homedir(), 'Library', 'Application Support', 'Blizzard')
// Every pixel of the display, and the Option key as Alt.
const REGISTRY = `REGEDIT4

[HKEY_CURRENT_USER\\Software\\Wine\\Mac Driver]
"RetinaMode"="y"
"LeftOptionIsAlt"="y"
"RightOptionIsAlt"="y"
`

const KEYS = commandIsCtrl => `REGEDIT4

[HKEY_CURRENT_USER\\Software\\Wine\\Mac Driver]
"LeftCommandIsCtrl"="${commandIsCtrl ? 'y' : 'n'}"
"RightCommandIsCtrl"="${commandIsCtrl ? 'y' : 'n'}"
`
async function setRegistry(text) {
  const file = path.join(PREFIX, 'mac.reg')
  fs.writeFileSync(file, text)
  await wine('wine', ['regedit', '/S', windowsPath(file)])
}
/** Whether the Command keys are Ctrl, for the programs that are started after this. The Control keys always are. */
async function useCommandAsCtrl(on) {
  const file = path.join(PREFIX, '.command-is-ctrl')
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === String(on)) return
  await setRegistry(KEYS(on))
  fs.writeFileSync(file, String(on))
}

/**
 * Wine's own Windows folder. A new Wine brings it up to date. It is only made anew if that fails, as
 * StarCraft keeps in it that the player has signed in.
 */
async function preparePrefix() {
  const from = String(fs.statSync(path.join(WINE, 'share', 'wine', 'wine.inf')).mtimeMs)
  if (madeFrom(PREFIX) === from) return
  const update = async () => {
    if (madeFrom(PREFIX) === undefined) return false
    await wine('wineserver', ['-k']).catch(() => {})
    return wine('wine', ['wineboot', '-u']).then(() => true, () => false)
  }
  if (!(await update())) {
    if (fs.existsSync(PREFIX)) await wine('wineserver', ['-k']).catch(() => {})
    fs.rmSync(PREFIX, { recursive: true, force: true })
    fs.mkdirSync(PREFIX, { recursive: true })
    await wine('wine', ['wineboot', '-i'])
  }
  await setRegistry(REGISTRY)
  await wine('wineserver', ['-w'])
  // Wine links Documents and the like to the Mac's. StarCraft only needs its own folder, the one it
  // has on a Mac, so that settings and replays are the same in both.
  const users = path.join(PREFIX, 'drive_c', 'users')
  fs.mkdirSync(path.join(BLIZZARD, 'StarCraft'), { recursive: true })
  for (const user of fs.readdirSync(users)) {
    if (['Public', 'Default'].includes(user)) continue
    for (const x of fs.readdirSync(path.join(users, user), { withFileTypes: true })) {
      if (x.isSymbolicLink()) fs.rmSync(path.join(users, user, x.name))
    }
    fs.mkdirSync(path.join(users, user, 'Documents'), { recursive: true })
    const own = path.join(users, user, 'Documents', 'StarCraft')
    if (!fs.existsSync(own)) fs.symlinkSync(path.join(BLIZZARD, 'StarCraft'), own)
  }
  fs.writeFileSync(path.join(PREFIX, MADE), from)
}

/** Wine puts its own file back whenever it renews its folder, so this is looked at before each match. */
export function showX64View() {
  const wanted = x64View(fs.readFileSync(path.join(WINE, 'lib', 'wine', 'aarch64-windows', 'ntdll.dll')))
  const file = path.join(PREFIX, 'drive_c', 'windows', 'system32', 'ntdll.dll')
  if (fs.existsSync(file) && fs.readFileSync(file).equals(wanted)) return
  fs.rmSync(file, { force: true })
  // Not to be written to: Wine leaves it alone then.
  fs.writeFileSync(file, wanted, { mode: 0o444 })
}

/** Gets everything ready for the StarCraft that is installed. Returns the folder to play from. */
export async function prepare(installed, progress, failed) {
  try {
    await prepareGame(installed, x => progress(x * 0.8))
  } catch (err) {
    fs.rmSync(`${GAME}.part`, { recursive: true, force: true })
    // Without internet the one from before an update still plays.
    if (!madeFrom(GAME)) throw err
    failed(err)
  }
  progress(0.85)
  await preparePrefix()
  progress(1)
  return GAME
}

/** Runs a script with the Windows Node.js, as it has to start a Windows program. */
export function startWindows(args, env, commandIsCtrl) {
  const match = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() })
  useCommandAsCtrl(commandIsCtrl).then(() => startIn(match, args, env)).catch(err => {
    match.emit('error', err)
    match.emit('close', 1)
  })
  return match
}
function startIn(match, args, env) {
  const { stdout, stderr } = match
  showX64View()
  const own = x => (path.isAbsolute(x) ? windowsPath(x) : x)
  // Under Wine that Node.js can write to files, and not to what this one would give it to write to.
  const files = ['out', 'err'].map(x => path.join(ROOT, 'data', `match-${x}.txt`))
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true })
  const written = files.map(x => fs.openSync(x, 'w'))
  const child = spawn(path.join(WINE, 'bin', 'wine'), [path.join(APP, 'node.exe'), ...args].map(own), {
    stdio: ['ignore', ...written],
    env: {
      ...wineEnv(),
      ...env,
      ...(env.SB_CAMPAIGN_DIR ? { SB_CAMPAIGN_DIR: own(env.SB_CAMPAIGN_DIR) } : {}),
      SC_DATA_DIR: own(path.join(ROOT, 'data')),
      SC_KEYS_FILE: own(path.join(ROOT, 'keys.json')),
      SC_DOCUMENTS: own(BLIZZARD),
    },
  })
  written.forEach(x => fs.closeSync(x))
  const read = files.map(x => ({ file: fs.openSync(x, 'r'), at: 0 }))
  const part = Buffer.alloc(65536)
  const look = () => [stdout, stderr].forEach((out, i) => {
    for (let n; (n = fs.readSync(read[i].file, part, 0, part.length, read[i].at)); read[i].at += n) {
      out.write(Buffer.from(part.subarray(0, n)))
    }
  })
  const timer = setInterval(look, 200)
  child.on('error', err => match.emit('error', err))
  child.on('close', async code => {
    clearInterval(timer)
    look()
    read.forEach(x => fs.closeSync(x.file))
    stdout.end()
    stderr.end()
    await Promise.all([stdout, stderr].map(x => finished(x).catch(() => {})))
    match.emit('close', code)
  })
}

/** Whether any StarCraft is open: the Mac's own, or one of a match. */
export const isOpen = () => /\/StarCraft\.app\/Contents\/MacOS\/StarCraft|[\\/]StarCraft\.exe/i
  .test(execFileSync('ps', ['-Axo', 'command='], { encoding: 'utf8', maxBuffer: 2 ** 26 }))
