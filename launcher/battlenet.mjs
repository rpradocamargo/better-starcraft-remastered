// The HD graphics on a Mac. Blizzard's Windows program unlocks them with a file that StarCraft gets when
// Battle.net starts it for a player who owns Remastered. So the Windows Battle.net is put next to the
// game, from Blizzard's own server, and the player signs in there. It starts StarCraft once, without the
// mod, and both are closed again: the mod never runs next to Battle.net. The file counts for 15 days.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { ROOT } from './folder.mjs'
import { GAME, PREFIX, WINE, getPrograms, showX64View, windowsPath, wine, wineEnv } from './mac.mjs'
import { openStorage } from './terrain.mjs'

const SETUP = 'https://downloader.battle.net/download/getInstaller?os=win&installer=Battle.net-Setup.exe'
const DRIVE = path.join(PREFIX, 'drive_c')
const PROGRAMS = path.join(DRIVE, 'Program Files (x86)')
const BATTLENET = path.join(PROGRAMS, 'Battle.net')
// A StarCraft of its own, so that it can't change the one the mod runs. It takes no space on the disk.
const STARCRAFT = path.join(PROGRAMS, 'StarCraft')
const DATA = path.join(DRIVE, 'ProgramData', 'Battle.net')
const LIST = path.join(DATA, 'Agent', 'product.db')
// Written last, so what is only half done is done again.
const MADE = path.join(PREFIX, '.battlenet')
const EXE = 'C:\\Program Files (x86)\\Battle.net\\Battle.net.exe'
// Without this its sign-in page crashes under Wine.
const FLAGS = '--js-flags=--no-freeze-flags-after-init'
const DAY = 24 * 60 * 60 * 1000

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const users = () => {
  const all = path.join(DRIVE, 'users')
  return fs.existsSync(all) ? fs.readdirSync(all).filter(x => !['Public', 'Default'].includes(x)).map(x => path.join(all, x)) : []
}
/** When StarCraft got the file, if it says there that the player owns Remastered: its number is 21297. */
function unlockedAt() {
  for (const user of users()) {
    const file = path.join(user, 'AppData', 'Local', 'Blizzard Entertainment', 'ClientSdk', 'cookie.bin')
    try {
      if (fs.readFileSync(file).includes(Buffer.from([0x20, 0xb1, 0xa6, 0x01]))) return fs.statSync(file).mtimeMs
    } catch {}
  }
}
/** Until when the HD graphics are unlocked. Nothing if they aren't. */
export function hdUntil() {
  const until = (unlockedAt() ?? 0) + 15 * DAY
  return until > Date.now() ? until : undefined
}

/** Wine's programs show as C:\... or Z:\...; a text that only names one does not count. */
const isRunning = name => execFileSync('ps', ['-Axo', 'command='], { encoding: 'utf8', maxBuffer: 2 ** 26 })
  .split('\n').some(x => new RegExp(`^[A-Z]:.*[\\\\/]${name.replaceAll('.', '\\.')}( |$)`, 'i').test(x))
const start = (...args) => {
  const child = spawn(path.join(WINE, 'bin', 'wine'), args, { env: wineEnv(), stdio: 'ignore' })
  child.on('error', () => {})
}
const closeAll = () => wine('wineserver', ['-k']).catch(() => {})
// With every pixel of the display Battle.net's window is half its size.
const useEveryPixel = on =>
  wine('wine', ['reg', 'add', 'HKCU\\Software\\Wine\\Mac Driver', '/v', 'RetinaMode', '/d', on ? 'y' : 'n', '/f'])

// Battle.net's list of games: fields of protocol buffers, each a number, a kind and a value.
function readNumber(data, at) {
  let value = 0n
  for (let shift = 0n; ; shift += 7n) {
    const byte = data[at.now++]
    if (byte === undefined) throw new Error("Battle.net's list of games is damaged.")
    value |= BigInt(byte & 127) << shift
    if (byte < 128) return value
  }
}
export function readFields(data) {
  const at = { now: 0 }
  const fields = []
  while (at.now < data.length) {
    const from = at.now
    const key = Number(readNumber(data, at))
    const kind = key & 7
    if (![0, 1, 2, 5].includes(kind)) throw new Error("Battle.net's list of games is of an unknown kind.")
    let value
    if (kind === 0) readNumber(data, at)
    else {
      const size = kind === 2 ? Number(readNumber(data, at)) : kind === 1 ? 8 : 4
      value = data.subarray(at.now, (at.now += size))
      if (at.now > data.length) throw new Error("Battle.net's list of games is damaged.")
    }
    fields.push({ number: key >> 3, value, all: data.subarray(from, at.now) })
  }
  return fields
}
function field(number, value) {
  const bytes = []
  for (let n of [(number << 3) | 2, value.length]) {
    for (; n > 127; n >>>= 7) bytes.push((n & 127) | 128)
    bytes.push(n)
  }
  return Buffer.concat([Buffer.from(bytes), value])
}
/** The same with another value for the field that `where` leads to. */
export const change = (data, [number, ...where], to) => Buffer.concat(readFields(data).map(x =>
  x.number !== number || !x.value ? x.all : field(number, where.length ? change(x.value, where, to) : to(x.value))))
