// Co-op missions: a hero and a teammate against computers. Each is made for the match, as a mission in
// StarCraft's own format: the ground is that of a map in the player's StarCraft, and the players, the
// objectives, the waves and the hero's strength are written here. The game runs it like any mission.
import fs from 'node:fs'
import path from 'node:path'
import { describeMap, sections } from './maps.mjs'
import { writeMpq } from './mpq.mjs'
import { FILES, openStorage } from './terrain.mjs'

// Who is who in a mission.
const [ME, ALLY, FOE, FOE2, NOBODY] = [0, 1, 2, 3, 11]
const RACES = { z: 0, t: 1, p: 2 }
const HALL = { z: 131, t: 106, p: 154 }
const WORKER = { z: 41, t: 7, p: 64 }
const SUPPLY = { z: 42, t: 109, p: 156 }
/** Second counts of triggers go by faster than those of a clock, at the speed matches are played. */
const SECOND = 1.5

/** `escort`: who comes with the hero. `techs`: what the hero can cast, by StarCraft's numbers. */
export const HEROES = [
  { id: 'raynor', name: 'Jim Raynor', unit: 28, race: 't', escort: [0, 0, 34], techs: [8] },
  { id: 'stukov', name: 'Alexei Stukov', unit: 100, race: 't', escort: [32, 32, 34], techs: [1, 10] },
  { id: 'kerrigan', name: 'Sarah Kerrigan', unit: 51, race: 'z', escort: [38, 38, 37], techs: [10, 13, 14, 19] },
  { id: 'kukulza', name: 'Kukulza', unit: 55, race: 'z', escort: [43, 43], techs: [] },
  { id: 'zeratul', name: 'Zeratul', unit: 75, race: 'p', escort: [61, 65], techs: [] },
  { id: 'fenix', name: 'Fenix', unit: 78, race: 'p', escort: [65, 66], techs: [] },
  { id: 'artanis', name: 'Artanis', unit: 88, race: 'p', escort: [60, 70], techs: [] },
  { id: 'tassadar', name: 'Tassadar', unit: 79, race: 'p', escort: [65, 65, 66], techs: [19, 20] },
]
export const SKILLS = ['might', 'vigor', 'armor', 'escort']
export const DIFFICULTIES = {
  casual: { size: 0.6, every: 240, first: 240, minerals: 0, upgrades: 0, xp: 0.75 },
  normal: { size: 1, every: 210, first: 210, minerals: 500, upgrades: 0, xp: 1 },
  hard: { size: 1.6, every: 180, first: 180, minerals: 2000, upgrades: 1, xp: 1.5 },
  brutal: { size: 2.4, every: 150, first: 150, minerals: 6000, upgrades: 2, xp: 2.25 },
}
const STASIS_CELL = 168
const TEMPLE = 175
const HYBRID = 76
/** `starts`: which of the map's are for you, your teammate and the two enemies. Places are in tiles. */
export const MISSIONS = [
  { id: 'cells', map: "(4)Opposing City States '98.scm", name: 'The Hybrid Cells', starts: [0, 1, 2, 3],
    goals: [[34, 100], [92, 70], [104, 112]], goal: STASIS_CELL, xp: 600,
    text: "Samir Duran is breeding hybrids.\r\nDestroy the three hybrid cells.\r\nYour hero returns to base after a while when it falls." },
  { id: 'temple', map: '(4)Alpha Draconis.scm', name: "The Xel'Naga Temple", starts: [0, 1, 2, 3],
    goals: [[66, 40]], goal: TEMPLE, defend: { casual: 12, normal: 15, hard: 18, brutal: 20 }, xp: 600,
    text: "Duran's hybrids are after the temple.\r\nKeep it standing until the time is up.\r\nYour hero returns to base after a while when it falls." },
]

