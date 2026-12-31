// Starts an offline StarCraft: Remastered match against the computer with the smooth-motion game
// module. Never signs in to Battle.net: it doesn't pass the game the `-uid` argument that would.
import { execFileSync, spawn } from 'node:child_process'
import { randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

import stimpack from '@shieldbattery/stimpack'
import { WebSocketServer } from 'ws'

import { findStarcraft } from './folder.mjs'
import { terrainOf } from './maps.mjs'

const { launch, terminate, waitForExit } = stimpack

const HELP = `node play.mjs [options]
  --motion smooth|off               how units move between StarCraft's steps: evenly, on every
                                    frame, or not at all, as in StarCraft (smooth).
                                    low-latency, without delay but shakier, still works too
  --fps display|vrr|unlimited|<n>   frames to draw: matched to the display, for a variable refresh
                                    display, as many as possible, or a fixed limit (display)
  --animation on|off                draw the pictures in between of units and effects, and the light
                                    that shots cast (on)
  --consume scaled|original         energy a Defiler gets for eating a unit: by what the unit cost,
                                    or always 50 (scaled)
  --hotkeys classic|sc2             keys of the command buttons: StarCraft's own, or those of
                                    StarCraft II's standard layout (classic)
  --warnings all|text|none          what is said about lacking minerals, gas, supply or energy:
                                    voice and text, only the text, or nothing (text)
  --zoom <n>                        how much of the map a match starts showing, 0.5 to 1.5: 1 is
                                    StarCraft's own view, less shows more (0.75)
  --scroll <n>                      how fast the mouse scrolls at the edges of the screen, 25 to 300
                                    percent of what StarCraft itself does (100)
  --response fast|original          how soon units obey, turn and find their way, every player's:
                                    always fast in an online match (fast)
  --debug                           a window in the match with tools to try things out
  --original-gameplay               play with StarCraft's own selection limit, keys and Consume
  --race t|z|p|r                    your race (r)
  --opponents <n>                   computer players (1)
  --opponent-races <t,z,p,r>        their races, in order (random)
  --watch                           watch the computers play each other
  --map <file>                      map to play
  --map-name <name>                 what to call it
  --mission                         the map is a mission of the campaign, from campaign.mjs
  --session <file.json>             an online match, from online.mjs
  --game <folder>                   StarCraft's folder (found by itself)
  --module <file>                   the game module
  --windowed                        play in a window
  --run-seconds <n>                 quit after this long, for tests
  --trace <file>                    record where units are drawn (debug builds of the module)
  --screenshot <file.png>           save a picture before quitting (debug builds)
  --screenshot-at <s,s,...>         save pictures these seconds into the match instead
  --input <file.json>       input to give the game, for tests: [{ at: <ms>, events: [...] }]`

const { values: opt } = parseArgs({
  // A batch file's %* pasted into a command prompt arrives as it is.
  args: process.argv.slice(2).filter(x => x !== '%*'),
  options: {
    motion: { type: 'string', default: 'smooth' },
    fps: { type: 'string', default: 'display' },
    animation: { type: 'string', default: 'on' },
    consume: { type: 'string', default: 'scaled' },
    hotkeys: { type: 'string', default: 'classic' },
    warnings: { type: 'string', default: 'text' },
    zoom: { type: 'string', default: '0.75' },
    scroll: { type: 'string', default: '100' },
    response: { type: 'string', default: 'fast' },
    debug: { type: 'boolean', default: false },
    'original-gameplay': { type: 'boolean', default: false },
    race: { type: 'string', default: 'r' },
    opponents: { type: 'string', default: '1' },
    'opponent-races': { type: 'string', default: '' },
    watch: { type: 'boolean', default: false },
    map: { type: 'string' },
    'map-name': { type: 'string' },
    session: { type: 'string' },
    mission: { type: 'boolean', default: false },
    game: { type: 'string' },
    module: { type: 'string' },
    windowed: { type: 'boolean', default: false },
    'run-seconds': { type: 'string' },
    trace: { type: 'string' },
    screenshot: { type: 'string' },
    'screenshot-at': { type: 'string' },
    input: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
})

function fail(message) {
  console.error(message)
  process.exit(1)
}
if (opt.help) {
  console.log(HELP)
  process.exit(0)
}
if (!['smooth', 'low-latency', 'off'].includes(opt.motion)) fail(`Unknown --motion ${opt.motion}`)
if (!['t', 'z', 'p', 'r'].includes(opt.race)) fail(`Unknown --race ${opt.race}`)
if (!['on', 'off'].includes(opt.animation)) fail(`Unknown --animation ${opt.animation}`)
if (!['scaled', 'original'].includes(opt.consume)) fail(`Unknown --consume ${opt.consume}`)
if (!['classic', 'sc2'].includes(opt.hotkeys)) fail(`Unknown --hotkeys ${opt.hotkeys}`)
if (!['all', 'text', 'none'].includes(opt.warnings)) fail(`Unknown --warnings ${opt.warnings}`)
if (!(Number(opt.scroll) >= 25 && Number(opt.scroll) <= 300)) fail('--scroll must be 25 to 300')
if (!['fast', 'original'].includes(opt.response)) fail(`Unknown --response ${opt.response}`)
if (!(Number(opt.zoom) >= 0.5 && Number(opt.zoom) <= 1.5)) fail('--zoom must be 0.5 to 1.5')
let saved = 0
const fixedFps = /^\d+$/.test(opt.fps) ? Number(opt.fps) : undefined
if (fixedFps === undefined && !['display', 'vrr', 'unlimited'].includes(opt.fps)) {
  fail(`Unknown --fps ${opt.fps}`)
}
if (fixedFps !== undefined && (fixedFps < 24 || fixedFps > 1000)) fail('--fps must be 24 to 1000')

opt.game ??= findStarcraft() ?? fail('StarCraft: Remastered was not found. Use --game <folder>.')
const exe = path.join(opt.game, 'x86_64', 'StarCraft.exe')
const mapPath = path.resolve(
  opt.map ?? path.join(opt.game, 'Maps', 'BroodWar', '(2)Astral Balance.scm'),
)
const APP = path.join(import.meta.dirname, '..')
let modulePath = path.resolve(opt.module ?? path.join(APP, 'shieldbattery_64.dll'))
for (const file of [exe, mapPath, modulePath]) {
  if (!fs.existsSync(file)) fail(`Not found: ${file}`)
}

// A copy signed in to Battle.net must never be running alongside a modified one.
const running = execFileSync('tasklist', ['/FI', 'IMAGENAME eq StarCraft.exe', '/FO', 'CSV', '/NH'], {
  encoding: 'utf8',
})
if (running.toLowerCase().includes('starcraft.exe') && !process.env.SC_SECOND_COPY) {
  fail('StarCraft is already running. Close it first, so your Battle.net game is never open alongside the mod.')
}

const dataDir = process.env.SC_DATA_DIR ?? path.join(os.homedir(), '.sc-smooth-motion', 'data')
fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true })

