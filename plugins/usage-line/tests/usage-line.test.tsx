// The footer label and the two hooks that feed it, through the engine: stubs stand for it (registered before the first $ call).
import { expect, mock, test, type TestBody } from 'claude-code/testing'

const RESET = '2026-11-09T07:00:00.000Z'   // the calendar is 50 % at the mock clock's start

const footer = (modes: string[]) =>
  ({ plugin: 'usage-line', component: 'SessionMode', requestId: 'usage-line', surface: 'terminal', viewport: { columns: 100, rows: 30 }, props: { modes } }) as never

type Limits = { kind: string; percentUsed: number; resetsAt?: string }[]

const FILE = '/home/x/.claude/usage-line/latest.json'
const TMP = `${FILE}.tmp`

function stub(
  on: Parameters<TestBody>[1],
  w: { limits: Limits; disk?: Record<string, string>; mvFails?: boolean; model?: string; shell?: (argv: readonly string[]) => { out: string; exitCode?: number } },
  now = Date.parse('2026-11-05T19:00:00.000Z'),
) {
  const redraws = { count: 0 }
  const disk = (w.disk ??= {})
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/x' : e.name === 'CLAUDE_USAGE_MODEL' ? w.model : undefined }))
  on('fs.read', (_, e) => (disk[e.path] === undefined ? { deny: 'no such file' } : { value: disk[e.path]! }))
  on('fs.write', (_, e) => { disk[e.path] = e.text; return { value: undefined } })
  on('process.run', (_, e) => {
    const ok = { exitCode: 0, stdout: '', stderr: '', timedOut: false }
    if (w.mvFails) return { value: { ...ok, exitCode: 1 } } as never
    if (e.argv[0] === '/bin/mv' && disk[e.argv[2]!] !== undefined) { disk[e.argv[3]!] = disk[e.argv[2]!]!; delete disk[e.argv[2]!] }
    if (e.argv[0] === '/bin/sh' && w.shell) { const a = w.shell(e.argv); return { value: { ...ok, stdout: a.out, exitCode: a.exitCode ?? 0 } } as never }
    return { value: ok } as never
  })
  on('session.usage', () => ({ value: { startedAt: 0, rateLimits: w.limits } }) as never)
  on('ui.invalidate', () => { redraws.count++; return { value: undefined } })
  const clock = mock.clock(on, { now })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{((e.props as { modes?: string[] }).modes ?? []).join(' & ')}</Text>
  })
  return { clock, redraws }
}

const start = ($: Parameters<TestBody>[0]) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

test('a week with a reset time shows "week 60 %" and "40 % left for 3d 12h" after the engine\'s row', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits }
  stub(on, w)
  await start($)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 60 %' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' · 40 % left for 3d 12h' })).toBeDefined()
  await ui.unmount()

  w.limits = [{ kind: 'seven_day', percentUsed: 46.6, resetsAt: RESET }]
  await $.session.measure({ context: {}, rateLimits: w.limits, changed: ['rateLimits'] } as never)
  const again = await $.ui.mount(footer([]))
  expect(await again.find({ type: 'Text', text: ' · week 47 %' })).toBeDefined()
  expect(await again.find({ type: 'Text', text: ' · 53 % left for 3d 12h' })).toBeDefined()
  await again.unmount()
})

test('the week stands after the engine\'s own labels', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits }
  stub(on, w)
  await start($)
  const ui = await $.ui.mount(footer(['focus']))
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn.indexOf('focus')).toBeGreaterThan(-1)
  expect(drawn.indexOf('focus')).toBeLessThan(drawn.indexOf('week 60 %'))
  await ui.unmount()
})

test('a week with no reset time shows "week N %" and "N % left" in dim grey, no time', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 87.4 }] as Limits }
  stub(on, w)
  await start($)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 87 %' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' · 13 % left' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /ahead|behind| for / })).toBeUndefined()
  await ui.unmount()
  expect(await colourOf($, ' · 13 % left')).toMatchObject({ dimColor: true })
})

test('with no figure yet the row shows no week and keeps the labels; the first reply\'s measure brings it', async ($, on) => {
  const w = { limits: [] as Limits }
  stub(on, w)
  await start($)
  const ui = await $.ui.mount(footer(['focus']))
  expect(await ui.find({ type: 'Text', text: /week/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'focus' })).toBeDefined()
  await ui.unmount()

  w.limits = [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }]
  await $.session.measure({ context: {}, rateLimits: w.limits, changed: ['rateLimits'] } as never)
  const after = await $.ui.mount(footer([]))
  expect(await after.find({ type: 'Text', text: ' · week 60 %' })).toBeDefined()
  await after.unmount()
})

const colourOf = async ($: Parameters<TestBody>[0], text: string | RegExp) => {
  const ui = await $.ui.mount(footer([]))
  const found = await ui.find({ type: 'Text', text }) as { props?: { color?: string; dimColor?: boolean } } | undefined
  await ui.unmount()
  return found?.props
}

