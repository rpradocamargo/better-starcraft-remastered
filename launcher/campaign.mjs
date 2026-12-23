// The campaigns: the missions are taken once out of the player's own StarCraft and stay on this PC.
import fs from 'node:fs'
import path from 'node:path'
import { writeMpq } from './mpq.mjs'

/** The missions in the order they are played, by the name of their folder in the game. */
export const CAMPAIGNS = [
  { id: 'terran', race: 't', name: 'Rebel Yell', missions: [
    ['terran/tutorial', 'Boot Camp'], ['terran/terran01', 'Wasteland'], ['terran/terran02', 'Backwater Station'],
    ['terran/terran03', 'Desperate Alliance'], ['terran/terran04', 'The Jacobs Installation'],
    ['terran/terran05', 'Revolution'], ['terran/terran06', 'Norad II'], ['terran/terran08', 'The Trump Card'],
    ['terran/terran09', 'The Big Push'], ['terran/terran11', 'New Gettysburg'], ['terran/terran12', 'The Hammer Falls'],
  ] },
  { id: 'zerg', race: 'z', name: 'Overmind', missions: [
    ['zerg/zerg01', 'Among the Ruins'], ['zerg/zerg02', 'Egression'], ['zerg/zerg03', 'The New Dominion'],
    ['zerg/zerg04', 'Agent of the Swarm'], ['zerg/zerg05', 'The Amerigo'], ['zerg/zerg06', 'The Dark Templar'],
    ['zerg/zerg07', 'The Culling'], ['zerg/zerg08', 'Eye for an Eye'], ['zerg/zerg09', 'The Invasion of Aiur'],
    ['zerg/zerg10', 'Full Circle'],
  ] },
  { id: 'protoss', race: 'p', name: 'The Fall', missions: [
    ['protoss/protoss01', 'First Strike'], ['protoss/protoss02', 'Into the Flames'], ['protoss/protoss03', 'Higher Ground'],
    ['protoss/protoss04', 'The Hunt for Tassadar'], ['protoss/protoss05', 'Choosing Sides'],
    ['protoss/protoss06', 'Into the Darkness'], ['protoss/protoss07', 'Homeland'],
    ['protoss/protoss08', 'The Trial of Tassadar'], ['protoss/protoss09', 'Shadow Hunters'],
    ['protoss/protoss10', 'Eye of the Storm'],
  ] },
  { id: 'expprotoss', race: 'p', name: 'The Stand', missions: [
    ['expprotoss/protoss01', 'Escape from Aiur'], ['expprotoss/protoss02', 'Dunes of Shakuras'],
    ['expprotoss/protoss03', "Legacy of the Xel'Naga"], ['expprotoss/protoss04', 'The Quest for Uraj'],
    ['expprotoss/protoss05', 'The Battle of Braxis'], ['expprotoss/protoss06', 'Return to Char'],
    ['expprotoss/protoss07', 'The Insurgent'], ['expprotoss/protoss08', 'Countdown'],
  ] },
  { id: 'expterran', race: 't', name: 'The Iron Fist', missions: [
    ['expterran/terran01', 'First Strike'], ['expterran/terran02', 'The Dylarian Shipyards'],
    ['expterran/terran03', 'Ruins of Tarsonis'], ['expterran/terran04', 'Assault on Korhal'],
    ['expterran/terran05a', "Emperor's Fall: Ground Zero"], ['expterran/terran05b', "Emperor's Fall: Birds of War"],
    ['expterran/terran06', "Emperor's Flight"], ['expterran/terran07', "Patriot's Blood"],
    ['expterran/terran08', 'To Chain the Beast'],
  ] },
  { id: 'expzerg', race: 'z', name: 'Queen of Blades', missions: [
    ['expzerg/zerg01', 'Vile Disruption'], ['expzerg/zerg02', 'Reign of Fire'],
    ['expzerg/zerg03', 'The Kel-Morian Combine'], ['expzerg/zerg04a', 'The Liberation of Korhal'],
    ['expzerg/zerg05', 'True Colors'], ['expzerg/zerg06', 'Fury of the Swarm'],
    ['expzerg/zerg07', 'Drawing of the Web'], ['expzerg/zerg08', 'To Slay the Beast'],
    ['expzerg/zerg09', 'The Reckoning'], ['expzerg/bonus', 'Dark Origin'], ['expzerg/zerg10', 'Omega'],
  ] },
]

