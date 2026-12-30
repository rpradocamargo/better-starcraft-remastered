// The menu: a window of its own that sets up a match and starts play.mjs with it. The page is
// served to this PC only, and only to the window that was opened with the right token.
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

import { CAMPAIGNS, countRead, isReady, missionFile, openMissions, packMissions } from './campaign.mjs'
import { openFiles } from './casc.mjs'
import { ROOT, SETTINGS_FILE, findStarcraft, isStarcraft, readJson, registry } from './folder.mjs'
import { describeMap, readTiles } from './maps.mjs'
import { MODES, openLadder } from './ladder.mjs'
import { codeOf, hashOf, nameOf, openRoom, programIn } from './online.mjs'
import { paintMap } from './terrain.mjs'
import { WEBSITE, canReplaceApp, installReady, openUpdates } from './update.mjs'

// A program from before the window was its own takes the call for that window as one for the menu,
// which would open the next, and so on without end.
if (process.env.SB_MENU_WINDOW) process.exit(0)

const HERE = path.dirname(fileURLToPath(import.meta.url))
// The programs: in the same folder, or in the one Windows keeps for an app from the Store.
const APP = path.dirname(HERE)
const FROM_STORE = fs.existsSync(path.join(APP, 'AppxManifest.xml'))
const NAME = FROM_STORE ? 'Star Unleashed' : 'Better StarCraft Remastered'
// For the menu inside a match.
process.env.SB_NAME = NAME
// On a Mac the app around this menu has the window, and is told what to show in it: a line for each.
const mac = process.platform === 'darwin' ? await import('./mac.mjs') : undefined
const battlenet = mac && (await import('./battlenet.mjs'))
const tellApp = (what, x) => console.log(`app:${what} ${String(x).replace(/\s+/g, ' ')}`)
const fromApp = mac && readline.createInterface(process.stdin)
// The window is closed. The menu stays for as long as something still needs it.
let closing = false
let started = false
if (mac) {
  // The app can be ended from outside. A match goes on without it, and what comes of it is kept.
  for (const x of [process.stdout, process.stderr]) x.on('error', () => {})
  const isClosed = now => {
    closing = now
    if (started) exitIfDone()
  }
  // Its window can come back while the menu is still there.
  fromApp.on('line', x => ['closed', 'opened'].includes(x) && isClosed(x === 'closed'))
  fromApp.on('close', () => (started ? isClosed(true) : process.exit(0)))
}
/** Puts the game together out of the StarCraft that is installed. Nothing if that failed. */
const failedOnMac = err => {
  console.error(err)
  tellApp('error', err.message)
}
const prepareMac = installed => mac.prepare(installed, x => tellApp('progress', x), failedOnMac).catch(failedOnMac)
const installedOnMac = mac?.findInstalled()
let folder = mac ? installedOnMac && (await prepareMac(installedOnMac)) : findStarcraft()
const CHOICES_FILE = path.join(ROOT, 'menu.json')
// Where the menu that is open now can be reached, for a second click on the shortcut.
const OPEN_FILE = path.join(ROOT, 'data', 'menu-open.json')
// What was read from the map files, so that they are read once.
const MAPS_FILE = path.join(ROOT, 'data', 'maps.json')
const KEYS_FILE = path.join(ROOT, 'keys.json')
const DEFAULT_KEYS = { idleWorkers: 'F1', army: 'F6', subgroup: 'Tab', lastAlert: 'Space' }
// The missions made out of the player's own StarCraft, and which of them are won.
const MISSIONS = path.join(ROOT, 'campaign')
const PROGRESS_FILE = path.join(ROOT, 'campaign.json')
const wonMissions = () => {
  const { won } = readJson(PROGRESS_FILE)
  return Array.isArray(won) ? won : []
}
const TOOLS = path.join(APP, 'online')
const token = randomBytes(24).toString('hex')

// The language: what the player chose before, or else the one Windows is in.
const LANGUAGES = fs
  .readdirSync(path.join(HERE, 'lang'))
  .map(x => path.parse(x).name)
  .sort()