/** What a level takes: a little more each time, without an end. */
export const xpFor = level => 200 + 100 * (level - 1)
export function levelOf(xp) {
  let level = 1
  while (xp >= xpFor(level)) xp -= xpFor(level++)
  return { level, into: xp, next: xpFor(level) }
}
/** What the skills do for a hero. */
export const strength = skills => ({
  damage: 1 + 0.1 * (skills.might ?? 0),
  health: 1 + 0.15 * (skills.vigor ?? 0),
  // Less and less, as enough armor would stop every shot.
  armor: Math.floor(1.5 * Math.sqrt(skills.armor ?? 0)),
  escort: Math.min(12, skills.escort ?? 0),
})

// The numbers of StarCraft's units and weapons, out of the player's own copy.
let numbers
function readNumbers(folder) {
  if (numbers) return numbers
  const read = openStorage(folder)
  const [units, weapons] = [read('arr/units.dat'), read('arr/weapons.dat')]
  numbers = {
    of: unit => ({
      shields: units.readUInt16LE(2700 + unit * 2), hp: units.readUInt32LE(3156 + unit * 4), armor: units[8856 + unit],
      weapons: [units[5892 + unit], units[6348 + unit]].filter(x => x < 130),
    }),
    damage: weapon => [weapons.readUInt16LE(3640 + weapon * 2), weapons.readUInt16LE(3900 + weapon * 2)],
  }
  return numbers
}

/** Where units can walk, for each tile of a map. */
export function walkable(folder, { width, height, terrain }, tiles) {
  const read = openStorage(folder)
  const [groups, flags] = ['cv5', 'vf4'].map(x => read(`TileSet/${FILES[terrain]}.${x}`))
  return Uint8Array.from({ length: width * height }, (_, i) => {
    const index = groups.readUInt16LE((tiles[i] >> 4) * 52 + 20 + (tiles[i] & 15) * 2)
    for (let n = 0; n < 16; n++) if (!(flags.readUInt16LE(index * 32 + n * 2) & 1)) return 0
    return 1
  })
}

function strings() {
  const all = []
  return {
    add(text) {
      const known = all.indexOf(text)
      return known >= 0 ? known + 1 : all.push(text)
    },
    pack() {
      const head = Buffer.alloc(2 + all.length * 2 + 1)
      head.writeUInt16LE(all.length)
      let at = head.length
      const parts = all.map((x, i) => {
        head.writeUInt16LE(at, 2 + i * 2)
        const part = Buffer.from(`${x}\0`, 'latin1')
        at += part.length
        return part
      })
      return Buffer.concat([head, ...parts])
    },
  }
}

// Conditions and actions of triggers, named as StarCraft's map editor names them.
const [AT_LEAST, EXACTLY] = [0, 10]
const [SET, ADD, TAKE] = [7, 8, 9]
const [MEN, BUILDINGS] = [230, 231]
const condition = (id, { place = 0, player = 0, amount = 0, unit = 0, how = 0 } = {}) => {
  const out = Buffer.alloc(20)
  out.writeUInt32LE(place); out.writeUInt32LE(player, 4); out.writeUInt32LE(amount, 8)
  out.writeUInt16LE(unit, 12); out[14] = how; out[15] = id
  return out
}
const action = (id, { place = 0, text = 0, time = 0, player = 0, to = 0, unit = 0, how = 0, flags = 4 } = {}) => {
  const out = Buffer.alloc(32)
  out.writeUInt32LE(place); out.writeUInt32LE(text, 4); out.writeUInt32LE(time, 12)
  out.writeUInt32LE(player, 16); out.writeUInt32LE(to >>> 0, 20); out.writeUInt16LE(unit, 24)
  out[26] = id; out[27] = how; out[28] = flags
  return out
}
const always = () => condition(22)
const has = (player, how, amount, unit) => condition(2, { player, how, amount, unit })
const deaths = (player, how, amount, unit) => condition(15, { player, how, amount, unit })
const victory = () => action(1)
const defeat = () => action(2)
const again = () => action(3)
const say = text => action(9, { text })
const create = (player, count, unit, place) => action(44, { place, player, unit, how: count, flags: 20 })
const attack = (player, unit, from, to) => action(46, { place: from, player, to, unit, how: 2, flags: 20 })
const count = (player, how, amount, unit) => action(45, { player, to: amount, unit, how, flags: 20 })
const pay = (player, amount) => action(26, { player, to: amount, unit: 2, how: ADD })
const script = (name, place) => action(16, { place, to: Buffer.from(name, 'latin1').readUInt32LE() })
const order = name => action(15, { to: Buffer.from(name, 'latin1').readUInt32LE() })
const ally = player => action(57, { player, unit: 2 })
const follow = (place, player, unit) => action(38, { place: 64, player, to: place, unit, flags: 20 })
const give = (player, to, unit) => action(48, { place: 64, player, to, unit, flags: 20 })
const ping = place => action(28, { place })
const trigger = (players, conditions, actions) => {
  const out = Buffer.alloc(2400)
  conditions.forEach((x, i) => x.copy(out, i * 20))
  actions.forEach((x, i) => x.copy(out, 320 + i * 32))
  for (const x of players) out[2372 + x] = 1
  return out
}
const placed = (unit, x, y, player, amount = 0) => {
  const out = Buffer.alloc(36)
  out.writeUInt16LE(x, 4); out.writeUInt16LE(y, 6); out.writeUInt16LE(unit, 8)
  out.writeUInt16LE(amount ? 0x13 : 0x0f, 14)
  out[16] = player; out[17] = out[18] = out[19] = 100
  out.writeUInt32LE(amount, 20)
  return out
}