const forWindows = x => Buffer.from(x.toString('latin1').replaceAll('OSX', 'Windows'), 'latin1')
/** What Battle.net wrote down about the Mac's StarCraft, for the Windows one in `folder`. */
export const describeGame = (own, folder) =>
  change(change(own, [3, 1], () => Buffer.from(folder)), [4, 1, 17], forWindows)
/** The list with StarCraft in it, once. */
export const addGame = (list, game) => Buffer.concat([
  ...readFields(list).filter(x => x.number !== 1 || readFields(x.value)[0]?.value?.toString() !== 's1').map(x => x.all),
  field(1, game),
])

/** Battle.net refuses a game in folders that not everyone may write to. The folder around them is the player's only. */
function openFolders() {
  fs.chmodSync(ROOT, 0o700)
  for (const x of [PROGRAMS, path.dirname(DATA)]) fs.chmodSync(x, 0o777)
  execFileSync('chmod', ['-R', 'a+rwX', ...[STARCRAFT, BATTLENET, DATA].filter(x => fs.existsSync(x))])
  // Wine links these to the Mac's own. Battle.net looks into them, and macOS stops it there to ask the player.
  for (const user of users()) {
    for (const x of ['Desktop', 'Downloads', 'Music', 'Pictures', 'Videos']) {
      const folder = path.join(user, x)
      if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink()) continue
      fs.unlinkSync(folder)
      fs.mkdirSync(folder)
    }
  }
}

/** Gets Battle.net from Blizzard and lets it install itself, which needs no clicks. */
async function install(progress, signal) {
  const answer = await fetch(SETUP, { signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]) })
  const { protocol, hostname } = new URL(answer.url)
  if (!answer.ok || protocol !== 'https:' || !/\.(battle\.net|blizzard\.com)$/.test(hostname)) {
    throw new Error(`Blizzard's server didn't send Battle.net (${answer.status}).`)
  }
  const program = Buffer.from(await answer.arrayBuffer())
  if (program.toString('latin1', 0, 2) !== 'MZ') throw new Error("Blizzard's server didn't send Battle.net.")
  const file = path.join(ROOT, 'data', 'Battle.net-Setup.exe')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, program)
  progress(0.1)
  // An older one would look finished at once.
  fs.rmSync(path.join(DATA, 'Setup'), { recursive: true, force: true })
  start(windowsPath(file), '--lang=enUS', '--installpath=C:\\Program Files (x86)\\Battle.net')
  const isDone = () => {
    const logs = path.join(DATA, 'Setup')
    return fs.existsSync(LIST) && fs.existsSync(path.join(BATTLENET, 'Battle.net.exe')) && fs.existsSync(logs) &&
      fs.readdirSync(logs, { recursive: true }).some(x => x.endsWith('.log') && fs.readFileSync(path.join(logs, x)).includes('Bootstrapper work completed'))
  }
  for (let i = 0; !isDone(); i++) {
    if (i > 600) throw new Error("Battle.net didn't finish installing.")
    signal.throwIfAborted()
    progress(0.1 + 0.4 * Math.min(1, i / 75))
    await wait(1000)
  }
  await wait(3000)
  await closeAll()
  fs.rmSync(file, { force: true })
}