for (const [name, used, pace, color] of [
  ['behind the calendar: muted green', 46.6, ' · 53 % left for 3d 12h', '#7fa386'],
  ['1 to 5 ahead: muted yellow', 53.6, ' · 46 % left for 3d 12h', '#b5a46b'],
  ['more than 5 ahead: muted red', 60.4, ' · 40 % left for 3d 12h', '#b87474'],
] as const) {
  test(`the pace part ${name}`, async ($, on) => {
    stub(on, { limits: [{ kind: 'seven_day', percentUsed: used, resetsAt: RESET }] })
    await start($)
    const props = await colourOf($, pace)
    expect(props?.color).toBe(color)
    expect(props?.dimColor).toBeFalsy()
    expect(await colourOf($, /· week/)).toMatchObject({ dimColor: true })
  })
}

test('on pace: the left part has no colour of its own, it is the default dim grey', async ($, on) => {
  stub(on, { limits: [{ kind: 'seven_day', percentUsed: 50.2, resetsAt: RESET }] })
  await start($)
  const props = await colourOf($, ' · 50 % left for 3d 12h')
  expect(props?.color).toBeUndefined()
  expect(props?.dimColor).toBe(true)
})

test('the time left counts down by itself, and a timer tick that changes nothing does not redraw', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits }
  const { clock, redraws } = stub(on, w, Date.parse(RESET) - 90 * 60 * 1000 - 40 * 1000)
  await start($)
  const first = await $.ui.mount(footer([]))
  expect(await first.find({ type: 'Text', text: ' · 40 % left for 1h 30m' })).toBeDefined()
  await first.unmount()
  const before = redraws.count
  await clock.advance(10 * 1000)
  expect(redraws.count).toBe(before)
  await clock.advance(61 * 1000)
  expect(redraws.count).toBeGreaterThan(before)
  const later = await $.ui.mount(footer([]))
  expect(await later.find({ type: 'Text', text: ' · 40 % left for 1h 29m' })).toBeDefined()
  await later.unmount()
})

const shared = (percentUsed: number, at: number, resetsAt = RESET) => JSON.stringify({ percentUsed, resetsAt, at })
const NOW = Date.parse('2026-11-05T19:00:00.000Z')

test('a figure the session gets is written to the shared file atomically (tmp then mv)', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string> }
  stub(on, w)
  await start($)
  expect(JSON.parse(w.disk[FILE]!)).toEqual({ percentUsed: 60.4, resetsAt: RESET, at: NOW })
  expect(w.disk[TMP]).toBeUndefined()
})

test('a figure older than the file\'s is not written, and the file\'s figure shows', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 40, resetsAt: RESET }] as Limits, disk: { [FILE]: shared(70, NOW + 5000) } }
  stub(on, w)
  await start($)
  expect(w.disk[FILE]).toBe(shared(70, NOW + 5000))
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 70 %' })).toBeDefined()
  await ui.unmount()
})

test('the 30 s timer picks up a newer figure another session wrote, and redraws', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string> }
  const { clock, redraws } = stub(on, w)
  await start($)
  await clock.advance(1)
  const before = redraws.count
  w.disk[FILE] = shared(75, NOW + 20000)
  await clock.advance(31 * 1000)
  await clock.advance(1000)
  expect(redraws.count).toBeGreaterThan(before)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 75 %' })).toBeDefined()
  await ui.unmount()
})

test('a bad file is ignored and overwritten by the own figure', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: { [FILE]: 'garbage{' } }
  stub(on, w)
  await start($)
  expect(JSON.parse(w.disk[FILE]!).percentUsed).toBe(60.4)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 60 %' })).toBeDefined()
  await ui.unmount()
})

test('a file from the newer week wins over this session\'s own, whatever the times', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 95, resetsAt: RESET }] as Limits, disk: { [FILE]: shared(2, NOW - 1000, '2026-11-16T07:00:00.000Z') } }
  stub(on, w)
  await start($)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 2 %' })).toBeDefined()
  await ui.unmount()
})

test('when mv fails the figure is still written, plain', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string>, mvFails: true }
  stub(on, w)
  await start($)
  expect(JSON.parse(w.disk[FILE]!).percentUsed).toBe(60.4)
})

const BODY = (percent: number, name = 'Opus') =>
  `${JSON.stringify({ limits: [{ kind: 'weekly', percent: 99 }, { kind: 'weekly_scoped', percent, scope: { model: { display_name: name } } }] })}\n200`

function pollStub(
  on: Parameters<TestBody>[1],
  w: { limits: Limits; disk: Record<string, string>; model?: string; shell?: (argv: readonly string[]) => { out: string; exitCode?: number } },
  answers: { out: string; exitCode?: number }[],
) {
  const calls: (readonly string[])[] = []
  w.shell = (argv) => { calls.push(argv); return answers.shift() ?? { out: '', exitCode: 1 } }
  return { ...stub(on, w), calls }
}

