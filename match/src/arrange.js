// Who plays whom. Friends who gave the same team code stay together.
const FULL = 6
/** How far apart two ratings may be: more, the longer someone waits. After a minute, any. */
export const reach = waited => (waited > 60_000 ? Infinity : 200 + waited / 50)
/** How long two friends in a match of three against three wait for a third. */
const THIRD = 15_000

const mean = list => list.reduce((sum, x) => sum + x, 0) / list.length

/** Those who wait, as they go into a team: alone, or as friends. A friend who is alone still waits. */
export function groups(waiting, size, now) {
  const parties = Map.groupBy(waiting, x => (size > 1 && x.party) || x)
  const out = []
  for (const [party, all] of parties) {
    const members = all.slice(0, size)
    if (typeof party === 'string') {
      if (members.length < 2) continue
      if (members.length < size && now - Math.max(...members.map(x => x.since)) < THIRD) continue
    }
    out.push({ members, since: Math.min(...members.map(x => x.since)), rating: mean(members.map(x => x.rating)) })
  }
  return out.sort((a, b) => a.since - b.since)
}

/** Matches out of those who wait: pairs of teams with `size` players each, whoever waited longest first. */
export function arrange(waiting, size, now) {
  let left = groups(waiting, size, now)
  const matches = []
  for (const first of [...left]) {
    if (!left.includes(first)) continue
    const own = reach(now - first.since)
    const near = left
      .filter(x => x !== first && Math.abs(x.rating - first.rating) <= Math.max(own, reach(now - x.since)))
      .sort((a, b) => Math.abs(a.rating - first.rating) - Math.abs(b.rating - first.rating))
      .slice(0, FULL + 4)
    let best
    // Each of them on one side, on the other, or not in this match.
    const place = (i, a, b, far) => {
      const [m, n] = [a, b].map(team => team.reduce((sum, x) => sum + x.members.length, 0))
      if (m > size || n > size) return
      if (m === size && n === size) {
        const rating = team => mean(team.flatMap(x => x.members.map(y => y.rating)))
        // Even teams count first, then that all of them are about as good.
        const cost = Math.abs(rating(a) - rating(b)) + far / 4
        if (!best || cost < best.cost) best = { a, b, cost }
        return
      }
      if (i === near.length) return
      const more = far + Math.abs(near[i].rating - first.rating)
      place(i + 1, a, [...b, near[i]], more)
      place(i + 1, [...a, near[i]], b, more)
      place(i + 1, a, b, far)
    }
    place(0, [first], [], 0)
    if (!best) continue
    left = left.filter(x => !best.a.includes(x) && !best.b.includes(x))
    matches.push([best.a, best.b].map(team => team.flatMap(x => x.members)))
  }
  return matches
}
