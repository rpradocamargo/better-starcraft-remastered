// The ladder of one kind of match: how good each player is, and what came out of the matches.
import { DurableObject } from 'cloudflare:workers'
import { NEW_PLAYER, PLACEMENT, leagueOf, rated, rested, seasonOf, shown } from './rating.js'
import { verdict } from './verdict.js'

const HOUR = 3600_000
/** How long the others may take to report once someone has won. */
const GRACE = 120_000
/** A match nobody reports is given up on after this long. */
const LONGEST = 8 * HOUR
/** What came of a match is kept this long, in case a report comes twice. */
const KEPT = 48 * HOUR
/** Players are forgotten this long after their last match. */
const REMEMBERED = 365 * 24 * HOUR
const SHOWN = 100

const seasonKey = time => {
  const { year, number } = seasonOf(time)
  return `${year}-${number}`
}

export class Ladder extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS players (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, rating REAL NOT NULL, deviation REAL NOT NULL, volatility REAL NOT NULL,
          games INTEGER NOT NULL, season TEXT NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL,
          placement INTEGER NOT NULL, points INTEGER NOT NULL, played INTEGER NOT NULL, latest TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ladder ON players (season, points DESC);
        CREATE TABLE IF NOT EXISTS matches (
          id TEXT PRIMARY KEY, until INTEGER NOT NULL, open INTEGER NOT NULL, seats TEXT NOT NULL, reports TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS due ON matches (until);
      `)
    })
  }

  find(id) {
    return this.sql.exec('SELECT * FROM players WHERE id = ?', id).toArray()[0]
  }
  /** What to find opponents by. */
  rating(id) {
    return this.find(id)?.rating ?? NEW_PLAYER.rating
  }

  /** A match is about to start. `seats`: who sits where, `{ player, name, team }`. */
  async open(id, seats) {
    this.sql.exec('INSERT OR IGNORE INTO matches VALUES (?, ?, 1, ?, ?)', id, Date.now() + LONGEST, JSON.stringify(seats), '{}')
    await this.wake()
  }

  /** What a player's game says about the match. Returns whether it is known here. */
  async report(player, id, { results, cut }) {
    const match = this.sql.exec('SELECT * FROM matches WHERE id = ?', id).toArray()[0]
    const seats = match && JSON.parse(match.seats)
    const seat = seats?.findIndex(x => x.player === player) ?? -1
    if (seat < 0 || results.length !== seats.length) return false
    const reports = JSON.parse(match.reports)
    if (!match.open || reports[seat]) return true
    const now = Date.now()
    reports[seat] = { results, cut, at: now }
    const over = results.includes(3) || (cut && seats.length - Object.keys(reports).length <= 1)
    const until = over ? Math.min(match.until, now + GRACE) : match.until
    this.sql.exec('UPDATE matches SET reports = ?, until = ? WHERE id = ?', JSON.stringify(reports), until, id)
    this.settle({ id, seats, reports }, false)
    await this.wake()
    return true
  }

  settle({ id, seats, reports }, final) {
    const outcome = verdict(seats.map(x => x.team), reports, final)
    if (!outcome) return
    const now = Date.now()
    const season = seasonKey(now)
    const before = seats.map(({ player }) => {
      const x = this.find(player)
      return x ? { ...x, ...rested(x, now - x.played) } : { ...NEW_PLAYER, games: 0 }
    })
    this.ctx.storage.transactionSync(() => {
      seats.forEach(({ player, name, team }, i) => {
        const was = before[i]
        const latest = { match: id, outcome: outcome[i] }
        if (!outcome[i]) {
          // It doesn't count, but the player is told.
          this.sql.exec('UPDATE players SET latest = ? WHERE id = ?', JSON.stringify(latest), player)
          return
        }
        const side = wanted => before.filter((_, j) => (seats[j].team === team) === wanted)
        const won = outcome[i] === 'win'
        const now_ = rated(was, side(true), side(false), won)
        const same = was.season === season
        const x = {
          games: was.games + 1,
          wins: (same ? was.wins : 0) + won,
          losses: (same ? was.losses : 0) + !won,
          placement: same ? was.placement : was.games >= PLACEMENT.first ? PLACEMENT.later : PLACEMENT.first - was.games,
        }
        const points = shown({ ...now_, games: x.games })
        if (same && was.points >= 0) latest.change = points - was.points
        // The ladder has only those with a league.
        const placed = x.wins + x.losses >= x.placement
        this.sql.exec('INSERT OR REPLACE INTO players VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          player, name, now_.rating, now_.deviation, now_.volatility, x.games, season, x.wins, x.losses, x.placement,
          placed ? points : -1, now, JSON.stringify(latest))
      })
      this.sql.exec('UPDATE matches SET open = 0, until = ? WHERE id = ?', now + KEPT, id)
    })
    console.log(JSON.stringify({ event: 'settled', players: seats.length, counted: outcome.some(Boolean) }))
  }

  async wake() {
    // Once a week in any case, for players to forget.
    const now = Date.now()
    const next = this.sql.exec('SELECT MIN(until) AS at FROM matches').one().at ?? now + 7 * 24 * HOUR
    await this.ctx.storage.setAlarm(Math.min(Math.max(next, now + 1000), now + 7 * 24 * HOUR))
  }
  async alarm() {
    const due = this.sql.exec('SELECT * FROM matches WHERE until <= ? ORDER BY until LIMIT 200', Date.now()).toArray()
    for (const x of due) {
      if (x.open) this.settle({ id: x.id, seats: JSON.parse(x.seats), reports: JSON.parse(x.reports) }, true)
      else this.sql.exec('DELETE FROM matches WHERE id = ?', x.id)
    }
    this.sql.exec('DELETE FROM players WHERE played < ?', Date.now() - REMEMBERED)
    await this.wake()
  }

  /** The best players of this season, and how `id` stands. Nobody's own number leaves here. */
  show(id) {
    const now = Date.now()
    const season = seasonKey(now)
    const line = (x, place) => ({ place, name: x.name, wins: x.wins, losses: x.losses, rating: x.points, ...leagueOf(x.points, place), me: x.id === id || undefined })
    const top = this.sql.exec('SELECT * FROM players WHERE season = ? AND points >= 0 ORDER BY points DESC, played LIMIT ?', season, SHOWN).toArray()
      .map((x, i) => line(x, i + 1))
    const x = id && this.find(id)
    let me = { placement: PLACEMENT.first, wins: 0, losses: 0 }
    if (x) {
      const same = x.season === season
      const latest = JSON.parse(x.latest)
      if (same && x.points >= 0) {
        const place = 1 + this.sql.exec('SELECT COUNT(*) AS n FROM players WHERE season = ? AND (points > ? OR (points = ? AND played < ?))',
          season, x.points, x.points, x.played).one().n
        me = { ...line(x, place), latest }
      } else {
        const placement = same ? x.placement : x.games >= PLACEMENT.first ? PLACEMENT.later : PLACEMENT.first - x.games
        me = { placement, wins: same ? x.wins : 0, losses: same ? x.losses : 0, latest }
      }
    }
    return { season: seasonOf(now), top, me }
  }
}
