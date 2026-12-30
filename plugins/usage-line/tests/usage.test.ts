// usage.ts is pure: no stubs.
import { expect, test } from 'claude-code/testing'
import { modelOf, newest, parseModel, parseShared, parseWeek, retryAfter, sharedLimits, slotFree, usageLine, withPoll, type Limit, type Shared } from '../hooks/usage.ts'

// The whole line as one string, for the wording tests
const text = (limits: readonly Limit[], now: number) => {
  const u = usageLine(limits, now)
  return u && (u.pace ? `${u.week} · ${u.pace}` : u.week)
}

// The seven-day window as $.session.usage() has it: percentUsed and the ISO time it resets. Mon 2026-11-09 07:00 UTC resets;
// the week began Mon 2026-11-02 07:00 UTC, so 3.5 days in (Thu 19:00 UTC) the calendar is 50 %.
const RESET = '2026-11-09T07:00:00.000Z'
const HALF = Date.parse('2026-11-05T19:00:00.000Z')
const H = 3600 * 1000
const MIN = 60 * 1000
const at = (reset: string, msLeft: number) => Date.parse(reset) - msLeft
const week = (percentUsed: number, resetsAt?: string) => [{ kind: 'five_hour', percentUsed: 3 }, { kind: 'seven_day', percentUsed, ...(resetsAt ? { resetsAt } : {}) }]

test('a week with its reset time says whole % used, % left and the time to the reset', () => {
  expect(text(week(60.4, RESET), HALF)).toBe('week 60 % · 40 % left for 3d 12h')
  expect(text(week(46.6, RESET), HALF)).toBe('week 47 % · 53 % left for 3d 12h')
  expect(text(week(91, RESET), at(RESET, 30 * H))).toBe('week 91 % · 9 % left for 1d 6h')
  expect(text(week(100.4, RESET), HALF)).toBe('week 100 % · 0 % left for 3d 12h')
  expect(text(week(120, RESET), HALF)).toBe('week 120 % · 0 % left for 3d 12h')
})

test('the time left: days and hours from a day up, hours and minutes under a day, minutes under an hour', () => {
  const left = (ms: number) => text(week(91, RESET), at(RESET, ms))?.split(' for ')[1]
  expect(left(30 * H)).toBe('1d 6h')
  expect(left(24 * H)).toBe('1d 0h')
  expect(left(30 * H + 59 * MIN)).toBe('1d 6h')
  expect(left(6 * H + 20 * MIN)).toBe('6h 20m')
  expect(left(23 * H + 59 * MIN)).toBe('23h 59m')
  expect(left(H)).toBe('1h 0m')
  expect(left(59 * MIN)).toBe('59m')
  expect(left(MIN)).toBe('1m')
  expect(left(20 * 1000)).toBe('0m')
  expect(left(0)).toBe('0m')
  expect(left(-5 * H)).toBe('0m')
})

test('a week with no reset time, or one that cannot be read, says the % left and no time', () => {
  expect(text(week(87.4), HALF)).toBe('week 87 % · 13 % left')
  expect(text(week(87.4, 'soon'), HALF)).toBe('week 87 % · 13 % left')
  expect(usageLine(week(87.4), HALF)).toEqual({ week: 'week 87 %', pace: '13 % left', color: null })
})

test('with no seven-day figure there is nothing to show', () => {
  expect(usageLine([], HALF)).toBeNull()
  expect(usageLine([{ kind: 'five_hour', percentUsed: 5 }], HALF)).toBeNull()
})

test('the pace colour: behind muted green, on pace none, 1 to 5 ahead muted yellow, more than 5 ahead muted red', () => {
  const colour = (used: number) => usageLine(week(used, RESET), HALF)?.color
  expect(colour(46.6)).toBe('#7fa386')
  expect(colour(0)).toBe('#7fa386')
  expect(colour(50.2)).toBeNull()
  expect(colour(49.6)).toBeNull()
  expect(colour(51)).toBe('#b5a46b')
  expect(colour(55.4)).toBe('#b5a46b')
  expect(colour(55.6)).toBe('#b87474')
  expect(colour(60.4)).toBe('#b87474')
})

test('only the left part has a colour: the week part is plain', () => {
  const u = usageLine(week(60.4, RESET), HALF)
  expect(u?.week).toBe('week 60 %')
  expect(u?.pace).toBe('40 % left for 3d 12h')
})

const fig = (percentUsed: number, at: number, resetsAt: string | undefined = RESET): Shared => ({ percentUsed, resetsAt, at })

test('the file\'s figure wins when it is newer than the session\'s own', () => {
  const file = fig(70, 2000), own = fig(60, 1000)
  expect(newest(own, file)).toBe(file)
})

test('the session\'s own figure wins when it is newer, or as new', () => {
  const file = fig(60, 1000), own = fig(70, 2000)
  expect(newest(own, file)).toBe(own)
  const same = fig(65, 1000)
  expect(newest(same, file)).toBe(same)
})