// Missions that aren't simply opened by the one before them. One of the missions named opens it.
const OPENED_BY = {
  // The tutorial can be skipped.
  'terran/terran01': [],
  // One mission in two versions, of which one has to be won.
  'expterran/terran05b': ['expterran/terran04'],
  'expterran/terran06': ['expterran/terran05a', 'expterran/terran05b'],
  // Dark Origin is an extra.
  'expzerg/zerg10': ['expzerg/zerg09'],
}

/** The missions that can be played: the first of each campaign, and then the next with each win. */
export function openMissions(won) {
  return CAMPAIGNS.flatMap(({ missions }) => missions.map(([id]) => id).filter((id, i, all) => {
    const by = OPENED_BY[id] ?? all.slice(Math.max(i - 1, 0), i)
    return won.includes(id) || !by.length || by.some(x => won.includes(x))
  }))
}

function sections(map) {
  const all = {}
  for (let at = 0; at + 8 <= map.length;) {
    const length = map.readUInt32LE(at + 4)
    all[map.toString('latin1', at, at + 4)] = map.subarray(at + 8, at + 8 + length)
    at += 8 + length
  }
  return all
}

/** Who plays in a mission, as the map says: the player, computers, and units that wait for rescue. */
export function slotsOf(map, me) {
  const { 'OWNR': owners, 'SIDE': races, 'FORC': forces } = sections(map)
  const slots = []
  for (let i = 0; i < 8; i++) {
    const type = owners[i]
    if (![3, 5, 6, 7].includes(type)) continue
    slots.push({
      type: type === 6 ? 'human' : 'umsComputer',
      typeId: type,
      race: 'ztp'[races[i]] ?? 'r',
      playerId: i,
      teamId: (forces?.[i] ?? 0) + 1,
      ...(type === 6 ? { userId: me } : {}),
    })
  }
  return slots.sort((a, b) => a.teamId - b.teamId || a.playerId - b.playerId)
}

const fileOf = (folder, mission) => path.join(folder, `${mission.replace('/', '-')}.scx`)

/** How many missions the game has written to `from` so far. */
export const countRead = from => {
  try {
    return fs.readdirSync(path.join(from, 'campaign'))
      .reduce((n, x) => n + fs.readdirSync(path.join(from, 'campaign', x)).length, 0)
  } catch {
    return 0
  }
}

/** Makes maps of what the game wrote to `from`, and returns how many. */
export async function packMissions(from, folder, progress = () => {}) {
  fs.mkdirSync(folder, { recursive: true })
  let count = 0
  for (const [mission] of CAMPAIGNS.flatMap(x => x.missions)) {
    const at = path.join(from, 'campaign', ...mission.split('/'))
    if (!fs.existsSync(path.join(at, 'scenario.chk'))) continue
    const map = fs.readFileSync(path.join(at, 'scenario.chk'))
    const files = [['staredit\\scenario.chk', map]]
    for (const line of fs.readFileSync(path.join(at, 'sounds.txt'), 'utf8').split('\n').filter(Boolean)) {
      const [i, name] = line.split('\t')
      files.push([name, fs.readFileSync(path.join(at, `${i}.sound`))])
    }
    fs.writeFileSync(fileOf(folder, mission) + '.part', writeMpq(files))
    fs.renameSync(fileOf(folder, mission) + '.part', fileOf(folder, mission))
    fs.writeFileSync(fileOf(folder, mission) + '.json', JSON.stringify({ slots: slotsOf(map, 1) }))
    progress(++count)
    // The menu answers its window in between.
    await new Promise(resolve => setImmediate(resolve))
  }
  return count
}

export const missionFile = fileOf
export const isReady = folder =>
  CAMPAIGNS.every(x => x.missions.every(([mission]) => fs.existsSync(fileOf(folder, mission) + '.json')))