// Windows lets only the app itself read the folder of what comes from the Store. StarCraft isn't part
// of it, and would start without the module. So it gets it from the player's own folder.
if (!opt.module && fs.existsSync(path.join(APP, 'AppxManifest.xml'))) {
  const own = path.join(dataDir, 'module')
  const same = (a, b) => fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b))
  const fonts = fs.readdirSync(path.join(APP, 'fonts')).map(x => path.join('fonts', x))
  fs.mkdirSync(path.join(own, 'fonts'), { recursive: true })
  for (const file of ['shieldbattery_64.dll', 'sb_init_64.dll', ...fonts]) {
    if (!same(path.join(APP, file), path.join(own, file))) {
      fs.writeFileSync(path.join(own, file), fs.readFileSync(path.join(APP, file)))
    }
  }
  modulePath = path.join(own, 'shieldbattery_64.dll')
}

// The keys, which the player can change: F1 to F12, Tab, Space, `, Insert, Home and End alone, or
// any key with Ctrl or Alt.
const KEYS_FILE = process.env.SC_KEYS_FILE ?? path.join(os.homedir(), '.sc-smooth-motion', 'keys.json')
const DEFAULT_KEYS = { idleWorkers: 'F1', army: 'F6', subgroup: 'Tab', lastAlert: 'Space' }
if (!fs.existsSync(KEYS_FILE)) fs.writeFileSync(KEYS_FILE, JSON.stringify(DEFAULT_KEYS, null, 2))
function keyCode(name) {
  const parts = String(name).split('+').map(x => x.trim().toLowerCase())
  const key = parts.pop()
  const HELD = { ctrl: 0x100, alt: 0x200, shift: 0x400 }
  const NAMED = { tab: 0x09, space: 0x20, '`': 0xc0, insert: 0x2d, home: 0x24, end: 0x23 }
  const held = parts.reduce((all, x) => all | (HELD[x] ?? fail(`Unknown key ${name}`)), 0)
  const f = /^f([1-9]|1[0-2])$/.exec(key)
  if (f) return held | (0x6f + Number(f[1]))
  const code = NAMED[key] ?? (/^[a-z0-9]$/.test(key) ? key.toUpperCase().charCodeAt(0) : 0)
  if (!code) fail(`Unknown key ${name} in ${KEYS_FILE}`)
  // Without Ctrl or Alt these are StarCraft's own hotkeys, or type into the chat.
  if (!(held & 0x300) && /^[a-z0-9]$/.test(key)) {
    fail(`${name} in ${KEYS_FILE} needs Ctrl or Alt with it`)
  }
  return held | code
}
let keys
try {
  keys = { ...DEFAULT_KEYS, ...JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8')) }
} catch (err) {
  fail(`Can't read ${KEYS_FILE}: ${err.message}`)
}

// The player's own display, sound and mouse settings. Everything about accounts, rooms (including
// a saved room password) and matchmaking stays where it is, and the original is never written.
const PRIVATE = ['Gateway History', 'General settings', 'Last Joined Channel List', 'Matchmaking']
const settingsFile = path.join(dataDir, 'settings.json')
// On a Mac the launcher says where they are.
const documents = process.env.SC_DOCUMENTS ?? execFileSync(
  'powershell.exe',
  ['-NoProfile', '-Command', "[Environment]::GetFolderPath('MyDocuments')"],
  { encoding: 'utf8' },
).trim()
let game = {}
try {
  game = JSON.parse(fs.readFileSync(path.join(documents, 'StarCraft', 'CSettings.json'), 'utf8'))
} catch (err) {
  console.warn(`Using default game settings (${err.message})`)
}
for (const key of PRIVATE) delete game[key]
// The graphics, by what the module and StarCraft call them, and how they are for who never chose.
const GRAPHICS = {
  hdGraphicsOn: ['HDPreferences', true],
  realTimeLightingOn: ['RealtimeLightingEnabled', true],
  environmentEffectsOn: ['ShowFoliage', true],
  smoothUnitTurningOn: ['UseHDRotation', true],
  shadowStackingOn: ['ShadowStacking', true],
  unitPortraits: ['UnitPortraits', 2],
}
for (const [key, value] of Object.values(GRAPHICS)) game[key] ??= value
game.ShowFPS = true
game.FPSLimitEnabled = fixedFps !== undefined
game.FPSLimit = fixedFps ?? 1000
if (opt.fps === 'unlimited') game.FPSLimitEnabled = true
if (opt.windowed) game.WindowMode = 0
// The mod moves these two next to the command buttons, and needs the game to draw them either way.
const showsApm = game.apm_Showing === true
const showsClock = game.GameTimer === true
if (!opt['original-gameplay']) game.apm_Showing = game.GameTimer = true
fs.writeFileSync(settingsFile, JSON.stringify(game, null, 2))

// What the players of an online match agreed on, from online.mjs.
const session = opt.session ? JSON.parse(fs.readFileSync(opt.session, 'utf8')) : undefined
const ME = session?.me ?? 1
const opponents = Math.min(7, Math.max(opt.watch ? 2 : 1, Number(opt.opponents) || 1))
const opponentRaces = opt['opponent-races'].split(',')
if (opponentRaces.some(x => x && !'tzpr'.includes(x))) fail('Unknown --opponent-races')
const slots = []
const add = slot => slots.push({ id: `s${slots.length}`, playerId: slots.length, teamId: 0, ...slot })
// A mission of the campaign, whose players are written down beside its map.
const mission = opt.mission ? JSON.parse(fs.readFileSync(`${mapPath}.json`, 'utf8')) : undefined
if (session ?? mission) for (const x of (session ?? mission).slots) add(x)
else if (!opt.watch) add({ type: 'human', typeId: 6, race: opt.race, userId: ME })
for (let i = 0; i < opponents && !session && !mission; i++) add({ type: 'computer', typeId: 5, race: opponentRaces[i] || 'r' })
if (opt.watch && !session && !mission) add({ type: 'observer', typeId: 6, race: 'r', userId: ME })
const me = slots.find(s => s.userId === ME)
const gameId = session?.gameId ?? randomUUID()
const setup = {
  name: 'Smooth motion',
  map: {
    id: 'local',
    hash: 'local',
    name: opt['map-name'] ?? session?.mapName ?? path.parse(mapPath).name.replace(/^\(\d\)\s*/, ''),
    description: '',
    mapData: {
      height: 128, width: 128, umsSlots: 8, slots: 8, tileset: terrainOf(mapPath), isEud: false,
      umsForces: mission ? [{ players: slots.map(x => ({ id: x.playerId, race: x.race })) }] : [],
    },
    imageVersion: 0,
  },
  mapPath,
  gameType: mission ? 'ums' : session?.top ? 'topVBottom' : 'melee',
  // Teams stay as they are.
  ...(session?.top ? { gameSubType: session.top, disableAllianceChanges: true } : {}),
  slots,
  host: session ? slots.find(x => x.userId === session.host) : me,
  users: session?.users ?? [{ id: ME, name: 'Player' }],
  seed: session ? session.seed : opt['run-seconds'] ? 305419896 : randomInt(2 ** 31),
  gameId,
  // How often commands reach the units: at every step of the game, or 8 times a second as usual.
  ...(session || opt.response === 'fast' ? { turnRate: 24, userLatency: 0 } : {}),
}
const local = {
  framePacing: { display: 'display', vrr: 'variableRefresh' }[opt.fps] ?? 'off',
}
if (process.env.SC_WINDOW_SIZE) {
  const [width, height] = process.env.SC_WINDOW_SIZE.split('x').map(Number)
  Object.assign(local, { gameWinX: 40, gameWinY: 40, gameWinWidth: width, gameWinHeight: height })
}
const scr = {
  selectedSkin: game.selectedSkin ?? '',
  showBonusSkins: game.skinsEnabled ?? true,
  displayMode: game.WindowMode ?? 1,
  vsyncOn: game.VSync ?? 0,
  ...Object.fromEntries(Object.entries(GRAPHICS).map(([name, [key]]) => [name, game[key]])),
  showFps: true,
  fpsLimitOn: game.FPSLimitEnabled,
  fpsLimit: game.FPSLimit,
}

const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject))
let proc
let socket
const command = (name, payload) => socket?.send(JSON.stringify({ command: name, payload }))

