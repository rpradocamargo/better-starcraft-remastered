// Ranked matches: looks for players, tells the service how a match ended, and asks for the ladder.
// The service (see match/) only brings the players together. It asks the one who has waited longest
// to open a room, and passes the room's code on to the others.
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import WebSocket from 'ws'

/** Where the service is. */
export const SERVICE = process.env.SB_MATCH_URL ?? 'wss://better-starcraft-match.metrixone-global.workers.dev'
/** How many players are in a team. */
export const MODES = { '1v1': 1, '2v2': 2, '3v3': 3 }
const PING = 25_000
const RETRY = 15_000

/**
 * What this PC has to do with the ladder. `folder`: where the player's secret is kept, by which the
 * ladder knows the player. Results that couldn't be sent stay there too, until they can.
 */
export function openLadder({ folder, log = () => {}, changed = () => {} }) {
  const secretFile = path.join(folder, 'player.json')
  const resultsFile = path.join(folder, 'data', 'results.json')
  const read = file => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return undefined
    }
  }
  let secret = read(secretFile)?.secret
  const headers = () => {
    if (!/^[0-9a-f]{64}$/.test(secret)) {
      secret = randomBytes(32).toString('hex')
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(secretFile, JSON.stringify({ secret }, null, 2))
    }
    return { Authorization: `Bearer ${secret}` }
  }
  const ask = (what, mode, more = {}) =>
    fetch(`${SERVICE.replace(/^ws/, 'http')}/${what}?${new URLSearchParams({ mode })}`, { headers: headers(), signal: AbortSignal.timeout(10_000), ...more })

  let results = read(resultsFile) ?? []
  let sending, again
  const keep = () => {
    fs.mkdirSync(path.dirname(resultsFile), { recursive: true })
    fs.writeFileSync(resultsFile, JSON.stringify(results))
  }
  const send = () => (sending ??= (async () => {
    clearTimeout(again)
    for (const x of [...results]) {
      const { mode, ...body } = x
      // Whatever the service answers, it has it. Only without an answer it is sent again.
      const status = await ask('result', mode, { method: 'POST', body: JSON.stringify(body) }).then(y => y.status, () => 0)
      log(`result: ${status}`)
      if (!status || status === 429 || status >= 500) break
      results = results.filter(y => y !== x)
      keep()
    }
    if (results.length) (again = setTimeout(send, RETRY)).unref()
  })().finally(() => {
    sending = undefined
    changed()
  }))
  if (results.length) send()

  return {
    /** `result`: `{ mode, match, results, cut }`. */
    report(result) {
      results.push(result)
      keep()
      return send()
    },
    isBusy: () => !!sending,
    show: mode => ask('ladder', mode).then(x => (x.ok ? x.json() : undefined), () => undefined),
    look: x => lookFor({ ...x, headers: headers(), log, changed }),
  }
}

/**
 * `version`: what has to be the same for all, `me()`: the player's name and team code,
 * `host({ match, passes })`: opens a room and resolves to its code, or to nothing,
 * `join({ code, match, pass })`: enters one, `left()`: another player is gone before that,
 * `ready()`: the code is on its way to the others, `taken()`: another window looks for this player.
 */
function lookFor({ mode, version, me, headers, host, join, left, ready, taken, changed, log }) {
  const since = Date.now()
  let state = 'connecting'
  let players = 1, friends
  let socket, again, stopped = false, tries = 0, turn = 0
  const set = x => {
    state = x
    changed()
  }
  const connect = () => {
    const ws = (socket = new WebSocket(`${SERVICE}/ranked?${new URLSearchParams({ mode, version })}`, { headers, handshakeTimeout: 10_000 }))
    let heard = Date.now()
    const ping = setInterval(() => {
      if (Date.now() - heard > PING * 2.5) return ws.terminate()
      if (ws.readyState === WebSocket.OPEN) ws.send('ping')
    }, PING)
    ws.on('open', () => ws.send(JSON.stringify({ type: 'look', ...me() })))
    ws.on('error', err => log(`find: ${err.message}`))
    ws.on('close', code => {
      clearInterval(ping)
      log(`find: closed ${code}`)
      if (stopped || ws !== socket) return
      if (code === 4003) {
        stop()
        return taken()
      }
      if (state === 'found') left()
      turn++
      // Not all at the same moment after the service was away.
      again = setTimeout(connect, Math.min(30_000, 1000 * 2 ** tries++) * (0.5 + Math.random()))
      set('connecting')
    })
    ws.on('message', async data => {
      heard = Date.now()
      let x
      try {
        x = JSON.parse(data)
      } catch {
        return
      }
      if (stopped || !x) return
      log(`find: ${x.type}`)
      if (x.type === 'waiting') {
        tries = 0
        ;({ players, friends } = x)
        set('waiting')
      } else if (x.type === 'found') set('found')
      else if (x.type === 'again') {
        turn++
        left()
        set('waiting')
      } else if (x.type === 'host') {
        set('found')
        const now = ++turn
        const code = await host({ match: x.match, passes: x.passes })
        if (stopped || now !== turn) return
        if (code && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'code', code }))
        else ws.close()
      } else if (x.type === 'ready') {
        stop()
        ready()
      } else if (x.type === 'join' && /^[0-9a-f]{64}$/.test(x.code)) {
        stop()
        join({ code: x.code, match: x.match, pass: x.pass })
      }
    })
  }
  const stop = () => {
    stopped = true
    clearTimeout(again)
    socket?.close()
  }
  connect()
  return { stop, mode, show: () => ({ mode, state, players, friends, seconds: Math.floor((Date.now() - since) / 1000) }) }
}