// What the match says before it starts can only be drawn in these scripts.
const DRAWN = new Set(
  ('af az be bg ca cs da de en es es-419 et fi fil fr gl hr hu id is it ko lt lv mk ms nb nl pl ' +
    'pt-BR pt-PT ro ru sk sl sq sr sv sw tr uk zh-Hans').split(' '),
)
function closest(tag) {
  let x
  try {
    x = new Intl.Locale(tag)
  } catch {
    return undefined
  }
  const { language, region } = x
  const name = { no: 'nb', nn: 'nb', tl: 'fil', iw: 'he', in: 'id' }[language] ?? language
  const own = {
    zh: x.maximize().script === 'Hant' ? 'zh-Hant' : 'zh-Hans',
    es: region && region !== 'ES' ? 'es-419' : 'es',
    pt: region && region !== 'BR' ? 'pt-PT' : 'pt-BR',
  }[name]
  return LANGUAGES.find(l => l === (own ?? name))
}
function systemLanguage() {
  const wanted = mac ? (process.env.SB_LANGUAGES ?? '').split(',') : [
    ['HKCU\\Control Panel\\Desktop', 'PreferredUILanguages'],
    ['HKCU\\Control Panel\\Desktop\\MuiCached', 'MachinePreferredUILanguages'],
    ['HKCU\\Control Panel\\International\\User Profile', 'Languages'],
  ].flatMap(([key, name]) => registry(key, name)?.split('\\0') ?? [])
  wanted.push(Intl.DateTimeFormat().resolvedOptions().locale)
  for (const tag of wanted) if (closest(tag)) return closest(tag)
  return 'en'
}
const settings = { theme: 'dark', ...readJson(SETTINGS_FILE) }
if (!LANGUAGES.includes(settings.language)) delete settings.language
const windowsLanguage = settings.language ?? systemLanguage()
const language = () => settings.language ?? windowsLanguage
const texts = tag => readJson(path.join(HERE, 'lang', `${tag}.json`))
function saveSettings() {
  fs.mkdirSync(ROOT, { recursive: true })
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2))
}

/** Lets the player show where StarCraft is. Returns what is wrong with the folder, if anything. */
async function chooseFolder(title) {
  if (mac) {
    const answer = new Promise(resolve => fromApp.on('line', function hear(x) {
      if (!x.startsWith('folder ')) return
      fromApp.off('line', hear)
      resolve(x.slice(7))
    }))
    tellApp('choose', title)
    const chosen = await answer
    if (!chosen) return undefined
    const installed = mac.installedIn(chosen)
    if (!installed) return 'folderBad'
    const made = await prepareMac(installed)
    if (!made) return undefined
    folder = made
    settings.folder = installed
    saveSettings()
    maps = findMaps()
    return undefined
  }
  const script = `Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = $env:MENU_DIALOG_TITLE
$dialog.ShowNewFolderButton = $false
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
if ($dialog.ShowDialog($owner) -eq 'OK') { $dialog.SelectedPath }`
  const chosen = await new Promise(resolve =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { encoding: 'utf8', windowsHide: true, env: { ...process.env, MENU_DIALOG_TITLE: title } },
      (_, out) => resolve(String(out ?? '').trim()),
    ),
  )
  if (!chosen) return undefined
  // The folder of the program inside it will do too.
  const found = [chosen, path.dirname(chosen), path.join(chosen, 'StarCraft')].find(isStarcraft)
  if (!found) return 'folderBad'
  folder = settings.folder = found
  saveSettings()
  maps = findMaps()
}

function findMaps() {
  if (!folder) return []
  const root = path.join(folder, 'Maps')
  const maps = []
  const known = readJson(MAPS_FILE)
  const read = {}
  const describe = file => {
    const full = path.join(root, file)
    const { size, mtimeMs } = fs.statSync(full)
    const key = `${full}|${size}|${mtimeMs}`
    // An earlier version didn't look for the places on the map.
    return (read[key] = known[key]?.starts ? known[key] : describeMap(full))
  }
  const look = inside => {
    for (const x of fs.readdirSync(path.join(root, inside), { withFileTypes: true })) {
      const file = path.join(inside, x.name)
      if (x.isDirectory()) look(file)
      const [, players, name] = /^\((\d)\)\s*(.+)\.sc[mx]$/i.exec(x.name) ?? []
      // One for a single player is a mission, with players of its own: no match can be set up on it.
      if (x.isFile() && name && Number(players) > 1) {
        maps.push({ file, name, players: Number(players), folder: inside, ...describe(file) })
      }
    }
  }
  try {
    look('')
  } catch (err) {
    console.error(err.message)
  }
  if (Object.keys(read).some(x => !known[x]?.starts)) {
    try {
      fs.mkdirSync(path.dirname(MAPS_FILE), { recursive: true })
      fs.writeFileSync(MAPS_FILE, JSON.stringify(read))
    } catch (err) {
      console.error(err.message)
    }
  }
  return maps.sort((a, b) => a.name.localeCompare(b.name) || a.folder.localeCompare(b.folder))
}
let maps = findMaps()