test('a missing or bad file falls back to the own figure; no own figure falls back to the file; none gives none', () => {
  const own = fig(60, 1000), file = fig(70, 2000)
  expect(newest(own, null)).toBe(own)
  expect(newest(null, file)).toBe(file)
  expect(newest(null, null)).toBeNull()
  expect(parseShared('')).toBeNull()
  expect(parseShared('not json')).toBeNull()
  expect(parseShared('{"percentUsed":"x","at":1}')).toBeNull()
  expect(parseShared('{"percentUsed":5}')).toBeNull()
  expect(parseShared('[1]')).toBeNull()
})

test('a different reset time: the later reset (the newer week) wins, whatever the times', () => {
  const NEXT = '2026-11-16T07:00:00.000Z'
  const oldWeekNewer = fig(95, 5000, RESET), newWeekOlder = fig(2, 1000, NEXT)
  expect(newest(oldWeekNewer, newWeekOlder)).toBe(newWeekOlder)
  expect(newest(newWeekOlder, oldWeekNewer)).toBe(newWeekOlder)
})

test('a figure with no reset time against one with: the times decide', () => {
  const noReset = fig(60, 1000, undefined), withReset = fig(70, 2000)
  expect(newest(noReset, withReset)).toBe(withReset)
  expect(newest(withReset, noReset)).toBe(withReset)
})

test('a shared figure parses from the file\'s text and gives the seven-day limit', () => {
  const s = parseShared(JSON.stringify(fig(60.4, 1000)))
  expect(s).toEqual(fig(60.4, 1000))
  expect(usageLine([{ kind: 'seven_day', percentUsed: s!.percentUsed, resetsAt: s!.resetsAt }], HALF)?.week).toBe('week 60 %')
})

const answer = (limits: unknown[], code = '200') => `${JSON.stringify({ limits })}\n${code}`
const opusLimit = { kind: 'weekly_scoped', group: 'weekly', percent: 7, scope: { model: { display_name: 'Opus' } } }
const sonnetLimit = { kind: 'weekly_scoped', group: 'weekly', percent: 40, scope: { model: { display_name: 'Sonnet' } } }

test('a model-scoped percent matches scope.model.display_name case-insensitively, wherever it stands', () => {
  expect(parseModel(answer([opusLimit]), 'Opus')).toBe(7)
  expect(parseModel(answer([sonnetLimit, opusLimit]), 'opus')).toBe(7)
  expect(parseModel(answer([opusLimit, sonnetLimit]), 'Sonnet')).toBe(40)
  expect(parseModel(answer([opusLimit]), null)).toBeNull()
})

test('no matching model limit, bad code, bad JSON or bad percent gives nothing', () => {
  expect(parseModel(answer([sonnetLimit]), 'Opus')).toBeNull()
  expect(parseModel(answer([{ kind: 'weekly', percent: 9 }]), 'Opus')).toBeNull()
  expect(parseModel(answer([opusLimit], '429'), 'Opus')).toBeNull()
  expect(parseModel(answer([opusLimit], '401'), 'Opus')).toBeNull()
  expect(parseModel('not json\n200', 'Opus')).toBeNull()
  expect(parseModel('', 'Opus')).toBeNull()
  expect(parseModel(answer([{ ...opusLimit, percent: 'x' }]), 'Opus')).toBeNull()
  expect(parseModel('{"limits":{}}\n200', 'Opus')).toBeNull()
})

test('"<model> N %" goes before the week; with no model cap the line is weekly only', () => {
  expect(usageLine(week(60.4, RESET), HALF, { name: 'Opus', percent: 7.4 })).toEqual({
    model: 'opus 7 %',
    week: 'week 60 %',
    pace: '40 % left for 3d 12h',
    color: usageLine(week(60.4, RESET), HALF)!.color,
  })
  expect(usageLine(week(87.4), HALF, { name: 'Sonnet', percent: 0 })?.model).toBe('sonnet 0 %')
  expect(usageLine(week(87.4), HALF, null)).toEqual({ week: 'week 87 %', pace: '13 % left', color: null })
  expect(usageLine([], HALF, { name: 'Opus', percent: 7 })).toBeNull()
})

test('the slot: one read in 5 minutes across sessions', () => {
  expect(slotFree(null, 1000)).toBe(true)
  expect(slotFree(fig(1, 1), 1000)).toBe(true)
  expect(slotFree({ ...fig(1, 1), pollTry: 1000 }, 1000 + 299_999)).toBe(false)
  expect(slotFree({ ...fig(1, 1), pollTry: 1000 }, 1000 + 300_000)).toBe(true)
  expect(slotFree({ ...fig(1, 1), pollTry: 5000 }, 1000)).toBe(true)
})

