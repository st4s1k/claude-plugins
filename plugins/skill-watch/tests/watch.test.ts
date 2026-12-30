// watch.ts is pure: no stubs.
import { expect, test } from 'claude-code/testing'
import { candidates, hash, judge, note, skillFile, toolFile } from '../hooks/watch.ts'

test('the SKILL.md a loaded text names; none when it names no folder', () => {
  expect(skillFile('Base directory for this skill: /h/.claude/skills/pr-review\n\n# Review')).toBe(
    '/h/.claude/skills/pr-review/SKILL.md')
  expect(skillFile('x\nBase directory for this skill: /a/b/\ny')).toBe('/a/b/SKILL.md')
  expect(skillFile('# A skill with no folder line')).toBeUndefined()
})

test('where a skill may be: the project first, then the user; a plugin skill nowhere', () => {
  expect(candidates('pr-review', '/h', '/w/repo')).toEqual([
    '/w/repo/.claude/skills/pr-review/SKILL.md', '/h/.claude/skills/pr-review/SKILL.md'])
  expect(candidates('pr-review', undefined, '/w')).toEqual(['/w/.claude/skills/pr-review/SKILL.md'])
  expect(candidates('plug:skill', '/h', '/w')).toEqual([])
  expect(candidates('../x', '/h', '/w')).toEqual([])
})

test('the hash tells two texts apart and says the same for the same text', () => {
  expect(hash('a')).toBe(hash('a'))
  expect(hash('a')).not.toBe(hash('b'))
  expect(hash('')).toMatch(/^[0-9a-f]{8}$/)
})

test('a change is news once; the same text again is not; back to what was read clears the mark', () => {
  const seen = { file: '/s/SKILL.md', hash: 'aaaa', mtimeMs: 1, size: 10 }
  const first = judge(seen, { hash: 'bbbb', mtimeMs: 2, size: 11 })
  expect(first).toEqual({ seen: { ...seen, mtimeMs: 2, size: 11, told: 'bbbb' }, isNews: true })
  expect(judge(first.seen, { hash: 'bbbb', mtimeMs: 3, size: 11 }).isNews).toBe(false)
  expect(judge(first.seen, { hash: 'cccc', mtimeMs: 4, size: 12 }).isNews).toBe(true)
  expect(judge(first.seen, { hash: 'aaaa', mtimeMs: 5, size: 10 })).toEqual({
    seen: { ...seen, mtimeMs: 5, size: 10 }, isNews: false })
  expect(judge(seen, { hash: 'aaaa', mtimeMs: 9, size: 10 }).isNews).toBe(false)
})

test('the line names the skill and its file, one line each', () => {
  expect(note([{ skill: 'a', file: '/a/SKILL.md' }, { skill: 'b', file: '/b/SKILL.md' }])).toBe(
    'skill-watch: the a skill changed since you read it. Read /a/SKILL.md again before its next step.\n' +
    'skill-watch: the b skill changed since you read it. Read /b/SKILL.md again before its next step.')
})

test('a Read, Edit or Write names its file; other tools and odd inputs name none', () => {
  expect(toolFile('Read', { file_path: '/a' })).toBe('/a')
  expect(toolFile('Edit', { file_path: '/a', old_string: 'x' })).toBe('/a')
  expect(toolFile('Bash', { command: 'cat /a' })).toBeUndefined()
  expect(toolFile('Read', null)).toBeUndefined()
  expect(toolFile('Read', { file_path: 3 })).toBeUndefined()
})
