// The menu: a window of its own that sets up a match and starts play.mjs with it. The page is
// served to this PC only, and only to the window that was opened with the right token.
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { SETTINGS_FILE, findStarcraft, isStarcraft, readJson, registry } from './folder.mjs'
import { describeMap } from './maps.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(os.homedir(), '.sc-smooth-motion')
let folder = findStarcraft()
const CHOICES_FILE = path.join(ROOT, 'menu.json')
// Where the menu that is open now can be reached, for a second click on the shortcut.
const OPEN_FILE = path.join(ROOT, 'data', 'menu-open.json')
// What was read from the map files, so that they are read once.
const MAPS_FILE = path.join(ROOT, 'data', 'maps.json')
const KEYS_FILE = path.join(ROOT, 'keys.json')
const DEFAULT_KEYS = { idleWorkers: 'F1', army: 'F6', subgroup: 'Tab', lastAlert: 'Space' }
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
  const wanted = [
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
    return (read[key] = known[key] ?? describeMap(full))
  }
  const look = inside => {
    for (const x of fs.readdirSync(path.join(root, inside), { withFileTypes: true })) {
      const file = path.join(inside, x.name)
      if (x.isDirectory()) look(file)
      const [, players, name] = /^\((\d)\)\s*(.+)\.sc[mx]$/i.exec(x.name) ?? []
      if (x.isFile() && name) {
        maps.push({ file, name, players: Number(players), folder: inside, ...describe(file) })
      }
    }
  }
  try {
    look('')
  } catch (err) {
    console.error(err.message)
  }
  if (Object.keys(read).some(x => !known[x])) {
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
const openWindow = url =>
  // A profile of its own, so the window is the menu's and closing it ends the menu.
  spawn(edge, [
    `--app=${url}`,
    `--user-data-dir=${path.join(ROOT, 'data', 'menu-window')}`,
    '--window-size=1240,820',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-background-mode',
  ])

const other = readJson(OPEN_FILE)
if (edge && other.port && !process.env.MENU_TEST_URL_FILE) {
  const base = `http://127.0.0.1:${other.port}`
  const alive = await fetch(`${base}/state`, {
    headers: { 'x-token': other.token },
    signal: AbortSignal.timeout(2000),
  }).then(x => x.ok, () => false)
  if (alive) {
    const window = openWindow(`${base}/?t=${other.token}`)
    await new Promise(resolve => window.on('close', resolve))
    process.exit(0)
  }
}

let game
// What ended the last match, if something went wrong: the name of a text and what goes into it.
let ended
const starcraftIsOpen = () =>
  new Promise(resolve => {
    const args = ['/FI', 'IMAGENAME eq StarCraft.exe', '/FO', 'CSV', '/NH']
    execFile('tasklist', args, (_, out) => resolve(/starcraft\.exe/i.test(out ?? '')))
  })

/** Starts a match. Returns the name of the text for what is wrong with it, if anything is. */
async function play(x) {
  const map = maps.find(m => m.file === x.map)
  const one = (value, of) => (of.includes(value) ? value : undefined)
  const races = Array.isArray(x.opponents) ? x.opponents.filter(r => 'tzpr'.includes(r)) : []
  if (!folder) return 'folderMissing'
  if (!map) return 'chooseMap'
  if (!races.length || races.length > map.players - (x.watch ? 0 : 1)) return 'tooMany'
  if (x.watch && races.length < 2) return 'tooMany'
  if (game) return 'matchRunning'
  if (await starcraftIsOpen()) return 'alreadyOpen'
  fs.writeFileSync(CHOICES_FILE, JSON.stringify(x, null, 2))
  const args = [
    path.join(HERE, 'play.mjs'),
    '--game', folder,
    '--map', path.join(folder, 'Maps', map.file),
    '--race', one(x.race, ['t', 'z', 'p', 'r']) ?? 'r',
    '--opponents', String(races.length),
    '--opponent-races', races.join(','),
    '--motion', one(x.motion, ['smooth', 'low-latency', 'off']) ?? 'smooth',
    '--fps', one(x.fps, ['display', 'vrr', 'unlimited', '60', '120', '144', '240']) ?? 'display',
    '--animation', x.animation === false ? 'off' : 'on',
    '--consume', one(x.consume, ['scaled', 'original']) ?? 'scaled',
    '--hotkeys', one(x.hotkeys, ['classic', 'sc2']) ?? 'classic',
    '--warnings', one(x.warnings, ['all', 'text', 'none']) ?? 'text',
    '--zoom', one(x.zoom, ['1', '0.85', '0.75', '0.65', '0.5']) ?? '0.75',
    '--response', one(x.response, ['fast', 'original']) ?? 'fast',
    ...(x.watch ? ['--watch'] : []),
    ...(x.debug ? ['--debug'] : []),
    ...(x.windowed ? ['--windowed'] : []),
    ...(x.originalGameplay ? ['--original-gameplay'] : []),
    ...(process.env.MENU_TEST_SECONDS ? ['--run-seconds', process.env.MENU_TEST_SECONDS] : []),
  ]
  let errors = ''
  ended = undefined
  const env = { ...process.env }
  if (DRAWN.has(language())) {
    const { terran, zerg, protoss, random, computer, players, skipCountdown } = texts(language())
    env.SB_TEXTS = JSON.stringify({
      terran, zerg, protoss, random, computer, players, skip: skipCountdown,
    })
  }
  game = spawn(process.execPath, args, { cwd: HERE, windowsHide: true, env })
  game.stdout.on('data', data => process.stdout.write(data))
  game.stderr.on('data', data => {
    process.stderr.write(data)
    errors = (errors + data).slice(-2000)
  })
  game.on('error', err => (errors += err.message))
  game.on('close', code => {
    game = undefined
    ended = code ? { text: 'didNotStart', error: errors.trim() || String(code) } : undefined
    if (closing) process.exit(0)
  })
}

const FILES = {
  '/': ['menu.html', 'text/html; charset=utf-8'],
}
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  const send = (status, body, type = 'application/json; charset=utf-8') => {
    response.writeHead(status, {
      'content-type': type,
      'cache-control': 'no-store',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'",
    })
    response.end(body)
  }
  const mine =
    request.headers.host === `127.0.0.1:${server.address().port}` &&
    (url.searchParams.get('t') === token || request.headers['x-token'] === token)
  if (!mine) return send(403, '{}')
  if (request.method === 'GET' && FILES[url.pathname]) {
    const [file, type] = FILES[url.pathname]
    return send(200, fs.readFileSync(path.join(HERE, file)), type)
  }
  if (request.method === 'GET' && url.pathname === '/state') {
    return send(200, JSON.stringify({ playing: !!game, ended }))
  }
  if (request.method === 'GET' && url.pathname === '/setup') {
    const keys = { ...DEFAULT_KEYS, ...readJson(KEYS_FILE) }
    return send(
      200,
      JSON.stringify({
        maps,
        folder,
        choices: readJson(CHOICES_FILE),
        keys,
        languages: LANGUAGES,
        language: language(),
        theme: settings.theme,
        texts: { ...texts('en'), ...texts(language()) },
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
  if (url.pathname === '/folder') {
    const error = await chooseFolder(texts(language()).chooseFolder)
    return send(200, JSON.stringify({ error, folder, maps }))
  }
  if (url.pathname === '/look') {
    if (LANGUAGES.includes(data.language)) settings.language = data.language
    if (['dark', 'light'].includes(data.theme)) settings.theme = data.theme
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

let closing = false
const url = `http://127.0.0.1:${server.address().port}/?t=${token}`
if (process.env.MENU_TEST_URL_FILE) {
  fs.writeFileSync(process.env.MENU_TEST_URL_FILE, url)
} else if (edge) {
  fs.mkdirSync(path.dirname(OPEN_FILE), { recursive: true })
  fs.writeFileSync(OPEN_FILE, JSON.stringify({ port: server.address().port, token }))
  const window = openWindow(url)
  window.on('close', () => {
    closing = true
    if (!game) process.exit(0)
  })
} else {
  console.log(`Open this address in your browser: ${url}`)
}
