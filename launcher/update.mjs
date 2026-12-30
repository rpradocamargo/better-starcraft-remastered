// Finds a newer version on GitHub. It is installed when the player asks for it, or by itself the next
// time the menu opens.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const REPOSITORY = 'rpradocamargo/better-starcraft-remastered'
export const WEBSITE = `https://github.com/${REPOSITORY}/releases/latest`
const MAC = process.platform === 'darwin'
const SETUP = MAC ? 'Better-StarCraft-Remastered.dmg' : 'Better-StarCraft-Remastered-Setup.exe'
const LARGEST = 500e6
const HOURS = 3600e3

const parts = version => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
export function isNewer(version, than) {
  const [a, b] = [parts(version), parts(than)]
  if (!a || !b) return false
  const i = a.findIndex((x, i) => x !== b[i])
  return i >= 0 && a[i] > b[i]
}

/** What to download, out of what GitHub says of its latest release. Nothing if that isn't newer. */
export function readRelease(release, installed) {
  const version = String(release?.tag_name ?? '').replace(/^v/, '')
  if (!isNewer(version, installed) || release.draft || release.prerelease) return undefined
  const setup = release.assets?.find(x => x.name === SETUP)
  const hash = /^sha256:([0-9a-f]{64})$/.exec(setup?.digest)?.[1]
  const from = `https://github.com/${REPOSITORY}/releases/download/`
  if (!hash || !setup.browser_download_url.startsWith(from)) return undefined
  if (!(setup.size > 0 && setup.size < LARGEST)) return undefined
  return { version, url: setup.browser_download_url, size: setup.size, hash }
}