test('when CLAUDE_USAGE_MODEL is set, its share shows before the week', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string>, model: 'Opus' }
  const { clock, calls } = pollStub(on, w, [{ out: BODY(7.2, 'Opus') }])
  await start($)
  await clock.advance(1000)
  expect(calls.length).toBe(1)
  expect(calls[0]!.slice(0, 2)).toEqual(['/bin/sh', '-c'])
  const ui = await $.ui.mount(footer([]))
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn.indexOf('opus 7 %')).toBeGreaterThan(-1)
  expect(drawn.indexOf('opus 7 %')).toBeLessThan(drawn.indexOf('week 60 %'))
  await ui.unmount()
  expect(JSON.parse(w.disk[FILE]!)).toMatchObject({ percentUsed: 60.4, model: 7.2, modelName: 'Opus' })
})

test('when CLAUDE_USAGE_MODEL is unset, only the weekly line shows', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string> }
  const { clock } = pollStub(on, w, [{ out: BODY(7.2, 'Opus') }])
  await start($)
  await clock.advance(1000)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: /opus/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: ' · week 60 %' })).toBeDefined()
  await ui.unmount()
})

test('the token never reaches this side: piped via curl -K -, never as an argument or on disk', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string>, model: 'Opus' }
  const { clock, calls } = pollStub(on, w, [{ out: BODY(7) }])
  await start($)
  await clock.advance(1000)
  const script = calls[0]![2]!
  expect(script).toContain('-K -')
  expect(script).not.toMatch(/Bearer \$T|-H ['"]Authorization/)
  expect(JSON.stringify(w.disk)).not.toMatch(/accessToken|Bearer/)
})

test('one poll in 5 minutes: a failed read is not retried at once, the next slot reads again', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string>, model: 'Opus' }
  const { clock, calls } = pollStub(on, w, [{ out: '{}\n429' }, { out: BODY(9) }])
  await start($)
  await clock.advance(1000)
  expect(calls.length).toBe(1)
  await clock.advance(4 * 60 * 1000)
  expect(calls.length).toBe(1)
  await clock.advance(61 * 1000)
  expect(calls.length).toBe(2)
  expect(JSON.parse(w.disk[FILE]!)).toMatchObject({ model: 9, modelName: 'Opus' })
})

test('a slot another session took holds this one back', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: { [FILE]: JSON.stringify({ percentUsed: 61, resetsAt: RESET, at: NOW + 1, pollTry: NOW }) }, model: 'Opus' }
  const { clock, calls } = pollStub(on, w, [{ out: BODY(7) }])
  await start($)
  await clock.advance(1000)
  expect(calls.length).toBe(0)
})

test('an idle session\'s week is refreshed from the OAuth poll', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string>, model: 'Opus' }
  const out = JSON.stringify({ limits: [{ kind: 'weekly_all', percent: 66, resets_at: '2026-11-09T07:00:00.568205+00:00' }, { kind: 'weekly_scoped', percent: 7, scope: { model: { display_name: 'Opus' } } }] }) + '\n200'
  const { clock } = pollStub(on, w, [{ out: '{}\n429' }, { out }])
  await start($)
  await clock.advance(5 * 60 * 1000 + 31 * 1000)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: ' · week 66 %' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' · opus 7 %' })).toBeDefined()
  await ui.unmount()
  expect(JSON.parse(w.disk[FILE]!)).toMatchObject({ percentUsed: 66, resetsAt: RESET, model: 7, modelName: 'Opus' })
})

test('a 429 with retry-after 600 holds the next poll for 10 minutes, then it reads again', async ($, on) => {
  const w = { limits: [{ kind: 'seven_day', percentUsed: 60.4, resetsAt: RESET }] as Limits, disk: {} as Record<string, string>, model: 'Opus' }
  const { clock, calls } = pollStub(on, w, [{ out: '{}\n429 600' }, { out: BODY(9) }])
  await start($)
  await clock.advance(1000)
  expect(calls.length).toBe(1)
  await clock.advance(6 * 60 * 1000)
  expect(calls.length).toBe(1)
  await clock.advance(4 * 60 * 1000 + 31 * 1000)
  expect(calls.length).toBe(2)
  expect(JSON.parse(w.disk[FILE]!)).toMatchObject({ model: 9 })
})

test('a week figure over 30 minutes old is hidden', async ($, on) => {
  const w = { limits: [] as Limits, disk: { [FILE]: shared(60, NOW - 40 * 60 * 1000) } }
  stub(on, w)
  await start($)
  const ui = await $.ui.mount(footer([]))
  expect(await ui.find({ type: 'Text', text: /week/ })).toBeUndefined()
  await ui.unmount()
})