const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  .map(folder => path.join(folder ?? '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
  .find(file => fs.existsSync(file))
const ownWindow = [path.join(APP, `${NAME}.exe`)].find(file => fs.existsSync(file))
// The opening videos play by themselves.
const WITH_SOUND = '--autoplay-policy=no-user-gesture-required'
/** Shows the page in the program's own window. Without the part of Windows that needs, in one of Edge's. */
function openWindow(url) {
  // As on the page, so that nothing flashes before it is there.
  const color = settings.theme === 'light' ? '#f3f3f3' : '#202020'
  const window = ownWindow && spawn(ownWindow, ['--window', url, path.join(ROOT, 'data', 'window'), color], {
    stdio: ['pipe', 'ignore', 'ignore'],
    env: { ...process.env, SB_MENU_WINDOW: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: WITH_SOUND },
  })
  if (!window) return openInEdge(url)
  return new Promise(resolve => {
    window.on('error', () => resolve(3))
    window.on('close', resolve)
  }).then(code => (code === 3 ? openInEdge(url) : undefined))
}
// A profile of its own, so the window is the menu's and closing it ends the menu.
const EDGE_PROFILE = path.join(ROOT, 'data', 'menu-window')
const openInEdge = url => edge && new Promise(resolve => spawn(edge, [
    `--app=${url}`,
    `--user-data-dir=${EDGE_PROFILE}`,
    // Later on Edge knows where the window was.
    ...(fs.existsSync(EDGE_PROFILE) ? [] : ['--window-size=1240,820']),
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-background-mode',
    WITH_SOUND,
  ]).on('close', resolve))

const other = readJson(OPEN_FILE)
if ((ownWindow || edge) && other.port && !process.env.MENU_TEST_URL_FILE) {
  const base = `http://127.0.0.1:${other.port}`
  const alive = await fetch(`${base}/state`, {
    headers: { 'x-token': other.token },
    signal: AbortSignal.timeout(2000),
  }).then(x => x.ok, () => false)
  if (alive) {
    await openWindow(`${base}/?t=${other.token}`)
    process.exit(0)
  }
}

// The Store updates what came from it.
const installed = readJson(path.join(HERE, 'package.json')).version
const UPDATE_FOLDER = path.join(ROOT, 'data', 'update')
const updatesItself = () => settings.autoUpdate !== false
// Before the window opens, so that nothing the player does is interrupted. A copy of these files that
// is somewhere else isn't what the installer would replace.
const isInstalled = mac ? canReplaceApp(APP) : path.resolve(APP).toLowerCase() === path.resolve(ROOT).toLowerCase()
if (!FROM_STORE && isInstalled && updatesItself() && !process.env.MENU_TEST_URL_FILE && !(await starcraftIsOpen())) {
  await installReady(UPDATE_FOLDER, installed)
}
const updates = FROM_STORE ? { show() {}, isBusy: () => false, downloadAhead() {}, async check() {}, async install() {} } : openUpdates({
  installed,
  folder: UPDATE_FOLDER,
  mayDownload: () => isInstalled && updatesItself() && !hd && !game && !preparing && !finder && (!room || room.show().state === 'closed'),
  changed: () => exitIfDone(),
})
let updateError
// Updating ends the menu, so not in the middle of anything.
const cannotUpdate = async () => {
  if (finder || (room && room.show().state !== 'closed')) return 'matchRunning'
  const wrong = await cannotStart()
  return wrong === 'folderMissing' ? undefined : wrong
}
async function update(x) {
  if (x.do === 'check') {
    const isNew = await updates.check()
    return isNew === undefined ? 'checkFailed' : isNew ? undefined : 'upToDate'
  }
  // In the player's own browser. Never an address from the page. On a Mac also where the app can't be
  // replaced, such as on its disk image.
  if (x.do === 'read' || (mac && !isInstalled && x.do !== 'auto')) return void spawn(mac ? 'open' : 'explorer.exe', [WEBSITE], { stdio: 'ignore' })
  if (x.do === 'auto') {
    settings.autoUpdate = x.on === true
    saveSettings()
    return void updates.downloadAhead()
  }
  const wrong = await cannotUpdate()
  if (wrong) return wrong
  updateError = undefined
  updates.install(cannotUpdate).then(error => {
    updateError = error
    exitIfDone()
  })
}

let game
function exitIfDone() {
  if (closing && !game && !hd && !preparing && !room?.isNeeded() && !updates.isBusy() && !ladder?.isBusy()) {
    finder?.stop()
    room?.leave()
    setTimeout(() => process.exit(0), 300)
  }
}
// What ended the last match, if something went wrong: the name of a text and what goes into it.
let ended
function starcraftIsOpen() {
  if (mac) return !process.env.SC_SECOND_COPY && mac.isOpen()
  return new Promise(resolve => {
    const args = ['/FI', 'IMAGENAME eq StarCraft.exe', '/FO', 'CSV', '/NH']
    execFile('tasklist', args, (_, out) => resolve(/starcraft\.exe/i.test(out ?? '') && !process.env.SC_SECOND_COPY))
  })
}

const one = (value, of) => (of.includes(value) ? value : undefined)
/** What play.mjs is told about the player's own settings. */
const ownArgs = x => [
  path.join(HERE, 'play.mjs'),
  '--game', folder,
  '--motion', one(x.motion, ['low-latency', 'off']) ?? 'low-latency',
  '--fps', one(x.fps, ['display', 'vrr', 'unlimited', '60', '120', '144', '240']) ?? 'display',
  '--animation', x.animation === false ? 'off' : 'on',
  '--consume', one(x.consume, ['scaled', 'original']) ?? 'scaled',
  '--hotkeys', one(x.hotkeys, ['classic', 'sc2']) ?? 'classic',
  '--warnings', one(x.warnings, ['all', 'text', 'none']) ?? 'text',
  '--zoom', one(x.zoom, ['1', '0.85', '0.75', '0.65', '0.5']) ?? '0.75',
  '--scroll', String(x.scroll >= 25 && x.scroll <= 300 ? Math.round(x.scroll) : 100),
  '--response', x.motion === 'off' ? 'original' : 'fast',
  ...(x.windowed ? ['--windowed'] : []),
  ...(process.env.MENU_TEST_SECONDS ? ['--run-seconds', process.env.MENU_TEST_SECONDS] : []),
]
const save = x => fs.writeFileSync(CHOICES_FILE, JSON.stringify(x, null, 2))

/**
 * Starts the game and waits until it is closed. Returns what went wrong, and whether a match was won.
 * `results`: is given what a ranked match says about how it ended, as soon as it does.
 */
async function run(args, more = {}, results = () => {}) {
  let errors = ''
  let victory = false
  const env = { ...process.env, ...more }
  if (DRAWN.has(language())) {
    const { terran, zerg, protoss, random, computer, players, skipCountdown, cancelCountdown } = texts(language())
    env.SB_TEXTS = JSON.stringify({
      terran, zerg, protoss, random, computer, players, skip: skipCountdown, cancel: cancelCountdown,
    })
  }
  // On a Mac the player can have Command as Ctrl, and F1 to F12 without Fn while StarCraft is in front.
  const { commandIsCtrl = true, functionKeys = true } = mac ? readJson(CHOICES_FILE) : {}
  if (mac) tellApp('match', functionKeys ? 'keys' : 'plain')
  const child = (game = mac ? mac.startWindows(args, env, commandIsCtrl) : spawn(process.execPath, args, { cwd: HERE, windowsHide: true, env }))
  readline.createInterface(child.stdout).on('line', line => {
    console.log(line)
    victory ||= line === 'Result: victory'
    if (line.startsWith('Results: ')) results(JSON.parse(line.slice(9)))
  })
  child.stderr.on('data', data => {
    // Wine tells its own settings there, and nothing else.
    if (mac) data = String(data).split('\n').filter(x => !/^(compatdb|msync):/.test(x)).join('\n')
    process.stderr.write(data)
    errors = (errors + data).slice(-2000)
  })
  child.on('error', err => (errors += err.message))
  const code = await new Promise(resolve => child.on('close', resolve))
  game = undefined
  if (mac) tellApp('match', 'over')
  setTimeout(exitIfDone, 0)
  return { error: code ? { text: 'didNotStart', error: errors.trim() || String(code) } : undefined, victory }
}
const cannotStart = async () =>
  !folder ? 'folderMissing' : hd ? 'hdWait' : game ? 'matchRunning' : (await starcraftIsOpen()) ? 'alreadyOpen' : undefined

// On a Mac: what goes on while Battle.net unlocks the HD graphics, and how to stop it.
let hd
let hdError
async function changeHd(x) {
  if (x.do === 'stop') return void hd?.stop.abort()
  // Everything of Wine is closed for it.
  if (finder || (room && room.show().state !== 'closed')) return 'matchRunning'
  const wrong = await cannotStart()
  if (wrong) return wrong
  hdError = undefined
  hd = { stop: new AbortController(), text: 'preparing' }
  battlenet.unlockHd(mac.findInstalled(), {
    signal: hd.stop.signal,
    step: (text, done) => Object.assign(hd, { text, done }),
    // Its window comes to the front.
    opened: () => tellApp('match', 'plain'),
  }).then(
    worked => { if (!worked) hdError = texts(language()).hdSignIn ?? texts('en').hdSignIn },
    err => {
      if (hd.stop.signal.aborted) return
      console.error(err)
      hdError = err.message
    },
  ).finally(() => {
    hd = undefined
    tellApp('match', 'over')
    exitIfDone()
  })
}

/** Starts a match. Returns the name of the text for what is wrong with it, if anything is. */
async function play(x) {
  const map = maps.find(m => m.file === x.map)
  const races = Array.isArray(x.opponents) ? x.opponents.filter(r => 'tzpr'.includes(r)) : []
  if (!folder) return 'folderMissing'
  if (!map) return 'chooseMap'
  if (!races.length || races.length > map.players - (x.watch ? 0 : 1)) return 'tooMany'
  if (x.watch && races.length < 2) return 'tooMany'
  const wrong = await cannotStart()
  if (wrong) return wrong
  save(x)
  ended = undefined
  run([
    ...ownArgs(x),
    '--map', path.join(folder, 'Maps', map.file),
    '--race', one(x.race, ['t', 'z', 'p', 'r']) ?? 'r',
    '--opponents', String(races.length),
    '--opponent-races', races.join(','),
    ...(x.watch ? ['--watch'] : []),
    ...(x.debug ? ['--debug'] : []),
    ...(x.originalGameplay ? ['--original-gameplay'] : []),
  ]).then(({ error }) => (ended = error))
}

// A match with players elsewhere: the room that is open, and what the player last chose here.
let room
// The search for a ranked match, and how often in a row one that was found came to nothing.
let finder
let lost = 0
// How the last ranked match ended, once the ladder knows.
let outcome
let mine = readJson(CHOICES_FILE)
let version
const hasOnline = ['link', 'relay', 'coordinator'].every(x => fs.existsSync(programIn(TOOLS, x)))
// Everyone has to have the same mod and the same StarCraft, or the match would come apart.
const ownVersion = () => (version ??=
  `${hashOf(path.join(APP, 'shieldbattery_64.dll')).slice(0, 16)}-${fs.statSync(path.join(folder, 'x86_64', 'StarCraft.exe')).size}`)
const logRoom = text => process.env.MENU_TEST_LOG && fs.appendFileSync(process.env.MENU_TEST_LOG, `${text}\n`)
const ladder = openLadder({ folder: ROOT, log: logRoom, changed: () => setTimeout(exitIfDone, 0) })
/** The maps StarCraft itself has for ranked matches, in any order. Everyone has them. */
function ladderMaps(size) {
  const [fewest, most] = { 1: [2, 4], 2: [4, 4], 3: [6, 8] }[size]
  return maps.filter(x => x.folder.toLowerCase() === 'ladder' && x.players >= fewest && x.players <= most)
    .map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1])
}