/** Downloads the installer. It is only given its name once it is all there and is what GitHub has. */
export async function download({ url, size, hash }, folder, progress, get = fetch) {
  fs.rmSync(folder, { recursive: true, force: true })
  fs.mkdirSync(folder, { recursive: true })
  const part = path.join(folder, 'setup.part')
  // An update that stops coming is given up. A slow one isn't.
  const stop = new AbortController()
  let timer
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => stop.abort(new Error('The download stopped.')), 30000)
  }
  const file = await fs.promises.open(part, 'w')
  try {
    wait()
    const answer = await get(url, { signal: stop.signal })
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status}.`)
    const sum = createHash('sha256')
    let done = 0
    for await (const data of answer.body) {
      wait()
      done += data.length
      if (done > size) throw new Error('The download is too long.')
      sum.update(data)
      await file.writeFile(data)
      progress(done / size)
    }
    if (sum.digest('hex') !== hash) throw new Error('The download is damaged.')
  } finally {
    clearTimeout(timer)
    await file.close()
  }
  const setup = path.join(folder, SETUP)
  fs.renameSync(part, setup)
  return setup
}

// An installer that is all there: which version it is and what the file has to be.
const READY = 'ready.json'
// The version that was last installed without being asked for, so that one that fails isn't tried
// every time the menu opens.
const TRIED = 'update-tried.json'
const triedFile = folder => path.join(path.dirname(folder), TRIED)
const read = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}
const sumOf = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** The installer that was downloaded, if it is newer than what is installed and undamaged. */
export function readyUpdate(folder, installed) {
  const { version, hash } = read(path.join(folder, READY))
  if (!isNewer(version, installed)) return undefined
  const setup = path.join(folder, SETUP)
  try {
    return sumOf(setup) === hash ? { version, setup } : undefined
  } catch {
    return undefined
  }
}

// On a Mac nothing installs the app but this. The new one is there before the old one goes.
const MAC_SETUP = `set -e
dmg=$1 app=$2 at=$(mktemp -d)
trap 'hdiutil detach -quiet "$at" || true; rm -rf "$app.new"' EXIT
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$at" "$dmg"
rm -rf "$app.new" "$app.old"
ditto "$at/Better StarCraft Remastered.app" "$app.new"
codesign --verify "$app.new"
kill $3 $4
while kill -0 $3 2>/dev/null || kill -0 $4 2>/dev/null; do sleep 0.2; done
mv "$app" "$app.old"
mv "$app.new" "$app" || { mv "$app.old" "$app"; exit 1; }
rm -rf "$app.old"
open "$app"`
/** The app around these files. */
const macApp = here => /^.*?\.app(?=\/)/.exec(here)?.[0]
/** Whether the app is somewhere it can be replaced: not on the disk image, or where macOS hides it. */
export function canReplaceApp(here) {
  const app = macApp(here)
  if (!app || /^\/Volumes\/|\/AppTranslocation\//.test(app)) return false
  try {
    fs.accessSync(path.dirname(app), fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

/** Runs the installer, which ends this menu and opens the new one. Only returns if that failed. */
function runSetup(setup, folder) {
  // On its own, as it has to outlive this program.
  const [file, args] = MAC
    ? ['/bin/sh', ['-c', MAC_SETUP, 'update', setup, macApp(import.meta.dirname), String(process.ppid), String(process.pid)]]
    : [setup, []]
  const child = spawn(file, args, { detached: true, stdio: 'ignore', cwd: path.dirname(folder) })
  return new Promise((resolve, reject) => child.on('error', reject).on('close', resolve))
}

/** Installs what was downloaded before, if anything. Returns if there was nothing, or if it failed. */
export async function installReady(folder, installed, log = console.error) {
  const ready = readyUpdate(folder, installed)
  if (!ready || read(triedFile(folder)).version === ready.version) return
  try {
    fs.writeFileSync(triedFile(folder), JSON.stringify({ version: ready.version }))
    log(`The installer ended with ${await runSetup(ready.setup, folder)}.`)
  } catch (err) {
    log(err.message)
  }
}

/**
 * Looks for updates now and then, for as long as the menu is open. `mayDownload` says whether one is
 * to be downloaded without being asked for, now. `changed` is called when a download has ended.
 */
export function openUpdates({ installed, folder, mayDownload = () => false, changed = () => {}, log = console.error, get = fetch }) {
  let found
  let state = 'ready'
  let done = 0
  let downloading
  // The version whose download failed, which is left alone until the next look.
  let failed
  // Whether the player asked, who is then told right away.
  let asked = false
  const isReady = () => read(path.join(folder, READY)).version === found?.version
  /** Downloads what was found, once, however many ask for it. */
  const fetchFound = () => (downloading ??= (async () => {
    const { version, hash } = found
    const ready = readyUpdate(folder, installed)
    if (ready?.version === version) return ready.setup
    done = 0
    const setup = await download(found, folder, x => (done = Math.round(x * 100) / 100), get)
    fs.writeFileSync(path.join(folder, READY), JSON.stringify({ version, hash }))
    return setup
  })().finally(() => {
    downloading = undefined
    setTimeout(changed, 0)
  }))
  async function downloadAhead() {
    if (!found || downloading || state === 'busy' || failed === found.version || isReady() || !mayDownload()) return
    const { version } = found
    try {
      await fetchFound()
    } catch (err) {
      failed = version
      log(err.message)
    }
  }
  /** Whether there is a newer version, or nothing if that couldn't be found out. */
  async function look() {
    if (state === 'busy' || downloading) return true
    failed = undefined
    let answered = false
    try {
      const answer = await get(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'better-starcraft-remastered' },
        signal: AbortSignal.timeout(15000),
      })
      const release = answer.ok ? readRelease(await answer.json(), installed) : undefined
      answered = answer.ok
      if (release && state !== 'busy' && !downloading) found = release
    } catch (err) {
      // Without internet there is nothing to tell. It looks again later.
      log(err.message)
    }
    downloadAhead()
    return answered ? !!found : undefined
  }
  look()
  setInterval(look, 6 * HOURS).unref()
  // It may have to wait for the end of a match.
  setInterval(downloadAhead, 30000).unref()
  // The installer that brought this version, once it has closed.
  setTimeout(() => {
    try {
      const { version } = read(path.join(folder, READY))
      if (state !== 'busy' && !downloading && !isNewer(version, installed)) fs.rmSync(folder, { recursive: true, force: true })
    } catch (err) {
      log(err.message)
    }
  }, 5000).unref()
  return {
    /** What to tell the player. One that comes by itself is only told of when it is there. */
    show: automatic => found && (!automatic || asked || state !== 'ready' || isReady() || failed === found.version)
      ? { version: found.version, state, done } : undefined,
    isBusy: () => state === 'busy' || !!downloading,
    downloadAhead,
    check() {
      asked = true
      return look()
    },
    /** The installer ends this menu, and opens the new one. `mayInstall` is asked once it is there. */
    async install(mayInstall) {
      if (!found || state === 'busy') return
      state = 'busy'
      try {
        const setup = await fetchFound()
        const wrong = await mayInstall()
        if (wrong) {
          state = 'ready'
          return wrong
        }
        throw new Error(`The installer ended with ${await runSetup(setup, folder)}.`)
      } catch (err) {
        log(err.message)
        state = 'failed'
      }
    },
  }
}