/** Puts a StarCraft next to Battle.net and into its list, as complete as Battle.net would install it. */
async function addStarcraft(installed, progress) {
  const own = path.join(installed, '.product.db')
  if (!fs.existsSync(own)) throw new Error('This StarCraft was not installed by Battle.net.')
  fs.rmSync(STARCRAFT, { recursive: true, force: true })
  // Those of the game's folder that are links there, such as the maps, are copied too.
  await fs.promises.cp(GAME, STARCRAFT, { recursive: true, dereference: true, mode: fs.constants.COPYFILE_FICLONE })
  const storage = openStorage(installed)
  const languages = new Set(storage.info('Tags').match(/\b[a-z]{2}[A-Z]{2}\b/g))
  const isMissing = ({ name, size, tags }) => tags.includes('Windows') && tags.some(x => languages.has(x)) &&
    fs.statSync(path.join(STARCRAFT, name), { throwIfNoEntry: false })?.size !== size
  await getPrograms(storage, STARCRAFT, progress, isMissing)
  for (const x of ['.patch.result', 'Launcher.db']) {
    if (fs.existsSync(path.join(installed, x))) fs.copyFileSync(path.join(installed, x), path.join(STARCRAFT, x))
  }
  const info = path.join(STARCRAFT, '.build.info')
  fs.writeFileSync(info, forWindows(fs.readFileSync(info)))
  // Through Z:, as the mod's: what StarCraft gets counts for the drive it was started from.
  const game = describeGame(fs.readFileSync(own), `Z:${STARCRAFT}`)
  fs.writeFileSync(path.join(STARCRAFT, '.product.db'), game)
  fs.writeFileSync(LIST, addGame(fs.readFileSync(LIST), game))
}

/** Whether the player is signed in, by Battle.net's log. */
const isSignedIn = since => users().some(user => {
  const logs = path.join(user, 'AppData', 'Local', 'Battle.net', 'Logs')
  return fs.existsSync(logs) && fs.readdirSync(logs).filter(x => /^battle\.net-.*\.log$/.test(x)).map(x => path.join(logs, x))
    .some(x => fs.statSync(x).mtimeMs > since && fs.readFileSync(x).includes('Logged into Battle.net successfully'))
})

/**
 * Unlocks the HD graphics, or renews them. `step`: is given the name of the text for what goes on, and
 * how much of it is done. `opened`: a window is about to open. Whether it worked.
 */
export async function unlockHd(installed, { step, opened, signal }) {
  await closeAll()
  const since = Date.now()
  try {
    if (!fs.existsSync(MADE)) {
      step('hdInstall', 0)
      await useEveryPixel(false)
      if (!fs.existsSync(path.join(BATTLENET, 'Battle.net.exe')) || !fs.existsSync(LIST)) await install(x => step('hdInstall', x), signal)
      await addStarcraft(installed, x => step('hdInstall', 0.5 + x / 2))
      fs.writeFileSync(MADE, '')
    }
    openFolders()
    showX64View()
    await useEveryPixel(false)
    step('hdSignIn')
    opened()
    start(EXE, '--from-launcher', FLAGS)
    // It closes for a moment to update itself.
    for (let gone = 0; !isSignedIn(since); await wait(1000)) {
      signal.throwIfAborted()
      gone = isRunning('Battle.net.exe') ? 0 : gone + 1
      if (gone > 30) return false
    }
    step('hdWait')
    await wait(5000)
    for (let i = 0; !(unlockedAt() > since); i++) {
      signal.throwIfAborted()
      if (i > 600 || (i > 30 && !isRunning('Battle.net.exe'))) return false
      // Battle.net can be busy with something first, such as an update.
      if (i % 25 === 0 && i < 300 && !isRunning('StarCraft.exe')) {
        opened()
        start(EXE, '--exec=launch S1', FLAGS)
      }
      await wait(1000)
    }
    return true
  } finally {
    // Out through StarCraft's menu, as a player would, so that it finishes what it is saving.
    if (isRunning('StarCraft.exe')) {
      await wine('wine', [windowsPath(path.join(path.dirname(WINE), 'node.exe')), '--no-warnings', '--experimental-ffi', windowsPath(path.join(import.meta.dirname, 'leave.mjs'))]).catch(() => {})
      for (let i = 0; i < 10 && isRunning('StarCraft.exe'); i++) await wait(1000)
    }
    await wine('wine', ['taskkill', '/IM', 'Battle.net.exe']).catch(() => {})
    // Its sign-in page does not listen, and has nothing to save.
    for (let i = 0; i < (isSignedIn(since) ? 12 : 2) && isRunning('Battle.net.exe'); i++) await wait(1000)
    await useEveryPixel(true).catch(() => {})
    // Parts of Battle.net stay behind otherwise, and the mod must not run next to them.
    await closeAll()
  }
}