/** Opens a room, or joins the one with this code. `ranked`: a match the service made, and its `mode`. */
function enter({ code, ranked }) {
  leaveRoom()
  const left = ranked ? ladderMaps(MODES[ranked.mode]) : []
  let own
  room = own = openRoom({
    code, ranked: ranked && { size: MODES[ranked.mode], passes: ranked.passes, pass: ranked.pass },
    me: { name: mine.name, race: mine.race }, tools: TOOLS, version: ownVersion(),
    nextMap: () => {
      const map = left.pop()
      return map && { name: map.name, path: path.join(folder, 'Maps', map.file), players: map.players }
    },
    inbox: path.join(ROOT, 'data', 'online-maps'),
    findMap: (name, hash) => maps.filter(m => path.basename(m.file) === name)
      .map(m => path.join(folder, 'Maps', m.file)).find(file => hashOf(file) === hash),
    play: async ({ map, session, isThere }) => {
      const wrong = await cannotStart()
      if (wrong) return { text: wrong }
      const file = path.join(ROOT, 'data', 'session.json')
      fs.writeFileSync(file, JSON.stringify(session))
      const { error } = await run([...ownArgs(mine), '--map', map, '--session', file], {}, x => ranked && tellLadder(ranked, x, session.slots.findIndex(y => y.userId === session.me), isThere))
      fs.rmSync(file, { force: true })
      return error
    },
    changed: () => {
      setTimeout(exitIfDone, 0)
      if (!ranked || !own || own !== room || closing) return
      const { state, started } = own.show()
      if (started) lost = 0
      // Not everyone got here, or someone left before the match: on to the next.
      if (state !== 'closed' || started || finder) return
      room = undefined
      if (++lost < 4) seek(ranked.mode)
      else ended = { text: 'findFailed' }
    },
    log: logRoom,
  })
  return own
}
function leaveRoom() {
  const was = room
  room = undefined
  was?.leave()
}