server.on('connection', (ws, request) => {
  if (request.headers.origin !== 'BROODWARS' || request.headers['x-game-id'] !== gameId) {
    ws.close()
    return
  }
  socket = ws
  ws.on('message', data => {
    const { command: name, payload } = JSON.parse(data)
    if (name === '/game/debug/screenshot') {
      if (payload.screenshot && opt.screenshot) {
        const count = saved++
        const file = count ? opt.screenshot.replace(/(\.png)?$/, `-${count}.png`) : opt.screenshot
        fs.writeFileSync(file, Buffer.from(payload.screenshot.pngBase64, 'base64'))
        console.log(`Saved ${file}`)
      } else if (payload.error) console.warn(`Screenshot failed: ${payload.error}`)
    } else if (name === '/game/result') {
      const { result } = payload.results?.[ME] ?? {}
      console.log(`Result: ${['none', 'disconnected', 'defeat', 'victory'][result] ?? 'none'}`)
      // For the ladder: how it ended for each, and whether this PC lost the connection to all others.
      if (session?.ranked) {
        const results = session.slots.map(x => payload.results?.[x.userId]?.result ?? 0)
        console.log(`Results: ${JSON.stringify({ results, cut: payload.localPlayerLoseType === 'massDisconnect' })}`)
      }
    } else if (name === '/game/setupProgress') {
      console.log(`Game status ${payload.status.state} ${payload.status.extra ?? ''}`)
    }
  })
  command('localUser', setup.users.find(x => x.id === ME))
  command('blockedUsers', [])
  // Nothing listens here: an offline game has nothing to report to.
  command('serverConfig', { serverUrl: 'http://127.0.0.1:9' })
  command('settings', { local, scr, settingsFilePath: settingsFile })
  if (session) command('netcodeV2Setup', session.netcodeV2Setup)
  command('setupGame', setup)
})

