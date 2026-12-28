// Who won, out of what each player's game says. In a report `results` has one of these for every seat.
const DEFEAT = 2
const VICTORY = 3
const PLAYING = 0
/** How much earlier the other side has to have lost the connection to doubt a win. */
const EARLIER = 8000

/**
 * `teams`: the team of each seat, `reports`: `{ results, cut, at }` by seat, `final`: nothing more
 * will come. Gives nothing yet, or for each seat 'win', 'loss' or, where it doesn't count, undefined.
 */
export function verdict(teams, reports, final) {
  const seats = teams.map((_, i) => i)
  const said = seats.filter(x => reports[x])
  const outcome = winner => teams.map(x => (x === winner ? 'win' : 'loss'))
  const nothing = teams.map(() => undefined)
  if (!final && said.length < seats.length) return undefined
  if (!said.length) return nothing

  // How many say that a team has won.
  const claims = [0, 0]
  for (const x of said) {
    const winners = new Set(seats.filter(y => reports[x].results[y] === VICTORY).map(y => teams[y]))
    if (winners.size === 1) claims[[...winners][0]]++
  }
  if (claims[0] !== claims[1]) {
    const winner = claims[0] > claims[1] ? 0 : 1
    // Someone who was cut off the internet wins at home, against those who say so much earlier.
    const first = Math.min(...said.filter(x => reports[x].results[x] === VICTORY).map(x => reports[x].at))
    const doubted = said.some(x => teams[x] !== winner && reports[x].cut && first - reports[x].at > EARLIER)
    return doubted ? nothing : outcome(winner)
  }
  if (claims[0]) return nothing

  // Nobody has won: a whole team that gave up has lost.
  const gaveUp = [0, 1].filter(team => seats.every(x => teams[x] !== team
    || (reports[x] && !reports[x].cut && reports[x].results[x] !== PLAYING && reports[x].results[x] <= DEFEAT)))
  if (gaveUp.length === 1) return outcome(1 - gaveUp[0])
  // One player's PC is gone without a word, and the match with it for everyone else.
  const silent = seats.filter(x => !reports[x])
  if (silent.length === 1 && said.every(x => reports[x].cut)) {
    if (seats.length === 2) return outcome(1 - teams[silent[0]])
    return seats.map(x => (x === silent[0] ? 'loss' : undefined))
  }
  return nothing
}