/** Tells the ladder how a match ended, and waits for what comes of it: the others have to report too. */
async function tellLadder({ mode, match }, { results, cut }, seat, isThere) {
  outcome = { mode, match, waiting: true }
  // To the game a match whose host is gone looks like one that was given up.
  if (results[seat] !== 3 && !(await isThere())) cut = true
  await ladder.report({ mode, match, results, cut })
  for (let i = 0; i < 50 && outcome?.match === match && !closing; i++) {
    const me = (await ladder.show(mode))?.me
    if (me?.latest?.match === match) {
      if (outcome?.match === match) outcome = { mode, ...me.latest }
      return
    }
    await new Promise(x => setTimeout(x, i < 10 ? 2000 : 5000))
  }
  if (outcome?.match === match) outcome = undefined
}

/** Looks for a ranked match. */
function seek(mode) {
  finder?.stop()
  finder = ladder.look({
    mode, version: ownVersion(),
    me: () => ({ name: mine.name, party: MODES[mode] > 1 ? mine.teamCode : undefined }),
    left: leaveRoom,
    ready: stopSeeking,
    taken: () => {
      finder = undefined
      leaveRoom()
      ended = { text: 'findElsewhere' }
    },
    host: async ({ match, passes }) => {
      const opened = enter({ ranked: { mode, match, passes } })
      for (let i = 0; i < 300 && !opened.show().code && opened.show().state !== 'closed'; i++) await new Promise(x => setTimeout(x, 100))
      return opened.show().code
    },
    join: ({ code, match, pass }) => {
      finder = undefined
      enter({ code, ranked: { mode, match, pass } })
    },
  })
}
function stopSeeking() {
  finder?.stop()
  finder = undefined
}