process.env.SB_SMOOTH_MOTION = session && opt.motion === 'off' ? 'smooth' : opt.motion
process.env.SB_SMOOTH_ANIMATION = opt.animation
process.env.SB_OFFLINE_TWEAKS = opt['original-gameplay'] && !session ? '0' : '1'
process.env.SB_CONSUME = opt.consume
// In a match with others, only what helps the player: the rules stay StarCraft's own for everyone.
process.env.SB_ONLINE = session ? '1' : '0'
process.env.SB_KEY_IDLE_WORKERS = String(keyCode(keys.idleWorkers))
process.env.SB_KEY_ARMY = String(keyCode(keys.army))
process.env.SB_KEY_SUBGROUP = String(keyCode(keys.subgroup))
process.env.SB_KEY_LAST_ALERT = String(keyCode(keys.lastAlert))
process.env.SB_HOTKEYS = opt.hotkeys
// The module's own debugging window, which only its debug builds have.
process.env.SB_HIDE_DEBUG_UI ??= '1'
process.env.SB_WARNINGS = opt.warnings
process.env.SB_ZOOM = opt.zoom
process.env.SB_SCROLL_SPEED = opt.scroll
// All players' games have to work out the very same thing.
process.env.SB_RESPONSE = session ? 'fast' : opt.response
process.env.SB_SHOW_APM = showsApm ? '1' : '0'
process.env.SB_SHOW_CLOCK = showsClock ? '1' : '0'
process.env.SB_DEBUG_MODE = opt.debug ? '1' : '0'
// Restarting a match from its menu: the game leaves this file behind for the match to start again.
// Not for one with others in it.
const restartFile = path.join(dataDir, `restart-${process.pid}`)
fs.rmSync(restartFile, { force: true })
process.env.SB_RESTART_FILE = session ? '' : restartFile
process.env.__COMPAT_LAYER = 'RunAsInvoker'
if (opt.trace) process.env.SB_MOTION_TRACE = path.resolve(opt.trace)
const { port } = server.address()
proc = await launch({
  appPath: exe,
  args: `"${exe}" ${gameId} ${port} "${dataDir}" -launch -log-name=game`,
  currentDir: opt.game,
  dllPath: modulePath,
  dllFunc: 'OnInject',
  logCallback: () => {},
})
// The module says so as soon as it is in the game. Without it this would be plain StarCraft, which
// nobody asked for, and which may go online.
const NO_MODULE = process.platform === 'win32' && !process.env.SC_DOCUMENTS ? 20000 : 90000
setTimeout(() => {
  if (socket) return
  try {
    terminate(proc)
  } catch {
    // It closed by itself.
  }
  fail('The mod could not be loaded into StarCraft.')
}, NO_MODULE).unref()
console.log(`StarCraft started: ${opt.motion} motion, ${opt.fps} frame rate`)
process.on('SIGINT', () => terminate(proc))

