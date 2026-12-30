import { ROLES, type Role } from './types'

/** Best one-to-one assignment of up to 5 entries to the 5 roles, given a fit score for each pair. */
export function assignRoles<T>(entries: T[], fit: (entry: T, role: Role) => number): Role[] {
  let best = -Infinity
  let result: Role[] = []
  const current: Role[] = []
  const walk = (i: number, sum: number) => {
    if (i === entries.length) {
      if (sum > best) { best = sum; result = [...current] }
      return
    }
    for (const role of ROLES) {
      if (current.includes(role)) continue
      current.push(role)
      walk(i + 1, sum + fit(entries[i], role))
      current.pop()
    }
  }
  if (entries.length <= ROLES.length) walk(0, 0)
  return result
}
