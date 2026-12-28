// Looks for another player. The service (see match/) only introduces the two: it asks the one who has
// waited longer to open a room, and passes the room's code on to the other.
import WebSocket from 'ws'

/** Where the service is. Without it there is nothing to find players with. */
export const SERVICE = process.env.SB_MATCH_URL ?? 'wss://better-starcraft-match.metrixone-global.workers.dev'
const PING = 25_000

/**
 * `kind`: 'coop' or 'duel', `want`: what has to be the same for both, besides the version.
 * `host()`: opens a room and resolves to its code, or to nothing, `join(code)`: enters one,
 * `left()`: the other is gone before that, `done()`: the code is on its way to the other.
 */
export function lookFor({ kind, want = '', version, host, join, left, done, changed = () => {}, log = () => {} }) {
  const since = Date.now()
  let state = 'connecting'
  let others = {}
  let socket, again, stopped = false, tries = 0, turn = 0
  const set = x => {
    state = x
    changed()
  }
  const connect = () => {
    const ws = (socket = new WebSocket(`${SERVICE}/find?${new URLSearchParams({ kind, version, want })}`, { handshakeTimeout: 10_000 }))
    let heard = Date.now()
    const ping = setInterval(() => {
      if (Date.now() - heard > PING * 2.5) return ws.terminate()
      if (ws.readyState === WebSocket.OPEN) ws.send('ping')
    }, PING)
    ws.on('error', err => log(`find: ${err.message}`))
    ws.on('close', code => {
      clearInterval(ping)
      log(`find: closed ${code}`)
      if (stopped || ws !== socket) return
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
        others = x.others ?? {}
        set('waiting')
      } else if (x.type === 'found') set('found')
      else if (x.type === 'again') {
        turn++
        left()
        set('waiting')
      }
      else if (x.type === 'host') {
        set('found')
        const now = ++turn
        const code = await host()
        if (stopped || now !== turn) return
        if (code && ws.readyState === WebSocket.OPEN) {
          stopped = true
          ws.send(JSON.stringify({ type: 'code', code }))
          setTimeout(() => ws.terminate(), 5000).unref()
          done()
        } else ws.close()
      } else if (x.type === 'join' && /^[0-9a-f]{64}$/.test(x.code)) {
        stop()
        join(x.code)
      }
    })
  }
  const stop = () => {
    stopped = true
    clearTimeout(again)
    socket?.close()
  }
  connect()
  return { stop, show: () => ({ kind, want, state, others, seconds: Math.floor((Date.now() - since) / 1000) }) }
}