if (opt['run-seconds']) {
  const ms = Number(opt['run-seconds']) * 1000
  if (opt.screenshot) {
    const at = opt['screenshot-at']?.split(',').map(x => Number(x) * 1000) ?? [Math.max(0, ms - 4000)]
    for (const x of at) setTimeout(() => command('debugControl', { type: 'screenshot' }), x)
  }
  if (opt.input && !process.env.SC_RESTARTED) {
    for (const { at, events } of JSON.parse(fs.readFileSync(opt.input, 'utf8'))) {
      setTimeout(() => command('debugControl', { type: 'input', events }), at)
    }
  }
  setTimeout(() => command('quit'), ms)
  setTimeout(() => {
    try {
      terminate(proc)
    } catch {
      // It closed by itself.
    }
  }, ms + 5000).unref()
}
const code = await waitForExit(proc)
console.log(`StarCraft closed (code 0x${code.toString(16)})`)
server.close()
if (!fs.existsSync(restartFile)) process.exit(0)
fs.rmSync(restartFile, { force: true })
console.log('Starting the match again')
const again = spawn(process.execPath, process.argv.slice(1), {
  stdio: 'inherit',
  windowsHide: true,
  env: { ...process.env, SC_RESTARTED: '1' },
})
again.on('error', err => fail(`The match could not be started again: ${err.message}`))
again.on('exit', code => process.exit(code ?? 1))