test('model cap shows only while fresh (30 minutes) and matching the requested model, and survives a newer week figure', () => {
  const s = { ...fig(60, 1000), model: 7, modelName: 'Opus', modelAt: 1000 }
  expect(modelOf(s, 1000 + 29 * 60_000, 'Opus')).toEqual({ name: 'Opus', percent: 7 })
  expect(modelOf(s, 1000 + 29 * 60_000, 'Sonnet')).toBeNull()
  expect(modelOf(s, 1000 + 29 * 60_000, null)).toBeNull()
  expect(modelOf(s, 1000 + 30 * 60_000, 'Opus')).toBeNull()
  expect(modelOf(fig(60, 1000), 1000, 'Opus')).toBeNull()
  const own = fig(70, 3000), file = { ...fig(60, 1000), model: 7, modelName: 'Opus', modelAt: 2000, pollTry: 2500 }
  expect(withPoll(own, own, file)).toEqual({ ...own, model: 7, modelName: 'Opus', modelAt: 2000, pollTry: 2500 })
  expect(withPoll(file, own, file)).toEqual(file)
  expect(withPoll(null, own, file)).toBeNull()
})

test('the file keeps model cap and poll slot when parsed; incomplete model fields are dropped', () => {
  const s = { ...fig(60.4, 1000), model: 7, modelName: 'Opus', modelAt: 900, pollTry: 950 }
  expect(parseShared(JSON.stringify(s))).toEqual(s)
  expect(parseShared(JSON.stringify({ ...fig(60.4, 1000), model: 7 }))).toEqual(fig(60.4, 1000))
})

const weekLimit = { kind: 'weekly_all', group: 'weekly', percent: 18, resets_at: '2026-11-09T07:00:00.568205+00:00' }

test('the week from the answer: weekly_all, its reset time cut to the second so it matches the engine\'s', () => {
  expect(parseWeek(answer([opusLimit, weekLimit]), 5000)).toEqual({ percentUsed: 18, resetsAt: RESET, at: 5000 })
  expect(parseWeek(answer([{ ...weekLimit, resets_at: undefined }]), 5000)).toEqual({ percentUsed: 18, at: 5000 })
})

test('no weekly_all, a bad code or a bad percent gives no week', () => {
  expect(parseWeek(answer([opusLimit]), 1)).toBeNull()
  expect(parseWeek(answer([weekLimit], '429'), 1)).toBeNull()
  expect(parseWeek(answer([{ ...weekLimit, percent: null }]), 1)).toBeNull()
  expect(parseWeek('', 1)).toBeNull()
})

test('retry-after: the wait a 429 asks for, in ms; nothing for other codes or no usable value', () => {
  expect(retryAfter('{}\n429 300')).toBe(300_000)
  expect(retryAfter('{}\n429 99999')).toBe(60 * 60 * 1000)
  expect(retryAfter('{}\n429 ')).toBeNull()
  expect(retryAfter('{}\n429 soon')).toBeNull()
  expect(retryAfter('{}\n429 0')).toBeNull()
  expect(retryAfter('{}\n200 300')).toBeNull()
  expect(retryAfter('')).toBeNull()
})

test('a hold keeps the slot shut until its time, even when the slot itself is free', () => {
  const s = { ...fig(1, 1), pollTry: 1000, pollHold: 1000 + 300_000 }
  expect(slotFree(s, 1000 + 299_999)).toBe(false)
  expect(slotFree(s, 1000 + 300_000)).toBe(true)
  expect(parseModel(`${JSON.stringify({ limits: [opusLimit] })}\n200 `, 'Opus')).toBe(7)
  expect(parseShared(JSON.stringify(s))).toEqual(s)
  expect(withPoll(fig(1, 1), fig(1, 1), s)).toMatchObject({ pollHold: 1000 + 300_000 })
})

test('resets a second apart are one week: the fresher reading wins, either way round', () => {
  const stored = fig(24, 1000, '2026-11-09T07:00:01.000Z'), fresh = fig(48, 2000, '2026-11-09T07:00:00.000Z')
  expect(newest(stored, fresh)).toBe(fresh)
  expect(newest(fresh, stored)).toBe(fresh)
  expect(newest(fig(48, 2000, '2026-11-09T07:00:00.000Z'), fig(24, 1000, '2026-11-09T07:59:59.000Z'))?.percentUsed).toBe(48)
  expect(newest(fig(24, 2000, '2026-11-09T07:00:00.000Z'), fig(48, 1000, '2026-11-09T08:00:00.000Z'))?.percentUsed).toBe(48)
})

test('a week figure older than 30 minutes is not shown', () => {
  const s = fig(60, 1000)
  expect(sharedLimits(s, 1000 + 29 * 60_000)).toHaveLength(1)
  expect(sharedLimits(s, 1000 + 30 * 60_000)).toEqual([])
  expect(sharedLimits(null, 1000)).toEqual([])
})