async function online(x) {
  if (x.choices) mine = x.choices
  if (hd && ['open', 'find'].includes(x.do)) return 'hdWait'
  // Everyone in a match has the same rules, so the original ones are for matches against the computer.
  if (['open', 'find'].includes(x.do) && (mine.motion === 'off' || mine.originalGameplay)) return 'onlineChange'
  if (x.do === 'open') {
    const code = x.code === undefined ? undefined : codeOf(x.code)
    if (x.code !== undefined && !code) return 'onlineCodeBad'
    if (!folder) return 'folderMissing'
    save(mine)
    stopSeeking()
    enter({ code })
    return
  }
  if (x.do === 'find') {
    const wrong = await cannotStart()
    if (wrong) return wrong
    if (!Object.hasOwn(MODES, x.mode)) return 'findFailed'
    save(mine)
    leaveRoom()
    ended = outcome = undefined
    lost = 0
    return seek(x.mode)
  }
  if (x.do === 'stop') return stopSeeking()
  // What is chosen while looking goes into the match by itself.
  if (finder && !room) return
  if (!room) return 'onlineLost'
  if (x.do === 'leave') {
    stopSeeking()
    leaveRoom()
  } else if (x.do === 'race') room.setRace(x.race)
  else if (x.do === 'computers' && Array.isArray(x.computers)) room.setComputers(x.computers)
  else if (x.do === 'teams') room.setTeams(x.size)
  else if (x.do === 'team') room.changeTeam(x.who)
  else if (x.do === 'remove') room.remove(x.id)
  else if (x.do === 'start') return room.start()
  else if (x.do === 'map') {
    const map = maps.find(m => m.file === x.map)
    if (!map) return 'chooseMap'
    room.setMap({ name: map.name, path: path.join(folder, 'Maps', map.file), players: map.players })
  }
}

