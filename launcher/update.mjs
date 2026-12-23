// Finds a newer version on GitHub, and installs it once the player asks for it.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const REPOSITORY = 'rpradocamargo/better-starcraft-remastered'
export const WEBSITE = `https://github.com/${REPOSITORY}/releases/latest`
const SETUP = 'Better-StarCraft-Remastered-Setup.exe'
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

/** Looks for updates now and then, for as long as the menu is open. */
export function openUpdates({ installed, folder, log = console.error }) {
  let found
  let state = 'ready'
  let done = 0
  async function look() {
    if (state === 'busy') return
    try {
      const answer = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'better-starcraft-remastered' },
        signal: AbortSignal.timeout(15000),
      })
      const release = answer.ok ? readRelease(await answer.json(), installed) : undefined
      if (release && state !== 'busy') found = release
    } catch (err) {
      // Without internet there is nothing to tell. It looks again later.
      log(err.message)
    }
  }
  look()
  setInterval(look, 6 * HOURS).unref()
  // The installer that brought this version, once it has closed.
  setTimeout(() => {
    try {
      if (state !== 'busy') fs.rmSync(folder, { recursive: true, force: true })
    } catch (err) {
      log(err.message)
    }
  }, 5000).unref()
  return {
    show: () => found && { version: found.version, state, done },
    isBusy: () => state === 'busy',
    /** The installer ends this menu, and opens the new one. `mayInstall` is asked once it is there. */
    async install(mayInstall) {
      if (!found || state === 'busy') return
      state = 'busy'
      done = 0
      try {
        const setup = await download(found, folder, x => (done = Math.round(x * 100) / 100))
        const wrong = await mayInstall()
        if (wrong) {
          state = 'ready'
          return wrong
        }
        // On its own, as it has to outlive this program.
        const child = spawn(setup, [], { detached: true, stdio: 'ignore', cwd: path.dirname(folder) })
        const code = await new Promise((resolve, reject) => child.on('error', reject).on('close', resolve))
        throw new Error(`The installer ended with ${code}.`)
      } catch (err) {
        log(err.message)
        state = 'failed'
      }
    },
  }
}
