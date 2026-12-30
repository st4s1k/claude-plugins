// The week's usage line: pure, no $. Claude usage only, from $.session.usage() / session.measure.
// Format: "week 91 % · 9 % left for 1d 6h". The calendar is the share of the 7 days already passed,
// counted back from the window's reset time; the colour says how far the week's use is ahead of or
// behind it, in whole points.
const WEEK_MS = 7 * 24 * 3600 * 1000

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
// week "week 91 %" (dim grey); pace "9 % left for 1d 6h" (no reset time: "9 % left") with calm pace colour against
// the calendar (on pace, and no reset time, stay the plain dim grey, so null). Soft hex values, not theme keys: a dim
// theme key draws the same grey as the rest, and the bright keys are too loud for the footer.
export const BEHIND = '#7fa386'   // muted green
export const SLIGHTLY_AHEAD = '#b5a46b'   // muted yellow, 1 to 5 points ahead
export const WELL_AHEAD = '#b87474'   // muted red, more than 5
export type Usage = { model?: string; week: string; pace: string; color: string | null }
export type ModelCap = { name: string; percent: number }

// The time to the reset: "1d 6h" from a day up, "6h 20m" under a day, "20m" under an hour; rounded down, never below 0
export function timeLeft(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60000)
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), min = minutes % 60
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${min}m`
  return `${min}m`
}

// Optional `modelCap` is a model-scoped weekly share in % (null: none); "<model> N %" goes before the week
export function usageLine(limits: readonly Limit[], nowMs: number, modelCap: ModelCap | null = null): Usage | null {
  const seven = limits.find((l) => l.kind === 'seven_day')
  if (!seven) return null
  const model = modelCap ? { model: `${modelCap.name.toLowerCase()} ${Math.round(modelCap.percent)} %` } : {}
  const week = `week ${Math.round(seven.percentUsed)} %`
  const left = `${Math.max(0, Math.round(100 - seven.percentUsed))} % left`
  const resets = seven.resetsAt ? Date.parse(seven.resetsAt) : NaN
  if (Number.isNaN(resets)) return { ...model, week, pace: left, color: null }
  const pace = `${left} for ${timeLeft(resets - nowMs)}`
  const calendar = Math.min(100, Math.max(0, (1 - (resets - nowMs) / WEEK_MS) * 100))
  const gap = Math.round(seven.percentUsed - calendar)
  if (gap < 0) return { ...model, week, pace, color: BEHIND }
  if (gap === 0) return { ...model, week, pace, color: null }
  return { ...model, week, pace, color: gap > 5 ? WELL_AHEAD : SLIGHTLY_AHEAD }
}

// The seven-day figure sessions share through one file (~/.claude/usage-line/latest.json): other sessions spend the week
// too, so an idle chat's own figure goes stale. `at` is the clock (ms) when the figure was read.
// Optional OAuth poll metadata (`pollTry`, `pollHold`) rate-limits background refreshes across all open sessions, and
// (`model`, `modelName`, `modelAt`) stores an optional model-scoped cap when CLAUDE_USAGE_MODEL is set.
export type Shared = {
  percentUsed: number
  resetsAt?: string
  at: number
  model?: number
  modelName?: string
  modelAt?: number
  pollTry?: number
  pollHold?: number
}

export const POLL_SLOT_MS = 5 * 60 * 1000        // at most one OAuth poll in 5 minutes, across all sessions
export const MODEL_STALE_MS = 30 * 60 * 1000     // an older model-scoped figure is no longer shown

// The OAuth usage answer ("<body>\n<http code>") as its limits list; null for a bad code, bad JSON or no list
function answerLimits(out: string): Record<string, any>[] | null {
  const cut = out.lastIndexOf('\n')
  if (cut < 0 || out.slice(cut + 1).trim().split(/\s+/)[0] !== '200') return null
  let v: unknown
  try { v = JSON.parse(out.slice(0, cut)) } catch { return null }
  const limits = (v as { limits?: unknown } | null)?.limits
  return Array.isArray(limits) ? limits.filter((l) => typeof l === 'object' && l !== null) : null
}
const pct = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

// A model-scoped limit from the OAuth answer, matched by scope.model.display_name (case-insensitive), never by position.
export function parseModel(out: string, modelName: string | null): number | null {
  const target = modelName?.trim().toLowerCase()
  if (!target) return null
  const l = answerLimits(out)?.find((x) => typeof x.scope?.model?.display_name === 'string' && x.scope.model.display_name.toLowerCase() === target)
  return l ? pct(l.percent) : null
}

// The week's figure from the OAuth response (refreshed on a timer, not only after a reply): the limit of kind
// "weekly_all". Its reset time is cut to the second so it matches the engine's ".000Z" format.
export function parseWeek(out: string, nowMs: number): Shared | null {
  const l = answerLimits(out)?.find((x) => x.kind === 'weekly_all')
  const p = l ? pct(l.percent) : null
  if (!l || p === null) return null
  const t = typeof l.resets_at === 'string' ? Date.parse(l.resets_at) : NaN
  return { percentUsed: p, ...(Number.isNaN(t) ? {} : { resetsAt: new Date(Math.floor(t / 1000) * 1000).toISOString() }), at: nowMs }
}

// Is the poll slot free? Not before a hold (the server's retry-after); no earlier try, or the last one is a whole slot back
export const slotFree = (s: Shared | null, nowMs: number): boolean =>
  (s?.pollHold === undefined || nowMs >= s.pollHold) &&
  (s?.pollTry === undefined || nowMs - s.pollTry >= POLL_SLOT_MS || nowMs < s.pollTry)

export const MAX_HOLD_MS = 60 * 60 * 1000   // a retry-after is believed up to an hour

// The wait a 429 asks for, in ms ("<body>\n429 300": the code, then the retry-after header in seconds)
export function retryAfter(out: string): number | null {
  const [code, wait] = out.slice(out.lastIndexOf('\n') + 1).trim().split(/\s+/)
  const n = Number(wait)
  return code === '429' && wait !== undefined && Number.isFinite(n) && n > 0 ? Math.min(n * 1000, MAX_HOLD_MS) : null
}

// The model cap to show: only when requested by modelName, matches the stored name, and is fresher than MODEL_STALE_MS
export const modelOf = (s: Shared | null, nowMs: number, modelName: string | null): ModelCap | null => {
  const want = modelName?.trim()
  if (!want || s?.model === undefined || s.modelAt === undefined || !s.modelName) return null
  if (s.modelName.toLowerCase() !== want.toLowerCase()) return null
  return nowMs - s.modelAt < MODEL_STALE_MS ? { name: want, percent: s.model } : null
}

// The winner's week with the freshest poll/model metadata from either side
export function withPoll(winner: Shared | null, a: Shared | null, b: Shared | null): Shared | null {
  if (!winner) return null
  const read = [a, b]
    .filter((x): x is Shared => !!x && x.model !== undefined && x.modelAt !== undefined && typeof x.modelName === 'string')
    .sort((x, y) => y.modelAt! - x.modelAt!)[0]
  const tries = [a?.pollTry, b?.pollTry].filter((t): t is number => t !== undefined)
  const holds = [a?.pollHold, b?.pollHold].filter((t): t is number => t !== undefined)
  const { model: _m, modelName: _mn, modelAt: _ma, pollTry: _pt, pollHold: _ph, ...week } = winner
  return {
    ...week,
    ...(read ? { model: read.model!, modelName: read.modelName!, modelAt: read.modelAt! } : {}),
    ...(tries.length ? { pollTry: Math.max(...tries) } : {}),
    ...(holds.length ? { pollHold: Math.max(...holds) } : {}),
  }
}

// The file's text as a figure; null for anything missing or bad
export function parseShared(text: string): Shared | null {
  let v: unknown
  try { v = JSON.parse(text) } catch { return null }
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  if (typeof o.percentUsed !== 'number' || !Number.isFinite(o.percentUsed)) return null
  if (typeof o.at !== 'number' || !Number.isFinite(o.at)) return null
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
  const model = num(o.model) !== undefined && num(o.modelAt) !== undefined && typeof o.modelName === 'string' && o.modelName
    ? { model: o.model as number, modelName: o.modelName, modelAt: o.modelAt as number }
    : {}
  const tried = num(o.pollTry) !== undefined ? { pollTry: o.pollTry as number } : {}
  const hold = num(o.pollHold) !== undefined ? { pollHold: o.pollHold as number } : {}
  return { percentUsed: o.percentUsed, ...(typeof o.resetsAt === 'string' ? { resetsAt: o.resetsAt } : {}), at: o.at, ...model, ...tried, ...hold }
}

export const SAME_WEEK_MS = 60 * 60 * 1000     // two reset times less than an hour apart are one week
export const WEEK_STALE_MS = 30 * 60 * 1000    // an older week figure is no longer shown

// The newer of the session's own figure and the file's. Reset times an hour or more apart mean different weeks: the later reset
// wins; otherwise the later `at`, the own figure when equal. One missing: the other.
export function newest(own: Shared | null, file: Shared | null): Shared | null {
  if (!own || !file) return own ?? file
  const a = own.resetsAt ? Date.parse(own.resetsAt) : NaN, b = file.resetsAt ? Date.parse(file.resetsAt) : NaN
  if (!Number.isNaN(a) && !Number.isNaN(b) && Math.abs(a - b) >= SAME_WEEK_MS) return a > b ? own : file
  return own.at >= file.at ? own : file
}

// Nothing for a week figure older than WEEK_STALE_MS: the line is then hidden
export const sharedLimits = (s: Shared | null, nowMs: number): Limit[] =>
  s && nowMs - s.at < WEEK_STALE_MS ? [{ kind: 'seven_day', percentUsed: s.percentUsed, ...(s.resetsAt ? { resetsAt: s.resetsAt } : {}) }] : []
