// A match with players elsewhere. The host's PC runs the relay the game needs, and a program of its
// own (link.exe) joins the players' PCs through their routers, so nobody has to set anything up. What
// the launchers tell each other goes the same way: who is there, the map, and the start.
import { spawn } from 'node:child_process'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

import { playerKey, startRelay } from './relay.mjs'

/** One of the programs an online match needs. */
export const programIn = (tools, name) => path.join(tools, process.platform === 'win32' ? `${name}.exe` : name)
const RACES = ['t', 'z', 'p', 'r']
const race = x => (RACES.includes(x) ? x : 'r')
/** How many players a team of a match with teams can have. */
const SIZES = [2, 3, 4]
const computerFrom = x => ({ race: race(x?.race), team: x?.team === 1 ? 1 : 0 })
/** A name that can be shown anywhere, whatever another player's launcher sent. */
export const nameOf = x =>
  String(x ?? '').replace(/[\p{C}<>\\]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player'
export const hashOf = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const isHash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
/** The code to join with, out of whatever was pasted around it. */
export const codeOf = x => /[0-9a-f]{64}/i.exec(String(x ?? '').replace(/\s/g, ''))?.[0].toLowerCase()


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
 *
 * `ranked`: the service brought the players together, who don't know each other. The host has
 * `{ size, passes }`, how many are in a team and by what each seat's player is known, a guest the
 * `{ pass }` of its own. Such a match starts by itself once all are there, and the room closes after
 * it. No map is taken from another player: `nextMap()` gives the host one of StarCraft's own.
 */
export function openRoom({ code, me, tools, version, inbox, findMap, ranked, nextMap, play, changed = () => {}, log = () => {} }) {
  const isHost = !code
  // The seats of the first team come first, and the host's is the first of all.
  const teamOf = seat => (ranked ? Math.floor(seat / ranked.size) : 0)
  const all = isHost && ranked ? ranked.passes.length : undefined
  const own = { id: 1, name: nameOf(me.name), race: race(me.race), key: playerKey(), has: true, seat: 0, team: 0 }
  const room = {
    isHost, code, state: 'opening', error: undefined, me: isHost ? 1 : undefined,
    players: isHost ? [own] : [], computers: [], map: undefined, playing: false,
    // With 2, 3 or 4 there are two teams of up to so many, players and computers alike.
    teamSize: 0,
    startsAt: undefined, started: false,
  }
  let relay, link, port, stopped = false
  // The guests' numbers as link.exe gives them are their ids less one.
  const guests = () => room.players.filter(x => x.id !== 1)
  const tell = (to, message) => link?.say(`to ${to} ${JSON.stringify(message)}`)
  const seen = x => ({ id: x.id, name: x.name, race: x.race, has: x.has, ping: x.ping, relayed: x.relayed, playing: x.playing, seat: x.seat, team: x.team })
  // A ranked match starts by itself, a moment after nothing stands in its way.
  let starting
  const COUNTDOWN = 6000
  const countDown = () => {
    if (!ranked || room.started) return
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
        type: 'room', startsIn: room.startsAt && Math.max(0, room.startsAt - Date.now()), you: x.id, players: room.players.map(seen), computers, teamSize: room.teamSize,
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
        : room.players.length >= Math.min(all ?? 8, room.teamSize * 2 || 8, room.map?.players ?? 8) ? 'onlineFull' : undefined
      // Everyone in a ranked match has a seat, which nobody else can take.
      const seat = ranked ? ranked.passes.indexOf(x.pass) : room.players.length
      const stranger = ranked && (seat < 1 || room.players.some(y => y.seat === seat))
      if (no || stranger || !/^[\w+/]{43}=$/.test(x.key)) {
        tell(id - 1, { type: 'no', reason: no ?? 'onlineVersion' })
        setTimeout(() => link?.say(`drop ${id - 1}`), 1500)
        return
      }
      room.players.push({ id, name: nameOf(x.name), race: race(x.race), key: { publicKey: x.key }, has: false, seat, team: teamOf(seat) })
      // To the side with fewer players.
      if (room.teamSize) room.players.at(-1).team = on(room.players.slice(0, -1), 1) < on(room.players.slice(0, -1), 0) ? 1 : 0
      fit()
      if (room.players.length === all) {
        clearTimeout(alone)
        return tryMap()
      }
      return spread()
    }
    if (!known) return
    // While someone plays, their launcher asks whether the host is still there.
    if (x.type === 'there') return tell(id - 1, { type: 'here' })
    if (x.type === 'race') known.race = race(x.race)
    else if (x.type === 'team') return void move(known, id)
    else if (x.type === 'have') known.has = x.hash === room.map?.hash
    else if (x.type === 'over') {
      known.playing = false
      if (finish()) return
    } else if (x.type === 'cannot') {
      if (ranked && !room.started && x.hash === room.map?.hash) return tryMap()
      return
    } else if (x.type === 'need') {
      if (!ranked && x.hash === room.map?.hash) link.say(`file ${id - 1} ${room.map.path}`)
      return
    } else return
    spread()
  }
  const on = (list, team) => list.filter(x => x.team === team).length
  /** Computers make room for players, and nobody is left over on a team that is full. */
  const fit = () => {
    const most = Math.min(room.teamSize * 2 || 8, room.map?.players ?? 8) - room.players.length
    room.computers = room.computers.slice(0, Math.max(0, most))
    if (!room.teamSize || ranked) return
    const everyone = [...room.players, ...room.computers]
    everyone.forEach((x, i) => {
      if (on(everyone.slice(0, i), x.team) >= room.teamSize) x.team = 1 - x.team
    })
  }
  /** To the other team. If that is full, someone there changes places: a computer, or whom the host wants to. */
  const move = (who, by) => {
    if (!room.teamSize || ranked || room.playing) return
    const to = 1 - who.team
    if (on([...room.players, ...room.computers], to) >= room.teamSize) {
      const other = room.computers.findLast(x => x.team === to) ?? (by === 1 ? room.players.findLast(x => x.team === to) : undefined)
      if (!other) return
      other.team = who.team
    }
    who.team = to
    spread()
  }

  const tryMap = () => {
    const file = nextMap()
    file ? offerMap(file) : close('onlineLost')
  }
  /** After a ranked match the room closes, once everyone is done. */
  const finish = () => {
    if (!ranked || !room.started || room.playing || room.players.some(x => x.id !== room.me && x.playing && isHost)) return false
    // What was told last still has to get there.
    setTimeout(close, 500)
    return true
  }
  // Someone who was to come doesn't.
  const alone = isHost && ranked ? setTimeout(() => close('onlineNoAnswer'), 60_000) : undefined

  // A guest's side.
  let received = []
  const wanted = new Set()
  const lookForMap = () => {
    const { map } = room
    if (!map || map.path) return
    map.path = findMap(map.file, map.hash)
    if (!map.path && ranked) return tell(0, { type: 'cannot', hash: map.hash })
    const mine = path.join(inbox, `${map.hash}${path.extname(map.file).toLowerCase()}`)
    if (!map.path && fs.existsSync(mine) && hashOf(mine) === map.hash) map.path = mine
    if (map.path) return tell(0, { type: 'have', hash: map.hash })
    if (!wanted.has(map.hash)) tell(0, { type: 'need', hash: map.hash })
    wanted.add(map.hash)
  }
  const hearHost = x => {
    if (x.type === 'here') return there?.()
    if (x.type === 'no') return close(['onlineVersion', 'onlineBusy', 'onlineFull'].includes(x.reason) ? x.reason : 'onlineLost')
    if (x.type === 'room' && Array.isArray(x.players)) {
      room.me = x.you
      room.state = 'open'
      room.players = x.players.slice(0, 8).map(y => ({ ...y, name: nameOf(y.name), race: race(y.race) }))
      room.computers = (x.computers ?? []).slice(0, 7).map(computerFrom)
      room.teamSize = SIZES.includes(x.teamSize) ? x.teamSize : 0
      room.startsAt = Number.isFinite(x.startsIn) ? Date.now() + x.startsIn : undefined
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

  /** Whether the host's PC still answers. Without it a lost match may not be one. */
  let there
  const isThere = () => new Promise(resolve => {
    if (isHost || stopped) return resolve(isHost)
    const late = setTimeout(() => resolve(false), 8000)
    there = () => {
      clearTimeout(late)
      resolve(true)
    }
    tell(0, { type: 'there' })
  })

  const begin = async session => {
    room.playing = room.started = true
    room.startsAt = undefined
    room.error = undefined
    changed()
    const { map } = room
    const error = await play({ map: map.path, session: { ...session, mapName: map.name }, isThere })
    room.playing = false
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
      return tell(0, { type: 'hello', version, name: own.name, race: own.race, key: own.key.publicKey, pass: ranked?.pass })
    }
    if (what === 'left') {
      if (!isHost) return close('onlineLost')
      // Someone who wasn't let in changes nothing by leaving.
      if (!room.players.some(x => x.id === Number(first) + 1)) return
      room.players = room.players.filter(x => x.id !== Number(first) + 1)
      if (ranked && !room.playing) return room.started ? finish() : close('onlineLost')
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
    const exe = programIn(tools, 'link')
    if (isHost) {
      relay = await startRelay({
        coordinator: programIn(tools, 'coordinator'), relay: programIn(tools, 'relay'), log: (who, x) => log(`${who}: ${x}`),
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
      players: room.players.map(seen), computers: room.computers, teamSize: room.teamSize, playing: room.playing,
      ping: room.ping, relayed: room.relayed,
      map: room.map && { name: room.map.name, players: room.map.players, hash: room.map.hash, has: !!room.map.path },
      ready: !problem(), problem: problem(), ranked: !!ranked, started: room.started,
      startsIn: room.startsAt && Math.max(0, Math.ceil((room.startsAt - Date.now()) / 1000)),
    }),
    setMap: file => {
      if (!isHost || ranked || room.map?.path === file.path || room.playing) return
      offerMap(file)
    },
    setRace: x => {
      if (isHost) {
        own.race = race(x)
        spread()
      } else tell(0, { type: 'race', race: race(x) })
    },
    setComputers: x => {
      if (!isHost || ranked || room.playing) return
      room.computers = x.map(computerFrom)
      fit()
      spread()
    },
    setTeams: size => {
      if (!isHost || ranked || room.playing || (size && !SIZES.includes(size))) return
      // From everyone alone to teams: one here, one there. What was arranged by hand stays.
      if (!room.teamSize) [...room.players, ...room.computers].forEach((x, i) => { x.team = i % 2 })
      room.teamSize = size || 0
      // Those who are too many for smaller teams are players already here: the teams stay as large as they need.
      if (room.teamSize && room.players.length > room.teamSize * 2) room.teamSize = Math.ceil(room.players.length / 2)
      fit()
      spread()
    },
    /** `who`: a player's id, or `{ computer }` with its number in the list. */
    changeTeam: who => {
      if (!isHost) return tell(0, { type: 'team' })
      const x = Number.isInteger(who?.computer) ? room.computers[who.computer] : room.players.find(y => y.id === who)
      if (x) move(x, 1)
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
    const { computers } = room
    // Teams together. The host stays the first, which the relay needs.
    const players = room.players.toSorted((a, b) => a.seat - b.seat)
    const slots = [
      ...players.map(y => ({ type: 'human', typeId: 6, race: y.race, userId: y.id, teamId: y.team })),
      ...computers.map(y => ({ type: 'computer', typeId: 5, race: y.race, teamId: y.team })),
    ]
    const teams = ranked ? ranked.size > 1 : room.teamSize > 0
    if (teams) slots.sort((a, b) => a.teamId - b.teamId)
    else for (const x of slots) x.teamId = 0
    room.playing = true
    changed()
    const { map } = room
    const [gameId, seed] = [randomUUID(), randomInt(2 ** 31)]
    try {
      const s = await relay.createSession({ gameId, seed, players: players.map((x, slot) => ({ slot, publicKey: x.key.publicKey })) })
      const session = x => ({
        me: x.id, host: 1, gameId, seed,
        // How many are in the first team, if there are teams.
        ...(teams ? { top: on(slots.map(y => ({ team: y.teamId })), 0) } : {}),
        ranked: !!ranked,
        users: players.map(y => ({ id: y.id, name: y.name })),
        slots,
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
      ranked ? close('onlineLost') : spread()
      return 'onlineLost'
    }
  }

  function offerMap(file) {
    room.map = { ...file, hash: hashOf(file.path) }
    for (const x of guests()) x.has = false
    fit()
    spread()
  }
  function problem() {
    if (room.playing || room.players.some(x => x.playing)) return 'matchRunning'
    if (all && room.players.length < all) return 'onlineAlone'
    if (!room.map) return 'chooseMap'
    if (room.players.length + room.computers.length < 2) return 'onlineAlone'
    if (room.teamSize && [0, 1].some(x => !on([...room.players, ...room.computers], x))) return 'teamEmpty'
    if (room.players.length + room.computers.length > room.map.players) return 'tooMany'
    if (room.players.some(x => !x.has)) return 'onlineMapOnWay'
  }
}
