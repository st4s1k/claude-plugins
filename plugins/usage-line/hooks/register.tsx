// usage-line: the week's Claude usage in the footer row under the prompt, "week 91 % · 9 % left for 1d 6h" (the left part in a calm
// colour). The figure is the newest of two: this session's own ($.session.usage() at the start, the session.measure hook after
// each reply that moves a window a whole point) and the one all sessions share in ~/.claude/usage-line/latest.json (other
// sessions spend the week too; an idle chat's own figure goes stale). Each session writes the figure it gets there when it is
// newer than the file's (tmp + mv, plain write if that fails); the 30 s timer reads the file again. On macOS, a shared
// 5-minute OAuth poll refreshes the weekly figure while idle and optionally tracks a model-scoped limit when
// CLAUDE_USAGE_MODEL is set. What decides is pure (usage.ts).
import type { EngineInterface, Register } from 'claude-code'
import { modelOf, newest, parseModel, parseShared, parseWeek, retryAfter, sharedLimits, slotFree, usageLine, withPoll, type Shared } from './usage.ts'
import { state } from './state.ts'

const SHARED = '.claude/usage-line/latest.json'

async function modelName($: EngineInterface): Promise<string | null> {
  const raw = (await $.env.get('CLAUDE_USAGE_MODEL'))?.trim()
  return raw || null
}

// The shared file's figure; null when missing or bad
async function readShared($: EngineInterface): Promise<Shared | null> {
  try {
    const home = await $.env.get('HOME')
    if (!home) return null
    return parseShared(await $.fs.read(`${home}/${SHARED}`) as string)
  } catch {
    return null
  }
}

// Writes the figure whole (tmp, then mv); if the mv fails, plain
async function writeShared($: EngineInterface, figure: Shared) {
  try {
    const home = await $.env.get('HOME')
    if (!home) return
    const path = `${home}/${SHARED}`, tmp = `${path}.tmp`
    const text = JSON.stringify(figure)
    try {
      await $.fs.write(tmp, text)
      if ((await $.process.run(['/bin/mv', '-f', tmp, path])).exitCode === 0) return
    } catch {
      // fall through to the plain write
    }
    await $.fs.write(path, text)
  } catch {
    // the file is a convenience: the own figure still shows
  }
}

// A figure this session just got: it is the own one; written to the file when newer than the file's
async function setUsage($: EngineInterface, limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[]) {
  const seven = limits.find((l) => l.kind === 'seven_day')
  if (seven) {
    const own: Shared = { percentUsed: seven.percentUsed, ...(seven.resetsAt ? { resetsAt: seven.resetsAt } : {}), at: await $.clock.now() }
    state.own = own
    const file = await readShared($)
    if (newest(own, file) === own) await writeShared($, withPoll(own, own, file)!)
  }
  await redraw($)
}

// The line again from the newest figure (own or the file's) and the clock; invalidates only when the text changed
async function redraw($: EngineInterface) {
  const file = await readShared($)
  const now = await $.clock.now()
  const model = await modelName($)
  const figure = withPoll(newest(state.own, file), state.own, file)
  const line = usageLine(sharedLimits(figure, now), now, modelOf(figure, now, model))
  if (JSON.stringify(line) === JSON.stringify(state.usage)) return
  state.usage = line
  $.ui.invalidate('ui.render')
}

// Weekly usage (and optional model-scoped limit) from Anthropic's OAuth usage endpoint. Claude Code's own login token is
// read from macOS Keychain fresh on each call and piped to curl via stdin (-K -), never passed as an argument or written to disk.
const READ_OAUTH = `
T=$(/usr/bin/security find-generic-password -s 'Claude Code-credentials' -w 2>/dev/null | /usr/bin/plutil -extract claudeAiOauth.accessToken raw -o - - 2>/dev/null | /usr/bin/tr -d '\r\n"')
[ -n "$T" ] || exit 3
V=$(claude --version 2>/dev/null | /usr/bin/awk '{print $1; exit}')
printf 'header = "Authorization: Bearer %s"\n' "$T" | /usr/bin/curl -sS --max-time 10 -K - \
  -H 'anthropic-beta: oauth-2025-04-20' -H "User-Agent: claude-code/\${V:-unknown}" \
  -w '\n%{http_code} %header{retry-after}' https://api.anthropic.com/api/oauth/usage
`

// At most one OAuth poll in 5 minutes across all sessions: the slot is claimed in the shared file before calling, so
// failures and 429s hold the next poll back too; no immediate retry.
async function pollOAuth($: EngineInterface) {
  const file = await readShared($), now = await $.clock.now()
  const base = withPoll(newest(state.own, file), state.own, file)
  if (!base || !slotFree(base, now)) return
  await writeShared($, { ...base, pollTry: now })
  let out = ''
  try {
    const run = await $.process.run(['/bin/sh', '-c', READ_OAUTH])
    if (run.exitCode === 0) out = run.stdout
  } catch {
    // the line stays as it is
  }
  const done = await $.clock.now()
  const want = await modelName($)
  const percent = parseModel(out, want), week = parseWeek(out, done)
  const wait = retryAfter(out)
  if (percent === null && !week) {
    // Honour Retry-After on HTTP 429 by holding the next poll until the requested window elapses
    if (wait !== null) {
      const latest = await readShared($)
      await writeShared($, { ...(withPoll(newest(state.own, latest), state.own, latest) ?? base), pollHold: done + wait })
    }
    return
  }
  const again = await readShared($)
  const fresh = withPoll(newest(state.own, again), state.own, again) ?? base
  const head = week && newest(week, fresh) === week ? week : fresh
  await writeShared($, {
    ...withPoll(head, head, fresh)!,
    ...(percent !== null && want ? { model: percent, modelName: want, modelAt: done } : {}),
  })
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    try {
      await setUsage($, (await $.session.usage()).rateLimits)   // a resumed session may already have a figure
    } catch {
      // none yet: the next reply's measure brings it
    }
    pollOAuth($).then(() => redraw($)).catch(() => {})
    // Countdown ticks without a reply: refresh every 30 s, redraw only when text changes; OAuth poll runs when its slot opens
    $.clock.every(30 * 1000, () => pollOAuth($).catch(() => {}).then(() => redraw($)).catch(() => {}))
    return next(e)
  })

  // A reply came in and a window moved a whole point (or the first figure arrived)
  on('session.measure', async ($, e, next) => {
    await setUsage($, e.rateLimits)
    return next(e)
  })

  // The footer row under the prompt: whatever is beneath, then optional model cap, then week and pace.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const u = state.usage
    if (!u) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const below = await next(e)
    return (
      <Box key="usage-row">
        {below}
        {u.model ? <Text dimColor> · {u.model}</Text> : null}
        <Text dimColor> · {u.week}</Text>
        <Text color={u.color ?? undefined} dimColor={u.color === null}> · {u.pace}</Text>
      </Box>
    )
  })
}
