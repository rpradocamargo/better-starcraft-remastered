// Finds players for a ranked match of one, two or three against as many. The one who has waited
// longest opens a room on their PC, and the others get its code. The match itself never comes here.
import { DurableObject } from 'cloudflare:workers'
import { arrange } from './arrange.js'

/** How long the one who hosts may take to open the room. */
const OPENING = 45_000
/** A menu says "ping" every 25 seconds. One that has been silent for this long is gone. */
const SILENT = 70_000
/** How often those who wait are looked at again: with time they are matched with others further away. */
const AGAIN = 5000
const nameOf = x => String(x ?? '').replace(/[\p{C}<>\\]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player'

/** Those who look for the same kind of match with the same version. */
export class Ranked extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(request) {
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    const [player, mode] = ['x-player', 'x-mode'].map(x => request.headers.get(x))
    server.serializeAttachment({ player, mode, at: Date.now() })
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
      const heard = Math.max(x.at, this.ctx.getWebSocketAutoResponseTimestamp(x.ws)?.getTime() ?? 0)
      if (now - heard > SILENT) x.ws.close(4000, 'silent')
      else if (x.since && !x.match) waiting.push(x)
    }
    waiting.sort((a, b) => a.since - b.since)
    const size = Number(waiting[0]?.mode[0] ?? 1)
    for (const teams of arrange(waiting, size, now)) {
      const all = teams.flat()
      const host = all.reduce((a, b) => (b.since < a.since ? b : a))
      // The host's team comes first, and the host first in it.
      const seats = [...teams].sort((a, b) => b.includes(host) - a.includes(host))
        .flatMap((team, i) => team.sort((a, b) => (b === host) - (a === host)).map(x => ({ ...x, team: i })))
      const match = crypto.randomUUID()
      const passes = seats.map(() => crypto.randomUUID())
      seats.forEach((x, seat) => this.keep({ ...x, match, seat, pass: passes[seat], until: seat ? undefined : now + OPENING }))
      seats[0].ws.send(JSON.stringify({ type: 'host', match, passes }))
      for (const x of seats.slice(1)) x.ws.send(JSON.stringify({ type: 'found' }))
      console.log(JSON.stringify({ event: 'match', mode: size, apart: Math.round(Math.max(...all.map(x => x.rating)) - Math.min(...all.map(x => x.rating))) }))
    }
    this.tell(gone)
    const all = this.players(gone)
    const until = all.map(x => x.until).filter(Boolean)
    const open = all.filter(x => !x.match).length
    // Someone alone is only looked after: they may have gone without a word.
    if (open || until.length) await this.ctx.storage.setAlarm(Math.min(...until, now + (open > 1 ? AGAIN : SILENT)))
    else await this.ctx.storage.deleteAlarm()
  }

  /** Tells those who wait how many there are, and how many friends of theirs. */
  tell(gone) {
    const waiting = this.players(gone).filter(x => x.since && !x.match)
    for (const x of waiting) {
      const text = JSON.stringify({ type: 'waiting', players: waiting.length, friends: x.party ? waiting.filter(y => y.party === x.party).length - 1 : undefined })
      if (x.told === text) continue
      this.keep({ ...x, told: text })
      x.ws.send(text)
    }
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 400) return ws.close(4001, 'too long')
    let x
    try {
      x = JSON.parse(message)
    } catch {
      return
    }
    const own = ws.deserializeAttachment()
    if (x?.type === 'look' && !own.since) {
      const rating = await this.env.LADDER.getByName(own.mode).rating(own.player)
      // The same player can look for one match only: the last window counts.
      for (const y of this.players(ws)) if (y.player === own.player) y.ws.close(4003, 'elsewhere')
      const party = String(x.party ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 20)
      this.keep({ ws, ...own, name: nameOf(x.name), party: party || undefined, rating, since: Date.now() })
      return this.pair()
    }
    if (x?.type === 'code' && own.match && own.seat === 0 && /^[0-9a-f]{64}$/.test(x.code)) {
      const all = this.players().filter(y => y.match === own.match).sort((a, b) => a.seat - b.seat)
      await this.env.LADDER.getByName(own.mode).open(own.match, all.map(y => ({ player: y.player, name: y.name, team: y.team })))
      // Someone may have left meanwhile: the others look again then.
      if (all.some(y => y.ws.readyState !== WebSocket.OPEN || y.ws.deserializeAttachment().match !== own.match)) return
      for (const y of all) {
        if (y.seat) y.ws.send(JSON.stringify({ type: 'join', code: x.code, match: y.match, pass: y.pass }))
        else y.ws.send(JSON.stringify({ type: 'ready' }))
        this.keep({ ws: y.ws, player: y.player, mode: y.mode, at: y.at })
        y.ws.close(1000, 'done')
      }
      await this.pair()
    }
  }

  /** Someone left before they were all together: the others wait again, in their old place. */
  async leave(ws) {
    const { match } = ws.deserializeAttachment() ?? {}
    if (match) {
      for (const x of this.players(ws).filter(x => x.match === match)) {
        this.keep({ ...x, match: undefined, seat: undefined, pass: undefined, team: undefined, until: undefined, told: undefined })
        x.ws.send(JSON.stringify({ type: 'again' }))
      }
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
      if (!x.until || x.until > Date.now()) continue
      x.ws.close(4002, 'too slow')
      await this.leave(x.ws)
    }
    await this.pair()
  }
}
