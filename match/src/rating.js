// How good a player is, by Glicko-2 (http://www.glicko.net/glicko/glicko2.pdf), counted anew after
// every match: a rating, how sure it is, and how steady the player's results are.
const SCALE = 173.7178
const TAU = 0.5
export const NEW_PLAYER = { rating: 1500, deviation: 350, volatility: 0.06 }
/** A match of teams says less about each player, so their ratings never get as sure. */
const SUREST = { 1: 45, 2: 75, 3: 90 }
const WEEK = 7 * 24 * 3600_000

/** What is known gets less sure while someone doesn't play, up to a point. */
export function rested(player, idle) {
  const weeks = Math.floor(idle / WEEK)
  if (weeks < 1) return player
  const deviation = Math.sqrt(player.deviation ** 2 + weeks * (player.volatility * SCALE * 3) ** 2)
  return { ...player, deviation: Math.max(player.deviation, Math.min(200, deviation)) }
}

const mean = list => list.reduce((sum, x) => sum + x, 0) / list.length

/** A player of `team` after a match against `others`: each of them is `{ rating, deviation, volatility }`. */
export function rated(player, team, others, won) {
  const size = team.length
  const g = x => 1 / Math.sqrt(1 + (3 * x * x) / Math.PI ** 2)
  const [phi, sigma] = [player.deviation / SCALE, player.volatility]
  const weight = g(mean(others.map(x => x.deviation)) / SCALE)
  const ahead = (mean(team.map(x => x.rating)) - mean(others.map(x => x.rating))) / SCALE
  const expected = 1 / (1 + Math.exp(-weight * ahead))
  const v = 1 / (weight * weight * expected * (1 - expected))
  const off = weight * ((won ? 1 : 0) - expected)
  const delta = v * off
  // The new volatility, by the search the paper has.
  const a = Math.log(sigma * sigma)
  const f = x => {
    const e = Math.exp(x)
    return (e * (delta ** 2 - phi ** 2 - v - e)) / (2 * (phi ** 2 + v + e) ** 2) - (x - a) / TAU ** 2
  }
  let [low, high] = [a, delta ** 2 > phi ** 2 + v ? Math.log(delta ** 2 - phi ** 2 - v) : a - TAU]
  if (delta ** 2 <= phi ** 2 + v) while (f(high) < 0) high -= TAU
  let [fLow, fHigh] = [f(low), f(high)]
  for (let i = 0; i < 100 && Math.abs(high - low) > 1e-6; i++) {
    const c = low + ((low - high) * fLow) / (fHigh - fLow)
    const fc = f(c)
    if (fc * fHigh <= 0) [low, fLow] = [high, fHigh]
    else fLow /= 2
    ;[high, fHigh] = [c, fc]
  }
  const volatility = Math.exp(low / 2)
  const after = 1 / Math.sqrt(1 / (phi ** 2 + volatility ** 2) + 1 / v)
  return {
    // Only a part of what the team did is the player's own.
    rating: player.rating + (SCALE * after ** 2 * off) / size,
    deviation: Math.min(350, Math.max(SUREST[size] ?? 90, after * SCALE)),
    volatility,
  }
}

/** The leagues, from the rating they start at. Those up to Diamond have three tiers, 1 being the best. */
const LEAGUES = [['bronze', 1000], ['silver', 1200], ['gold', 1400], ['platinum', 1600], ['diamond', 1800], ['master', 2000]]
const WIDTH = 200
const TIERS = 3
const MASTER = 2000
export const GRANDMASTER = { rating: 2200, places: 50 }
/** Matches before the first league, and before one in a later season. */
export const PLACEMENT = { first: 5, later: 1 }
/** Nobody gets above Diamond on a few lucky matches. */
const MASTER_MATCHES = 20

/** The rating that is shown and that the ladder goes by. */
export const shown = ({ rating, games }) => Math.round(Math.max(0, games < MASTER_MATCHES ? Math.min(rating, MASTER - 1) : rating))

/** `{ league, tier, next }` for a shown rating and a place on the ladder. `next`: the rating of the next step up. */
export function leagueOf(rating, place = Infinity) {
  if (rating >= GRANDMASTER.rating && place <= GRANDMASTER.places) return { league: 'grandmaster' }
  if (rating >= MASTER) return { league: 'master', next: rating < GRANDMASTER.rating ? GRANDMASTER.rating : undefined }
  const [league, from] = LEAGUES.findLast(([, x]) => rating >= x) ?? LEAGUES[0]
  const step = Math.min(TIERS - 1, Math.max(0, Math.floor(((rating - from) * TIERS) / WIDTH)))
  return { league, tier: TIERS - step, next: Math.ceil(from + ((step + 1) * WIDTH) / TIERS) }
}

/** A season is a quarter of a year. */
export function seasonOf(time) {
  const date = new Date(time)
  return { year: date.getUTCFullYear(), number: Math.floor(date.getUTCMonth() / 3) + 1 }
}