// The campaign. Its missions are read out of the player's own StarCraft once.
const total = CAMPAIGNS.reduce((n, x) => n + x.missions.length, 0)
let ready = isReady(MISSIONS)
let preparing
async function prepare() {
  const wrong = await cannotStart()
  if (wrong) return wrong
  const from = path.join(ROOT, 'data', 'campaign-read')
  fs.rmSync(from, { recursive: true, force: true })
  fs.mkdirSync(from, { recursive: true })
  ended = undefined
  preparing = { done: 0, total: total * 2 }
  const look = setInterval(() => (preparing.done = Math.min(total, countRead(from))), 500)
  run([path.join(HERE, 'play.mjs'), '--game', folder, '--windowed'], { SB_CAMPAIGN_DIR: from })
    .then(async ({ error }) => {
      clearInterval(look)
      if (!countRead(from)) throw new Error(error?.error ?? '')
      await packMissions(from, MISSIONS, n => (preparing.done = total + n))
      ready = isReady(MISSIONS)
      if (!ready) throw new Error('')
    })
    .catch(err => (ended = { text: 'campaignFailed', error: err.message }))
    .finally(() => {
      clearInterval(look)
      preparing = undefined
      fs.rmSync(from, { recursive: true, force: true })
      exitIfDone()
    })
}
async function playMission(x) {
  const mission = CAMPAIGNS.flatMap(c => c.missions).find(([id]) => id === x.mission)
  if (!mission || !ready) return 'campaignFailed'
  if (!openMissions(wonMissions()).includes(mission[0])) return 'missionLocked'
  const wrong = await cannotStart()
  if (wrong) return wrong
  save(x.choices)
  ended = undefined
  run([
    ...ownArgs(x.choices), '--map', missionFile(MISSIONS, mission[0]), '--mission', '--map-name', mission[1],
    ...(x.choices.debug ? ['--debug'] : []),
    ...(x.choices.originalGameplay ? ['--original-gameplay'] : []),
  ]).then(({ error, victory }) => {
    ended = error
    // Once won it stays won, also when it was started again after that.
    if (!victory) return
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify({ won: [...new Set([...wonMissions(), mission[0]])] }, null, 2))
  })
}

