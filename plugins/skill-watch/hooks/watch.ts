// What skill-watch decides. Pure: no $, so its tests need no stubs.
import type { Seen } from '../types'

export type Look = { hash: string; mtimeMs: number; size: number }

// The SKILL.md a skill's loaded text names ("Base directory for this skill: <dir>"), if it names one
export function skillFile(text: string): string | undefined {
  const m = /^Base directory for this skill: (\S.*)$/m.exec(text)
  return m?.[1] ? m[1].trimEnd().replace(/\/$/, '') + '/SKILL.md' : undefined
}

// Where a skill's SKILL.md may be when its text names no folder: the project's skills first, then the user's.
// A plugin's skill (plugin:name) is found only through its text.
export function candidates(skill: string, home: string | undefined, cwd: string): string[] {
  if (!/^[\w.-]+$/.test(skill)) return []
  const out = [cwd + '/.claude/skills/' + skill + '/SKILL.md']
  if (home) out.push(home + '/.claude/skills/' + skill + '/SKILL.md')
  return out
}

// FNV-1a, 32 bits, as hex: enough to tell one version of a file from the next
export function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

// The file looked at again: news only when it differs from what the session read and it was not told yet
export function judge(seen: Seen, now: Look): { seen: Seen; isNews: boolean } {
  const moved: Seen = { ...seen, mtimeMs: now.mtimeMs, size: now.size }
  if (now.hash === seen.hash) {
    delete moved.told
    return { seen: moved, isNews: false }
  }
  if (now.hash === seen.told) return { seen: moved, isNews: false }
  return { seen: { ...moved, told: now.hash }, isNews: true }
}

// What the session is told, one line per skill
export function note(changed: { skill: string; file: string }[]): string {
  return changed
    .map(c => `skill-watch: the ${c.skill} skill changed since you read it. Read ${c.file} again before its next step.`)
    .join('\n')
}

// The tools whose file_path means the session now holds that file's text: it read it, or wrote it itself
export const READS = new Set(['Read', 'Edit', 'Write', 'MultiEdit'])

export function toolFile(tool: string, input: unknown): string | undefined {
  if (!READS.has(tool) || typeof input !== 'object' || input === null) return undefined
  const path = (input as { file_path?: unknown }).file_path
  return typeof path === 'string' ? path : undefined
}