/** The enemies of a wave: more of them, and worse ones, as the match goes on. */
function wave(n, race, size) {
  const some = x => Math.min(40, Math.round(x * size))
  const all = race === 'z'
    ? [[37, some(4 + 2 * n)], [38, n > 1 ? some(1.5 * n) : 0], [39, n > 5 ? some((n - 4) / 2) : 0], [43, n > 3 && n % 2 ? some(n) : 0]]
    : [[65, some(1 + n)], [66, n > 1 ? some(n) : 0], [61, n > 4 ? some((n - 3) / 2) : 0], [HYBRID, n % 3 === 0 ? Math.max(1, some(n / 4)) : 0]]
  return all.filter(x => x[1] > 0)
}

/**
 * Makes the mission. `team` is you and your teammate: each a hero with its level and skills, and
 * the number of who plays it, which a computer doesn't have. Returns the file and who plays in it.
 */
export function makeMission({ folder, mission, difficulty, team }) {
  const humans = [ME, ALLY].filter(x => team[x].userId)
  const file = path.join(folder, 'Maps', mission.map)
  const about = describeMap(file)
  const kept = new Map([...sections(file)].map(([name, data]) => [name, Buffer.from(data)]))
  const { width, height } = about
  const rules = DIFFICULTIES[difficulty]
  // For tests: everything comes this many times sooner.
  const hurry = Number(process.env.COOP_HURRY) || 1
  const elapsed = seconds => condition(12, { amount: Math.round(seconds * SECOND / hurry), how: AT_LEAST })
  const say_ = strings()
  const tiles = new Uint16Array(width * height)
  for (let i = 0; i < tiles.length; i++) tiles[i] = kept.get('MTXM').readUInt16LE(i * 2)
  const free = walkable(folder, about, tiles)
  const isFree = (x, y, w, h) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (i < 0 || j < 0 || i >= width || j >= height || !free[j * width + i]) return false
    }
    return true
  }
  /** The nearest place to a tile with room around it. */
  const room = ([x, y], size) => {
    for (let far = 0; far < 24; far++) for (let j = -far; j <= far; j++) for (let i = -far; i <= far; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) === far && isFree(x + i - (size >> 1), y + j - (size >> 1), size, size)) return [x + i, y + j]
    }
    return [x, y]
  }

  const starts = mission.starts.map(i => [about.starts[i * 2], about.starts[i * 2 + 1]])
  const races = [...team.map(x => x.hero.race), 'z', 'p']
  // From each base a little towards the middle, clear of the building.
  const fronts = starts.map(([x, y]) => {
    const [i, j] = [width / 2 - x, height / 2 - y]
    const long = Math.hypot(i, j)
    return room([Math.round(x + i / long * 9), Math.round(y + j / long * 9)], 5)
  })
  const goals = mission.goals.map(x => room(x, 6))

  // What stands on the map: what is under the ground stays, the rest is ours.
  const units = []
  const before = kept.get('UNIT')
  for (let i = 0; i + 36 <= before.length; i += 36) {
    if ([176, 177, 178, 188].includes(before.readUInt16LE(i + 8))) units.push(before.subarray(i, i + 36))
  }
  starts.forEach(([x, y], player) => {
    const [px, py] = [x * 32, y * 32]
    const race = races[player]
    units.push(placed(214, px, py, player), placed(HALL[race], px, py, player))
    const [, fy] = fronts[player]
    for (let i = 0; i < 6; i++) units.push(placed(WORKER[race], px - 80 + i * 32, py + (fy >= y ? 72 : -72), player))
    if (race === 'z') units.push(placed(SUPPLY.z, px, py - 64, player), placed(SUPPLY.z, px + 32, py - 64, player))
    })
  team.forEach(({ hero }, i) => units.push(placed(hero.unit, fronts[i][0] * 32, fronts[i][1] * 32, i)))
  // One tile for each guard, not another's.
  const taken = new Set()
  const free1 = ([x, y]) => {
    for (let far = 0; far < 12; far++) for (let j = -far; j <= far; j++) for (let i = -far; i <= far; i++) {
      const key = `${x + i},${y + j}`
      if (Math.max(Math.abs(i), Math.abs(j)) !== far || taken.has(key) || !isFree(x + i - 1, y + j - 1, 3, 3)) continue
      if (goals.some(g => Math.abs(g[0] - x - i) < 4 && Math.abs(g[1] - y - j) < 4)) continue
      taken.add(key)
      return [x + i, y + j]
    }
    return [x, y]
  }
  const holder = mission.defend ? ME : FOE
  goals.forEach(([x, y]) => {
    units.push(placed(mission.goal, x * 32, y * 32, holder))
    if (mission.defend) return
    // Guards, more of them the harder it is.
    const guards = Math.max(2, Math.round(4 * rules.size))
    for (let i = 0; i < guards; i++) {
      const angle = i / guards * 2 * Math.PI
      const [gx, gy] = free1([Math.round(x + Math.cos(angle) * 5), Math.round(y + Math.sin(angle) * 5)])
      units.push(placed([38, 66, 37][i % 3], gx * 32 + 16, gy * 32 + 16, i % 3 === 1 ? FOE2 : FOE))
    }
  })
  kept.set('UNIT', Buffer.concat(units))

  // Places that the triggers name.
  const places = Buffer.alloc(255 * 20)
  const place = (number, x, y, half, name) => {
    const at = (number - 1) * 20
    places.writeUInt32LE(Math.max(0, x * 32 - half), at); places.writeUInt32LE(Math.max(0, y * 32 - half), at + 4)
    places.writeUInt32LE(Math.min(width * 32, x * 32 + half), at + 8); places.writeUInt32LE(Math.min(height * 32, y * 32 + half), at + 12)
    places.writeUInt16LE(say_.add(name), at + 16)
    return number
  }
  const anywhere = 64
  places.writeUInt32LE(width * 32, 63 * 20 + 8); places.writeUInt32LE(height * 32, 63 * 20 + 12); places.writeUInt16LE(say_.add('Anywhere'), 63 * 20 + 16)
  const base = starts.map(([x, y], i) => place(1 + i, x, y, 320, `Base ${i + 1}`))
  const front = fronts.map(([x, y], i) => place(5 + i, x, y, 96, `Front ${i + 1}`))
  const aims = goals.map(([x, y], i) => place(9 + i, x, y, 128, `Goal ${i + 1}`))
  const mine = place(20, ...fronts[ME], 64, 'Hero')
  // Beside the hero, not under it.
  const beside = [ME, ALLY].map(i => place(21 + i, ...room([fronts[i][0] + (starts[i][0] > fronts[i][0] ? -4 : 4), fronts[i][1] + 2], 3), 96, `Escort ${i + 1}`))
  kept.set('MRGN', places)

  const could = team.map(x => strength(x.skills ?? {}))
  const all = []
  const add = (players, conditions, ...actions) => all.push(trigger(players, conditions, actions))
  const text = x => say_.add(x)
  // The beginning.
  for (const x of humans) {
    add([x], [always()], action(12, { text: text(mission.text) }), action(10, { place: front[x] }), say(text(mission.text)),
      action(26, { player: x, to: 200, unit: 0, how: SET }), ...aims.map(ping))
  }
  // One team that wins together and sees what the other sees.
  add([ME], [always()], ally(ALLY), order('+Vi1'))
  add([ALLY], [always()], ally(ME), order('+Vi0'))
  add([FOE], [always()], ally(FOE2), order('+Vi3'))
  add([FOE2], [always()], ally(FOE), order('+Vi2'))
  const ai = { z: 'ZMCx', t: 'TMCx', p: 'PMCx' }
  if (!humans.includes(ALLY)) add([ALLY], [always()], action(26, { player: ALLY, to: 400, unit: 0, how: SET }), script(ai[races[ALLY]], base[ALLY]))
  for (const foe of [FOE, FOE2]) {
    // One enemy base is enough for a casual match.
    if (foe === FOE2 && difficulty === 'casual') continue
    add([foe], [always()], pay(foe, 50 + rules.minerals), script(ai[races[foe]], base[foe]))
  }
  // Waves: against each of the two bases by turns, or against what is to be defended.
  const last = mission.defend ? mission.defend[difficulty] * 60 : 60 * 60
  let n = 0
  for (let at = rules.first; at < last && n < 24; at += rules.every) {
    n++
    const foe = n % 2 ? FOE : FOE2
    const to = mission.defend ? aims[0] : base[n % 4 < 2 ? ME : ALLY]
    const from = place(30 + n, ...fronts[foe], 160, `Wave ${n}`)
    const who = wave(n, races[foe], rules.size)
    add([foe], [elapsed(at)], ...who.map(([unit, x]) => create(foe, x, unit, from)), attack(foe, MEN, from, to))
    // Whoever stopped on the way goes on.
    add([foe], [elapsed(at + 60)], attack(foe, MEN, from, to))
    if (n === 1 || n % 3 === 0) add(humans, [elapsed(at)], say(text(n === 1 ? 'The first attack is on its way.' : 'A hybrid leads the next attack.')), ping(front[foe]))
  }
  kept.set('MRGN', places)
  // The hero comes back 40 seconds after it fell: a loop of the triggers takes about 1.3 seconds.
  const LOOPS = 30
  for (const [player, own] of [[ME, 186], [ALLY, 187]]) {
    const who = team[player].hero
    const told = humans.includes(player)
    if (told) add([player], [has(player, EXACTLY, 0, who.unit), deaths(player, EXACTLY, 0, own)], say(text(`${who.name} has fallen and will return.`)), again())
    add([player], [has(player, EXACTLY, 0, who.unit)], count(player, ADD, 1, own), again())
    add([player], [has(player, EXACTLY, 0, who.unit), deaths(player, AT_LEAST, LOOPS, own)],
      create(player, 1, who.unit, front[player]), count(player, SET, 0, own),
      ...(told ? [say(text(`${who.name} is back.`)), ping(front[player])] : []), again())
  }
  // A computer's hero goes where yours is.
  if (!humans.includes(ALLY)) {
    add([ALLY], [deaths(ALLY, AT_LEAST, 8, 185)], follow(mine, ME, team[ME].hero.unit), attack(ALLY, team[ALLY].hero.unit, anywhere, mine), count(ALLY, SET, 0, 185), again())
    add([ALLY], [always()], count(ALLY, ADD, 1, 185), again())
  }
  // Those who come with a hero: at the start, and again every four minutes.
  for (const player of humans) {
    const { escort } = team[player].hero
    const squad = {}
    for (let i = 0; i < could[player].escort; i++) {
      const unit = escort[i % escort.length]
      squad[unit] = (squad[unit] ?? 0) + 1
    }
    for (let i = 0; i < 12 && could[player].escort; i++) {
      add([player], [elapsed(5 + i * 240)], ...Object.entries(squad).map(([unit, x]) => create(player, x, Number(unit), beside[player])),
        ...(i ? [say(text('Reinforcements have arrived.'))] : []))
    }
  }
  // For tests: the hero falls.
  if (process.env.COOP_FALL) add([ME], [elapsed(Number(process.env.COOP_FALL))], action(22, { player: ME, unit: team[ME].hero.unit, flags: 20 }))
  // For tests: your side goes for the objective by itself.
  if (process.env.COOP_AUTO) for (const x of humans) aims.forEach((to, i) => add([x], [elapsed(60 + i * 260)], attack(x, MEN, anywhere, to)))
  // How it ends: for both alike. Of someone who left, StarCraft makes what they had nobody's.
  const lost = unit => humans.map(x => has(x, EXACTLY, 0, unit))
  if (mission.defend) {
    add([ME], [always()], action(14, { time: Math.round(last * SECOND / hurry), how: SET }))
    add(humans, [elapsed(last)], victory())
    if (humans.includes(ALLY)) add([ALLY], [has(NOBODY, AT_LEAST, 1, mission.goal)], give(NOBODY, ALLY, mission.goal))
    add(humans, [elapsed(3), ...lost(mission.goal), has(NOBODY, EXACTLY, 0, mission.goal)], defeat())
  } else {
    for (let left = 2; left; left--) add(humans, [has(FOE, EXACTLY, left, mission.goal)], say(text(left === 1 ? 'One hybrid cell is left.' : 'Two hybrid cells are left.')))
    add(humans, [elapsed(3), has(FOE, EXACTLY, 0, mission.goal)], victory())
  }
  // The temple is a building too, of whoever has it.
  if (mission.defend) {
    for (const x of humans) add(humans, [elapsed(3), has(x, EXACTLY, 1, BUILDINGS), has(x, EXACTLY, 1, mission.goal), ...humans.filter(y => y !== x).map(y => has(y, EXACTLY, 0, BUILDINGS))], defeat())
  } else add(humans, [elapsed(3), ...lost(BUILDINGS)], defeat())
  kept.set('TRIG', Buffer.concat(all))

  // The hero's strength, and names.
  const game = readNumbers(folder)
  const stats = Buffer.alloc(4168, 0)
  stats.fill(1, 0, 228)
  const change = (unit, name, { damage = 1, health = 1, armor = 0, cost = 1 } = {}) => {
    const now = game.of(unit)
    stats[unit] = 0
    stats.writeUInt32LE(Math.round((now.hp >>> 8) * health) * 256, 228 + unit * 4)
    stats.writeUInt16LE(Math.min(65535, Math.round(now.shields * health)), 1140 + unit * 2)
    stats[1596 + unit] = Math.min(255, now.armor + armor)
    // What it costs is what killing it counts for.
    for (const [at, x] of [[1824, 1], [2280, cost], [2736, cost]]) stats.writeUInt16LE(x, at + unit * 2)
    stats.writeUInt16LE(say_.add(name), 3192 + unit * 2)
    return now.weapons.map(x => [x, damage])
  }
  // Weapons have no "as usual": all have to be written down.
  const weapons = new Map(team.flatMap(({ hero, level, userId }, i) => [
    ...change(hero.unit, userId ? `${hero.name}, level ${level}` : hero.name, could[i]),
    ...(hero.id === 'tassadar' ? [[84, could[i].damage]] : []),
  ]))
  change(HYBRID, 'Hybrid', { cost: 300 })
  change(mission.goal, mission.defend ? "Xel'Naga Temple" : 'Hybrid Cell', { health: mission.defend ? 1 : 0.6, cost: 500 })
  for (let i = 0; i < 130; i++) {
    const [damage, more] = game.damage(i)
    stats.writeUInt16LE(Math.min(65535, Math.round(damage * (weapons.get(i) ?? 1))), 3648 + i * 2)
    stats.writeUInt16LE(more, 3908 + i * 2)
  }
  kept.set('UNIx', stats)
  // What a hero can cast is known from the start.
  const techs = Buffer.alloc(1672)
  techs.fill(1, 0, 12 * 44); techs.fill(1, 24 * 44, 25 * 44); techs.fill(1, 26 * 44)
  for (const player of humans) for (const x of team[player].hero.techs) {
    techs[12 * 44 + player * 44 + x] = 1
    techs[26 * 44 + player * 44 + x] = 0
  }
  kept.set('PTEx', techs)
  // Upgrades that the enemies start with.
  const upgrades = Buffer.alloc(2318)
  const U = 61
  for (let p = 0; p < 13; p++) for (let u = 0; u < U; u++) upgrades[(p === 12 ? 24 : p) * U + u] = u < 16 ? 3 : 1
  upgrades.fill(1, 26 * U)
  if (rules.upgrades) for (const p of [FOE, FOE2]) for (const u of [3, 5, 10, 11, 12, 13, 15]) {
    upgrades[12 * U + p * U + u] = rules.upgrades
    upgrades[26 * U + p * U + u] = 0
  }
  kept.set('PUPx', upgrades)

  const owners = Buffer.from([6, humans.includes(ALLY) ? 6 : 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0])
  kept.set('OWNR', owners); kept.set('IOWN', owners)
  kept.set('SIDE', Buffer.from([...races.map(x => RACES[x]), 5, 5, 5, 5, 4, 4, 4, 4]))
  const forces = Buffer.alloc(20)
  forces.set([0, 0, 1, 1, 0, 0, 0, 0])
  ;['Allies', "Duran's hybrids"].forEach((x, i) => forces.writeUInt16LE(say_.add(x), 8 + i * 2))
  // Allied, sharing victory and sight.
  forces.set([14, 14], 16)
  kept.set('FORC', forces)
  const about_ = Buffer.alloc(4)
  about_.writeUInt16LE(say_.add(mission.name)); about_.writeUInt16LE(say_.add(mission.text), 2)
  kept.set('SPRP', about_)
  kept.set('MBRF', Buffer.alloc(0))
  kept.set('STR ', say_.pack())
  for (const x of ['STRx', 'WAV ', 'SWNM', 'UNIS', 'PTEC', 'UPGR', 'TECS', 'UPGS', 'IVER']) kept.delete(x)
  const version = Buffer.alloc(2)
  version.writeUInt16LE(205)
  kept.set('VER ', version)
  // What this version of the format has besides: everything as usual.
  const usual = (size, flags) => Buffer.alloc(size).fill(1, 0, flags)
  kept.set('UPGx', usual(794, 61))
  kept.set('TECx', usual(396, 44))
  kept.set('IVE2', Buffer.from([11, 0]))
  kept.set('COLR', Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]))
  kept.delete('TYPE')

  const chk = Buffer.concat([['TYPE', Buffer.from('RAWB', 'latin1')], ...kept].flatMap(([name, data]) => {
    const head = Buffer.alloc(8)
    head.write(name.padEnd(4), 'latin1')
    head.writeUInt32LE(data.length, 4)
    return [head, data]
  }))
  const slot = (playerId, race, teamId, userId) => ({
    type: userId ? 'human' : 'umsComputer', typeId: userId ? 6 : 5, race, playerId, teamId, ...(userId ? { userId } : {}),
  })
  return {
    data: writeMpq([['staredit\\scenario.chk', chk]]),
    slots: [...team.map((x, i) => slot(i, races[i], 1, x.userId)), slot(FOE, 'z', 2), slot(FOE2, 'p', 2)],
    places: { starts, fronts, goals },
  }
}

/** How far along a hero is: its level, and how many points there are left for its skills. */
export function heroOf(progress, id) {
  const { xp = 0, skills = {} } = progress.heroes?.[id] ?? {}
  const about = levelOf(xp)
  return { ...about, xp, skills, points: about.level - 1 - Object.values(skills).reduce((a, b) => a + b, 0) }
}

/** Writes the mission where play.mjs reads it from. */
export function writeMission(to, options) {
  const { data, slots, places } = makeMission(options)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.writeFileSync(to, data)
  fs.writeFileSync(`${to}.json`, JSON.stringify({ slots }))
  return { places, slots }
}