const FILES = {
  '/': ['menu.html', 'text/html; charset=utf-8'],
}
// StarCraft's opening videos, which are played out of the player's own copy of the game.
const INTROS = ['Smk/starintr.webm', 'Smk/starxintr.webm']
let intros
function sendIntro(request, response, n) {
  try {
    intros ??= openFiles(folder, INTROS)
    const video = intros[n]
    if (!video) throw new Error(`StarCraft's opening video ${n} was not found`)
    // A part at a time. The page asks for the next one as it gets there.
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '') ?? [undefined, 0, '']
    const start = Number(from)
    const end = Math.min(video.size, to === '' ? Infinity : Number(to) + 1, start + 4 * 2 ** 20)
    if (start >= end) return response.writeHead(416, { 'content-range': `bytes */${video.size}` }).end()
    const part = video.read(start, end)
    response.writeHead(206, {
      'content-type': 'video/webm', 'cache-control': 'no-store', 'accept-ranges': 'bytes',
      'content-length': part.length, 'content-range': `bytes ${start}-${end - 1}/${video.size}`,
    }).end(part)
  } catch (err) {
    // The menu opens without it.
    console.error(err.message)
    response.writeHead(404).end()
  }
}
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  const send = (status, body, type = 'application/json; charset=utf-8') => {
    response.writeHead(status, {
      'content-type': type,
      'cache-control': 'no-store',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'",
    })
    response.end(body)
  }
  const mine =
    request.headers.host === `127.0.0.1:${server.address().port}` &&
    (url.searchParams.get('t') === token || request.headers['x-token'] === token)
  if (!mine) return send(403, '{}')
  if (request.method === 'GET' && FILES[url.pathname]) {
    const [file, type] = FILES[url.pathname]
    let page = fs.readFileSync(path.join(HERE, file), 'utf8')
    if (FROM_STORE) {
      page = page.replace('<title>Better StarCraft Remastered<', `<title>${NAME}<`)
        .replace('<span>Better StarCraft<span class="small">Remastered<', '<span>Star<span class="small">Unleashed<')
    }
    // Windows has the font of the page's icons. On a Mac an open one with the same icons takes its place.
    if (mac) page = page.replace('</head>', `<style>@font-face{font-family:"Segoe Fluent Icons";src:url("/icons.ttf?t=${token}")}</style></head>`)
    return send(200, page, type)
  }
  if (request.method === 'GET' && mac && url.pathname === '/icons.ttf') return send(200, fs.readFileSync(mac.ICONS), 'font/ttf')
  if (request.method === 'GET' && url.pathname === '/map.png') {
    const map = maps.find(x => x.file === url.searchParams.get('file'))
    try {
      const file = path.join(folder, 'Maps', map.file)
      const picture = paintMap(folder, path.join(ROOT, 'data', 'terrain'), { ...map, tiles: readTiles(file, map.width * map.height) })
      return send(200, picture, 'image/png')
    } catch (err) {
      // The places on the map still show without it.
      console.error(err.message)
      return send(404, '{}')
    }
  }
  if (request.method === 'GET' && url.pathname === '/intro.webm') return sendIntro(request, response, Number(url.searchParams.get('n')))
  if (request.method === 'GET' && url.pathname === '/state') {
    return send(200, JSON.stringify({
      playing: !!game && !preparing, ended, room: room?.show(), finding: finder?.show(), preparing, ready, won: wonMissions(), open: openMissions(wonMissions()),
      outcome,
      hd: mac && { until: battlenet.hdUntil(), doing: hd?.text, done: hd?.done, stopping: hd?.stop.signal.aborted, error: hdError },
      update: updates.show(isInstalled && updatesItself()), updateError,
    }))
  }
  if (request.method === 'GET' && url.pathname === '/ladder') {
    const mode = url.searchParams.get('mode')
    return send(200, JSON.stringify((Object.hasOwn(MODES, mode) && (await ladder.show(mode))) || {}))
  }
  if (request.method === 'GET' && url.pathname === '/setup') {
    const keys = { ...DEFAULT_KEYS, ...readJson(KEYS_FILE) }
    return send(
      200,
      JSON.stringify({
        maps,
        folder,
        version: installed,
        choices: readJson(CHOICES_FILE),
        keys,
        languages: LANGUAGES,
        language: language(),
        theme: settings.theme,
        intro: settings.intro === true,
        autoUpdate: FROM_STORE ? undefined : updatesItself(),
        texts: { ...texts('en'), ...texts(language()) },
        campaigns: CAMPAIGNS,
        hasOnline,
        mac: !!mac,
        name: nameOf(readJson(CHOICES_FILE).name ?? ''),
      }),
    )
  }
  if (request.method !== 'POST') return send(404, '{}')
  let body = ''
  for await (const part of request) {
    body += part
    if (body.length > 20000) return send(413, '{}')
  }
  let data
  try {
    data = JSON.parse(body)
  } catch {
    return send(400, '{}')
  }
  if (url.pathname === '/play') {
    const error = await play(data)
    return send(200, JSON.stringify({ error }))
  }
  if (url.pathname === '/online') return send(200, JSON.stringify({ error: await online(data) }))
  if (url.pathname === '/update') return send(200, JSON.stringify({ error: await update(data) }))
  if (url.pathname === '/hd' && mac) return send(200, JSON.stringify({ error: await changeHd(data) }))
  if (url.pathname === '/campaign') {
    const error = await (data.do === 'prepare' ? prepare() : playMission(data))
    return send(200, JSON.stringify({ error }))
  }
  if (url.pathname === '/folder') {
    const error = await chooseFolder(texts(language()).chooseFolder)
    return send(200, JSON.stringify({ error, folder, maps }))
  }
  if (url.pathname === '/look') {
    if (LANGUAGES.includes(data.language)) settings.language = data.language
    if (['dark', 'light'].includes(data.theme)) settings.theme = data.theme
    if (typeof data.intro === 'boolean') settings.intro = data.intro
    saveSettings()
    return send(200, JSON.stringify({ texts: { ...texts('en'), ...texts(language()) } }))
  }
  if (url.pathname === '/keys') {
    const keys = {}
    for (const name of Object.keys(DEFAULT_KEYS)) keys[name] = String(data[name] ?? DEFAULT_KEYS[name])
    fs.writeFileSync(KEYS_FILE, JSON.stringify(keys, null, 2))
    return send(200, '{}')
  }
  send(404, '{}')
})
await new Promise((resolve, reject) =>
  server.listen(0, '127.0.0.1').once('listening', resolve).once('error', reject),
)

const url = `http://127.0.0.1:${server.address().port}/?t=${token}`
if (process.env.MENU_TEST_URL_FILE) {
  fs.writeFileSync(process.env.MENU_TEST_URL_FILE, url)
} else if (mac) {
  started = true
  logRoom(url)
  tellApp('window', url)
  exitIfDone()
} else if (ownWindow || edge) {
  fs.mkdirSync(path.dirname(OPEN_FILE), { recursive: true })
  fs.writeFileSync(OPEN_FILE, JSON.stringify({ port: server.address().port, token }))
  await openWindow(url)
  closing = true
  exitIfDone()
} else {
  console.log(`Open this address in your browser: ${url}`)
}
