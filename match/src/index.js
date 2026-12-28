// Finds ranked matches (ranked.js) and keeps the ladders (ladder.js).
import { DurableObject } from 'cloudflare:workers'

export { Ladder } from './ladder.js'
export { Ranked } from './ranked.js'

const MODES = ['1v1', '2v2', '3v3']
// What 1.7.0 asks for. Its menus only know `/find`, where two players are introduced and nothing is kept.
const KINDS = { coop: ['casual', 'normal', 'hard', 'brutal'], duel: [''] }
/** How long the one who hosts may take to open the room. */
const OPENING = 45_000
/** A menu says "ping" every 25 seconds. One that has been silent for this long is gone. */
const SILENT = 70_000

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (['/ranked', '/ladder', '/result'].includes(url.pathname)) return ladder(request, url, env)
    if (url.pathname !== '/find') return new Response('Better StarCraft Remastered: matchmaking', { status: url.pathname === '/' ? 200 : 404 })
    const [kind, version, want] = ['kind', 'version', 'want'].map(x => url.searchParams.get(x) ?? '')
    if (!Object.hasOwn(KINDS, kind) || !KINDS[kind].includes(want) || !/^[0-9a-f]{16}-\d{1,12}$/.test(version)) return new Response('', { status: 400 })
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('', { status: 426 })
    const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? '' })
    if (!success) return new Response('', { status: 429 })
    // Only players with the same version of the mod and of StarCraft can play together.
    return env.QUEUE.getByName(`${kind} ${version}`).fetch(request)
  },
}

const hex = data => [...new Uint8Array(data)].map(x => x.toString(16).padStart(2, '0')).join('')
/** A player is known by a secret that their launcher made up. Only its hash is kept, so nobody can be taken for another. */
async function playerOf(request) {
  const secret = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') ?? '')?.[1]
  return secret && hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))
}

async function ladder(request, url, env) {
  const empty = status => new Response('', { status })
  const mode = url.searchParams.get('mode')
  const player = await playerOf(request)
  if (!MODES.includes(mode)) return empty(400)
  if (!player) return empty(401)
  const { success } = await env.LIMIT.limit({ key: `ladder ${request.headers.get('CF-Connecting-IP') ?? ''}` })
  if (!success) return empty(429)
  if (url.pathname === '/ladder') return Response.json(await env.LADDER.getByName(mode).show(player))
  if (url.pathname === '/ranked') {
    const version = url.searchParams.get('version') ?? ''
    if (!/^[0-9a-f]{16}-\d{1,12}$/.test(version)) return empty(400)
    if (request.headers.get('Upgrade') !== 'websocket') return empty(426)
    // Only players with the same version of the mod and of StarCraft can play together.
    const headers = new Headers(request.headers)
    headers.delete('Authorization')
    headers.set('x-player', player)
    headers.set('x-mode', mode)
    return env.RANKED.getByName(`${mode} ${version}`).fetch(new Request(request, { headers }))
  }
  if (request.method !== 'POST') return empty(405)
  if (Number(request.headers.get('Content-Length') ?? 1e9) > 1000) return empty(413)
  const x = await request.json().catch(() => undefined)
  const fits = /^[0-9a-f-]{36}$/.test(x?.match) && Array.isArray(x.results) && x.results.length <= 6 && x.results.every(y => [0, 1, 2, 3].includes(y))
  if (!fits) return empty(400)
  const known = await env.LADDER.getByName(mode).report(player, x.match, { results: x.results, cut: x.cut === true })
  return empty(known ? 204 : 404)
}

/** Those who look for the same kind of match with the same version, in 1.7.0. */
export class Queue extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(request) {
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ id: crypto.randomUUID(), want: new URL(request.url).searchParams.get('want') ?? '', since: Date.now() })
    await this.pair()
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Everyone here with what is known of them, but not `gone`. */
  players(gone) {
    return this.ctx.getWebSockets().filter(x => x !== gone && x.readyState === WebSocket.OPEN).map(ws => ({ ws, ...ws.deserializeAttachment() }))
  }
  keep({ ws, ...rest }) {
    ws.serializeAttachment(rest)
  }

  async pair(gone) {
    const now = Date.now()
    const waiting = []
    for (const x of this.players(gone)) {
      const heard = Math.max(x.since, this.ctx.getWebSocketAutoResponseTimestamp(x.ws)?.getTime() ?? 0)
      if (now - heard > SILENT) x.ws.close(4000, 'silent')
      else if (!x.with) waiting.push(x)
    }
    waiting.sort((a, b) => a.since - b.since)
    for (const want of new Set(waiting.map(x => x.want))) {
      const same = waiting.filter(x => x.want === want)
      for (let i = 0; i + 1 < same.length; i += 2) {
        const [host, guest] = [same[i], same[i + 1]]
        this.keep({ ...host, with: guest.id, until: now + OPENING, hosts: true })
        this.keep({ ...guest, with: host.id })
        host.ws.send(JSON.stringify({ type: 'host' }))
        guest.ws.send(JSON.stringify({ type: 'found' }))
        console.log(JSON.stringify({ event: 'pair', want }))
      }
    }
    this.count(gone)
    const until = this.players(gone).map(x => x.until).filter(Boolean)
    // Those still waiting are looked after too: one of them may have gone without a word.
    if (until.length || waiting.length) await this.ctx.storage.setAlarm(Math.min(...until, now + SILENT))
    else await this.ctx.storage.deleteAlarm()
  }

  /** Tells those who wait how many others wait for something else. */
  count(gone) {
    const waiting = this.players(gone).filter(x => !x.with)
    const others = {}
    for (const x of waiting) others[x.want] = (others[x.want] ?? 0) + 1
    for (const x of waiting) {
      const text = JSON.stringify(others)
      if (x.told === text) continue
      this.keep({ ...x, told: text })
      x.ws.send(JSON.stringify({ type: 'waiting', others }))
    }
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 200) return ws.close(4001, 'too long')
    let x
    try {
      x = JSON.parse(message)
    } catch {
      return
    }
    const host = this.players().find(y => y.ws === ws)
    if (x?.type !== 'code' || !host?.hosts || !/^[0-9a-f]{64}$/.test(x.code)) return
    const guest = this.players().find(y => y.id === host.with)
    if (!guest) return
    guest.ws.send(JSON.stringify({ type: 'join', code: x.code }))
    // They have each other now.
    for (const y of [guest, host]) y.ws.close(1000, 'done')
    await this.pair()
  }

  /** Someone left before the two were together: the other waits again, in the old place. */
  async leave(ws) {
    const { id, with: other } = ws.deserializeAttachment() ?? {}
    const left = other && this.players(ws).find(x => x.id === other && x.with === id)
    if (left) {
      this.keep({ ws: left.ws, id: left.id, want: left.want, since: left.since })
      left.ws.send(JSON.stringify({ type: 'again' }))
    }
    await this.pair(ws)
  }
  async webSocketClose(ws) {
    ws.close(1000)
    await this.leave(ws)
  }
  async webSocketError(ws) {
    await this.leave(ws)
  }

  async alarm() {
    for (const x of this.players()) {
      if (x.until > Date.now()) continue
      if (!x.until) continue
      x.ws.close(4002, 'too slow')
      await this.leave(x.ws)
    }
    await this.pair()
  }
}
