// skill-watch: tells a session when a skill it already read has changed since. skill.prompt notes each skill's
// SKILL.md and a hash of it. At each prompt and after each tool, each file is looked at again (a stat, a few ms; read
// only when it moved), and a change is said once, as additionalContext: no extra turn. A Read of the file counts as
// reading it again; an Edit or Write of it is the session's own, so neither is said.
// What decides is pure (watch.ts); the events are here, as the validator follows $ within one file.
import type { EngineInterface, Register } from 'claude-code'
import type { Seen } from '../types'
import { candidates, hash, judge, type Look, note, skillFile, toolFile } from './watch.ts'

const READ = { plugin: 'skill-watch', key: 'read' } as const

// The file's stat and hash, or undefined when it is not a file any more
async function look($: EngineInterface, file: string): Promise<Look | undefined> {
  try {
    const s = await $.fs.stat(file)
    if (s.kind !== 'file') return undefined
    const text = await $.fs.read(file)
    return { mtimeMs: s.mtimeMs, size: s.size, hash: hash(typeof text === 'string' ? text : '') }
  } catch {
    return undefined
  }
}

async function findFile($: EngineInterface, skill: string, text: string): Promise<string | undefined> {
  const named = skillFile(text)
  if (named) return named
  for (const file of candidates(skill, await $.env.get('HOME'), await $.session.cwd())) {
    if (await $.fs.exists(file).catch(() => false)) return file
  }
  return undefined
}

// The skill's text was just loaded: what the session holds is the file as it is now
async function noteRead($: EngineInterface, skill: string, text: string) {
  const file = await findFile($, skill, text)
  const now = file ? await look($, file) : undefined
  if (!file || !now) return
  const { value: read = {} } = await $.state.get(READ)
  await $.state.set(READ, { ...read, [skill]: { file, ...now } })
}

// Where a path lands, every link followed (a linked skill's folder), or the path itself
async function realPath($: EngineInterface, path: string): Promise<string> {
  try {
    return (await $.fs.stat(path, { resolve: true })).realPath ?? path
  } catch {
    return path
  }
}

// A tool read or wrote a watched SKILL.md: the session holds its text now
async function sawTool($: EngineInterface, tool: string, input: unknown) {
  const path = toolFile(tool, input)
  if (!path) return
  const { value: read = {} } = await $.state.get(READ)
  const target = await realPath($, path)
  const next: Record<string, Seen> = { ...read }
  let isDirty = false
  for (const [skill, seen] of Object.entries(read)) {
    if ((await realPath($, seen.file)) !== target) continue
    const now = await look($, seen.file)
    if (now) {
      next[skill] = { file: seen.file, ...now }
      isDirty = true
    }
  }
  if (isDirty) await $.state.set(READ, next)
}

// Each watched file looked at again: the line to tell the session, or undefined when nothing new changed
async function check($: EngineInterface): Promise<string | undefined> {
  const { value: read = {} } = await $.state.get(READ)
  const next: Record<string, Seen> = { ...read }
  const changed: { skill: string; file: string }[] = []
  let isDirty = false
  for (const [skill, seen] of Object.entries(read)) {
    const s = await $.fs.stat(seen.file).catch(() => undefined)
    if (!s || (s.mtimeMs === seen.mtimeMs && s.size === seen.size)) continue
    const now = await look($, seen.file)
    if (!now) continue
    const j = judge(seen, now)
    next[skill] = j.seen
    isDirty = true
    if (j.isNews) changed.push({ skill, file: seen.file })
  }
  if (isDirty) await $.state.set(READ, next)
  return changed.length ? note(changed) : undefined
}

export const register: Register = (on) => {
  on('skill.prompt', async ($, e, next) => {
    const r = await next(e)
    try {
      await noteRead($, e.skill, r.text || e.text)
    } catch {
      // never in the way of a skill loading
    }
    return r
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    const r = await next(e)
    try {
      const line = await check($)
      return line ? { ...r, additionalContext: [...(r.additionalContext ?? []), line] } : r
    } catch {
      return r
    }
  })

  on('classic.PostToolUse', async ($, e, next) => {
    const r = await next(e)
    try {
      await sawTool($, e.tool_name, e.tool_input)
      const line = await check($)
      return line ? { ...r, additionalContext: [...(r.additionalContext ?? []), line] } : r
    } catch {
      return r
    }
  })
}
