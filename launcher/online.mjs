// A match with players elsewhere. The host's PC runs the relay the game needs, and a program of its
// own (link.exe) joins the players' PCs through their routers, so nobody has to set anything up. What
// the launchers tell each other goes the same way: who is there, the map, and the start.
import { spawn } from 'node:child_process'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

import { DIFFICULTIES, HEROES, MISSIONS, SKILLS } from './coop.mjs'
import { playerKey, startRelay } from './relay.mjs'

const RACES = ['t', 'z', 'p', 'r']
const race = x => (RACES.includes(x) ? x : 'r')
/** A name that can be shown anywhere, whatever another player's launcher sent. */
export const nameOf = x =>
  String(x ?? '').replace(/[\p{C}<>\\]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player'
export const hashOf = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const isHash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
/** The code to join with, out of whatever was pasted around it. */
export const codeOf = x => /[0-9a-f]{64}/i.exec(String(x ?? '').replace(/\s/g, ''))?.[0].toLowerCase()

const whole = (x, most) => (Number.isInteger(x) && x >= 0 ? Math.min(x, most) : 0)
/** The hero of a co-op player, with no more than such a hero can have. */
function heroFrom(x) {
  const { id } = HEROES.find(y => y.id === x?.id) ?? HEROES[0]
  const level = Math.max(1, whole(x?.level, 100000))
  let left = level - 1
  const skills = {}
  for (const name of SKILLS) left -= skills[name] = whole(x?.skills?.[name], left)
  return { id, level, skills }
}
const coopFrom = x => ({
  mission: (MISSIONS.find(y => y.id === x?.mission) ?? MISSIONS[0]).id,
  difficulty: Object.hasOwn(DIFFICULTIES, x?.difficulty) ? x.difficulty : 'normal',
})
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function startLink(exe, args, on) {
  const child = spawn(exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  let error
  child.stdin.on('error', () => {})
  child.on('error', err => (error = err.message))
  child.on('close', () => on('closed', error))
  readline.createInterface(child.stdout).on('line', line => {
    const [, what, rest = ''] = /^(\w+) ?(.*)$/.exec(line) ?? []
    if (what === 'error') error = rest
    else if (what) on(what, rest)
  })
  return {
    say: line => child.stdin.write(`${line}\n`),
    stop: () => child.stdin.end(),
  }
}

/**
 * A room that this PC opened or joined.
 *
 * `tools`: the folder of the programs, `version`: what has to be the same for all players, `inbox`:
 * the folder for maps that others send, `findMap(name, hash)`: a file here with that map, `play`:
 * starts the match with what goes to play.mjs, `changed`: called whenever something is new to show.
 * A co-op mission has `coop`, the mission and its difficulty, and `makeMission(coop, team)`, which
 * makes its map and says who plays in it. A guest learns from the host which of the two it is.
 *
 * `found`: the two don't know each other. Then the match starts by itself, once, and the room closes
 * after it. No map is taken from the other: `nextMap()` gives the host one of StarCraft's own.
 */
export function openRoom({ code, me, coop, tools, version, inbox, findMap, makeMission, found = false, nextMap, play, changed = () => {}, log = () => {} }) {
  const isHost = !code
  const own = { id: 1, name: nameOf(me.name), race: race(me.race), hero: heroFrom(me.hero), key: playerKey(), has: true }
  const room = {
    isHost, code, state: 'opening', error: undefined, me: isHost ? 1 : undefined,
    players: isHost ? [own] : [], computers: [], map: undefined, playing: false,
    coop: coop && coopFrom(coop),
    found, startsAt: undefined, started: false,
  }
  let relay, link, port, stopped = false
  // The guests' numbers as link.exe gives them are their ids less one.
  const guests = () => room.players.filter(x => x.id !== 1)
  const tell = (to, message) => link?.say(`to ${to} ${JSON.stringify(message)}`)
  const seen = x => ({ id: x.id, name: x.name, race: x.race, hero: x.hero, has: x.has, ping: x.ping, relayed: x.relayed, playing: x.playing })
  // A match of two who found each other starts by itself, a moment after nothing stands in its way.
  let starting
  const COUNTDOWN = 6000
  const countDown = () => {
    if (!found || room.started) return
    if (problem()) {
      clearTimeout(starting)
      starting = room.startsAt = undefined
    } else if (!starting) {
      room.startsAt = Date.now() + COUNTDOWN
      starting = setTimeout(() => {
        starting = room.startsAt = undefined
        if (!stopped && !problem()) start()
      }, COUNTDOWN)
    }
  }
  const spread = () => {
    if (isHost) countDown()
    const { map, computers } = room
    for (const x of guests()) {
      tell(x.id - 1, {
        type: 'room', startsIn: room.startsAt && Math.max(0, room.startsAt - Date.now()), you: x.id, players: room.players.map(seen), computers, coop: room.coop,
        map: map && { name: map.name, file: path.basename(map.path), hash: map.hash, players: map.players, size: map.size },
      })
    }
    changed()
  }
  const close = (error, about) => {
    if (stopped) return
    stopped = true
    clearTimeout(starting)
    clearTimeout(alone)
    room.startsAt = undefined
    room.state = 'closed'
    if (error) room.error = { text: error, error: about }
    link?.stop()
    relay?.stop()
    changed()
  }

  // The host's side.
  const hearGuest = (id, x) => {
    const known = room.players.find(y => y.id === id)
    if (x.type === 'hello' && !known) {
      const no = x.version !== version ? 'onlineVersion' : room.playing ? 'onlineBusy'
        : room.players.length >= (room.coop || found ? 2 : 8) || (room.map && room.players.length >= room.map.players) ? 'onlineFull' : undefined
      if (no || !/^[\w+/]{43}=$/.test(x.key)) {
        tell(id - 1, { type: 'no', reason: no ?? 'onlineVersion' })
        setTimeout(() => link?.say(`drop ${id - 1}`), 1500)
        return
      }
      room.players.push({ id, name: nameOf(x.name), race: race(x.race), hero: heroFrom(x.hero), key: { publicKey: x.key }, has: false })
      fitComputers()
      clearTimeout(alone)
      if (found && !room.coop) return tryMap()
      return spread()
    }
    if (!known) return
    if (x.type === 'race') known.race = race(x.race)
    else if (x.type === 'hero') known.hero = heroFrom(x.hero)
    else if (x.type === 'have') known.has = x.hash === room.map?.hash
    else if (x.type === 'over') {
      known.playing = false
      if (finish()) return
    } else if (x.type === 'cannot') {
      if (found && !room.started && x.hash === room.map?.hash) return room.coop ? close('coopFailed') : tryMap()
      return
    } else if (x.type === 'need') {
      if (!found && x.hash === room.map?.hash) link.say(`file ${id - 1} ${room.map.path}`)
      return
    } else return
    spread()
  }
  const fitComputers = () => {
    const most = Math.min(8, room.map?.players ?? 8) - room.players.length
    room.computers = room.computers.slice(0, Math.max(0, most))
  }

  const tryMap = () => {
    const file = nextMap()
    file ? offerMap(file) : close('onlineLost')
  }
  /** After the one match of two who found each other, the room closes when both are done. */
  const finish = () => {
    if (!found || !room.started || room.playing || room.players.some(x => x.id !== room.me && x.playing && isHost)) return false
    // What was told last still has to get there.
    setTimeout(close, 500)
    return true
  }
  // Whoever was to come doesn't.
  const alone = isHost && found ? setTimeout(() => close('onlineNoAnswer'), 60_000) : undefined

  // A guest's side.
  let received = []
  const wanted = new Set()
  const lookForMap = () => {
    const { map } = room
    if (!map || map.path) return
    if (room.coop) {
      // Out of one's own StarCraft it comes out the same.
      try {
        const made = makeMission(room.coop, room.players.map(x => ({ ...x.hero, userId: x.id })))
        if (hashOf(made.path) === map.hash) Object.assign(map, { path: made.path, made: true })
      } catch (err) {
        log(err.message)
      }
    } else map.path = findMap(map.file, map.hash)
    if (!map.path && found) return tell(0, { type: 'cannot', hash: map.hash })
    const mine = path.join(inbox, `${map.hash}${path.extname(map.file).toLowerCase()}`)
    if (!map.path && fs.existsSync(mine) && hashOf(mine) === map.hash) map.path = mine
    if (map.path) return tell(0, { type: 'have', hash: map.hash })
    if (!wanted.has(map.hash)) tell(0, { type: 'need', hash: map.hash })
    wanted.add(map.hash)
  }
  const hearHost = x => {
    if (x.type === 'no') return close(['onlineVersion', 'onlineBusy', 'onlineFull'].includes(x.reason) ? x.reason : 'onlineLost')
    if (x.type === 'room' && Array.isArray(x.players)) {
      room.me = x.you
      room.state = 'open'
      room.players = x.players.slice(0, 8).map(y => ({ ...y, name: nameOf(y.name), race: race(y.race) }))
      room.computers = (x.computers ?? []).slice(0, 7).map(race)
      room.startsAt = Number.isFinite(x.startsIn) ? Date.now() + x.startsIn : undefined
      room.coop = x.coop ? coopFrom(x.coop) : undefined
      for (const y of room.players) y.hero = heroFrom(y.hero)
      if (!x.map) room.map = undefined
      else if (isHash(x.map.hash) && /\.sc[mx]$/i.test(x.map.file)) {
        const same = room.map?.hash === x.map.hash
        room.map = {
          name: nameOf(x.map.name), file: path.basename(String(x.map.file)), hash: x.map.hash,
          players: Number(x.map.players) || 2, path: same ? room.map.path : undefined,
        }
        if (!same) lookForMap()
      }
      return changed()
    }
    if (x.type === 'start' && room.map?.path && room.map.hash === x.hash && !room.playing) {
      const { session } = x
      session.netcodeV2Setup.clientPrivateKey = own.key.privateKey
      session.netcodeV2Setup.homeRelay.addrs = [`127.0.0.1:${port}`]
      begin(session)
    }
  }

  const begin = async session => {
    room.playing = room.started = true
    room.startsAt = undefined
    room.error = undefined
    changed()
    const { map } = room
    const error = await play({ map: map.path, session: { ...session, mapName: map.name } })
    room.playing = false
    // A co-op mission is made anew for each match.
    if (session.coop) {
      if (isHost || map.made || path.dirname(map.path) === path.resolve(inbox)) fs.rmSync(map.path, { force: true })
      wanted.delete(map.hash)
      if (room.map === map) room.map = undefined
    }
    // The key was that match's only.
    if (isHost) own.playing = false
    else tell(0, { type: 'over' })
    if (error) room.error = error
    if (finish()) return changed()
    isHost ? spread() : changed()
  }

  const hear = (what, rest = '') => {
    log(`link: ${what} ${what === 'id' ? '' : rest}`)
    const [first, ...more] = rest.split(' ')
    if (what === 'closed') {
      return close(!isHost && room.state === 'opening' ? 'onlineNoAnswer' : room.state === 'opening' ? 'onlineNoInternet' : 'onlineLost', rest)
    }
    if (what === 'id') {
      room.code = first
      room.state = 'open'
      return changed()
    }
    if (what === 'port') return (port = Number(first))
    if (what === 'joined' && !isHost) {
      return tell(0, { type: 'hello', version, name: own.name, race: own.race, hero: own.hero, key: own.key.publicKey })
    }
    if (what === 'left') {
      if (!isHost) return close('onlineLost')
      room.players = room.players.filter(x => x.id !== Number(first) + 1)
      if (found && !room.playing) return room.started ? finish() : close('onlineLost')
      return spread()
    }
    if (what === 'path') {
      const [kind, time] = more
      const other = isHost ? room.players.find(x => x.id === Number(first) + 1) : room
      if (!other) return
      Object.assign(other, { relayed: kind === 'relayed', ping: Number(time) })
      return isHost ? spread() : changed()
    }
    if (what === 'file') {
      received.push(rest)
      const { map } = room
      const file = received.at(-1)
      if (map && !map.path && fs.statSync(file).size > 0 && hashOf(file) === map.hash) {
        const to = path.join(inbox, `${map.hash}${path.extname(map.file).toLowerCase()}`)
        fs.renameSync(file, to)
        lookForMap()
      } else fs.rmSync(file, { force: true })
      return changed()
    }
    if (what === 'from') {
      let message
      try {
        message = JSON.parse(more.join(' '))
      } catch {
        return
      }
      if (!message || typeof message !== 'object') return
      try {
        isHost ? hearGuest(Number(first) + 1, message) : hearHost(message)
      } catch (err) {
        log(`room: ${err.message}`)
      }
    }
  }

  const open = async () => {
    fs.mkdirSync(inbox, { recursive: true })
    const exe = path.join(tools, 'link.exe')
    if (isHost) {
      relay = await startRelay({
        coordinator: path.join(tools, 'coordinator.exe'), relay: path.join(tools, 'relay.exe'), log: (who, x) => log(`${who}: ${x}`),
      })
      if (stopped) return relay.stop()
      link = startLink(exe, ['host', String(relay.port)], hear)
    } else link = startLink(exe, ['join', code, inbox], hear)
  }
  open().catch(err => close('onlineLost', err.message))

  return {
    /** What the menu shows. */
    show: () => ({
      isHost, code: isHost ? room.code : undefined, state: room.state, error: room.error, me: room.me,
      players: room.players.map(seen), computers: room.computers, playing: room.playing,
      ping: room.ping, relayed: room.relayed,
      map: room.map && { name: room.map.name, players: room.map.players, hash: room.map.hash, has: !!room.map.path },
      ready: !problem(), problem: problem(), coop: room.coop, found, started: room.started,
      startsIn: room.startsAt && Math.max(0, Math.ceil((room.startsAt - Date.now()) / 1000)),
    }),
    setMap: file => {
      if (!isHost || room.coop || found || room.map?.path === file.path || room.playing) return
      offerMap(file)
    },
    setHero: x => {
      own.hero = heroFrom(x)
      isHost ? spread() : tell(0, { type: 'hero', hero: own.hero })
    },
    setCoop: x => {
      if (!isHost || !room.coop || found || room.playing) return
      room.coop = coopFrom(x)
      spread()
    },
    setRace: x => {
      if (isHost) {
        own.race = race(x)
        spread()
      } else tell(0, { type: 'race', race: race(x) })
    },
    setComputers: x => {
      if (!isHost || found || room.playing) return
      room.computers = x.map(race)
      fitComputers()
      spread()
    },
    remove: id => isHost && id !== 1 && link?.say(`drop ${id - 1}`),
    start,
    /** Whether others still play through this PC. */
    isNeeded: () => isHost && !stopped && guests().some(x => x.playing),
    leave: () => close(),
  }

  async function start() {
    const wrong = problem()
    if (!isHost || wrong) return wrong
    const { players, computers } = room
    room.playing = true
    changed()
    let made
    if (room.coop) {
      try {
        made = makeMission(room.coop, players.map(x => ({ ...x.hero, userId: x.id })))
        offerMap(made)
        for (let i = 0; i < 300 && room.players.length === 2 && !room.players[1].has; i++) await wait(100)
      } catch (err) {
        log(err.message)
      }
      if (stopped || room.players !== players || !players[1].has) {
        const wrong = made ? 'onlineLost' : 'coopFailed'
        room.playing = false
        room.map = undefined
        found ? close(wrong) : spread()
        return wrong
      }
    }
    const { map } = room
    const [gameId, seed] = [randomUUID(), randomInt(2 ** 31)]
    try {
      const s = await relay.createSession({ gameId, seed, players: players.map((x, slot) => ({ slot, publicKey: x.key.publicKey })) })
      const session = x => ({
        me: x.id, host: 1, gameId, seed, hero: x.hero,
        users: players.map(y => ({ id: y.id, name: y.name })),
        ...(made ? { coop: room.coop } : {}),
        slots: made?.slots ?? [
          ...players.map(y => ({ type: 'human', typeId: 6, race: y.race, userId: y.id })),
          ...computers.map(y => ({ type: 'computer', typeId: 5, race: y })),
        ],
        netcodeV2Setup: {
          token: s.tokens.get(players.indexOf(x)), homeRelay: { ...s.relay },
          roster: players.map((y, slot) => ({ slot, userId: y.id, homeRelayId: s.relay.relayId })),
          initialBufferTurns: s.bufferTurns,
        },
      })
      for (const x of players) x.playing = true
      for (const x of guests()) tell(x.id - 1, { type: 'start', hash: map.hash, session: session(x) })
      const mine = session(own)
      mine.netcodeV2Setup.clientPrivateKey = own.key.privateKey
      mine.netcodeV2Setup.homeRelay.addrs = [`127.0.0.1:${relay.port}`]
      spread()
      begin(mine)
    } catch (err) {
      room.playing = false
      log(err.message)
      found ? close('onlineLost') : spread()
      return 'onlineLost'
    }
  }

  function offerMap(file) {
    room.map = { ...file, hash: hashOf(file.path) }
    for (const x of guests()) x.has = false
    fitComputers()
    spread()
  }
  function problem() {
    if (room.playing || room.players.some(x => x.playing)) return 'matchRunning'
    if (room.coop) {
      const [one, other] = room.players
      return !other ? 'coopAlone' : one.hero.id === other.hero.id ? 'coopSameHero' : undefined
    }
    if (!room.map) return 'chooseMap'
    if (room.players.length + room.computers.length < 2) return 'onlineAlone'
    if (room.players.length + room.computers.length > room.map.players) return 'tooMany'
    if (room.players.some(x => !x.has)) return 'onlineMapOnWay'
  }
}
