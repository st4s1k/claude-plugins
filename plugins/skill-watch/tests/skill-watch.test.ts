// The hooks through the engine: a fake file system stands for the disk (stubs registered before the first $ call).
import { expect, test, type TestBody } from 'claude-code/testing'

type On = Parameters<TestBody>[1]

const FILE = '/h/.claude/skills/pr-review/SKILL.md'
const LOADED = 'Base directory for this skill: /h/.claude/skills/pr-review\n\n# Review'

type Disk = Record<string, { text: string; mtimeMs: number }>

// Answers fs.stat, fs.read and fs.exists from `disk`
function fake(on: On, disk: Disk) {
  on('fs.stat', ($, e) => {
    const f = disk[e.path]
    return f ? { value: { kind: 'file', size: f.text.length, mtimeMs: f.mtimeMs, isLink: false, realPath: e.path } }
      : { deny: 'no such file' }
  })
  on('fs.read', ($, e) => (disk[e.path] ? { value: disk[e.path]!.text } : { deny: 'no such file' }))
  on('fs.exists', ($, e) => ({ value: e.path in disk }))
  on('env.get', () => ({ value: '/h' }))
  on('session.cwd', () => ({ value: '/w' }))
  on('skill.prompt', ($, e) => ({ text: e.text }))       // the engine's own: the skill's text as loaded
  on('classic.UserPromptSubmit', () => ({}))              // no settings hooks beneath
  on('classic.PostToolUse', () => ({}))
}

const prompt = { prompt: 'go' } as never
const tool = (tool_name: string, tool_input: unknown) =>
  ({ tool_name, tool_input, tool_response: {}, tool_use_id: 't1' }) as never

test('a skill changed after it was read is said once, at the next prompt', async ($, on) => {
  const disk: Disk = { [FILE]: { text: 'v1', mtimeMs: 1 } }
  fake(on, disk)
  await $.skill.prompt({ skill: 'pr-review', text: LOADED })

  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext ?? []).toEqual([])
  disk[FILE] = { text: 'v2', mtimeMs: 2 }
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext).toEqual([
    `skill-watch: the pr-review skill changed since you read it. Read ${FILE} again before its next step.`])
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext ?? []).toEqual([])
})

test('a file touched with the same text says nothing', async ($, on) => {
  const disk: Disk = { [FILE]: { text: 'v1', mtimeMs: 1 } }
  fake(on, disk)
  await $.skill.prompt({ skill: 'pr-review', text: LOADED })
  disk[FILE] = { text: 'v1', mtimeMs: 5 }
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext ?? []).toEqual([])
})

test('a skill text with no folder line is found in the user skills', async ($, on) => {
  const disk: Disk = { [FILE]: { text: 'v1', mtimeMs: 1 } }
  fake(on, disk)
  await $.skill.prompt({ skill: 'pr-review', text: '# Review' })
  disk[FILE] = { text: 'v2', mtimeMs: 2 }
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext?.length).toBe(1)
})

test('after a tool, it is said mid-turn, once', async ($, on) => {
  const disk: Disk = { [FILE]: { text: 'v1', mtimeMs: 1 } }
  fake(on, disk)
  await $.skill.prompt({ skill: 'pr-review', text: LOADED })
  expect((await $.classic.PostToolUse(tool('Bash', { command: 'ls' }))).additionalContext ?? []).toEqual([])

  disk[FILE] = { text: 'v2', mtimeMs: 2 }
  expect((await $.classic.PostToolUse(tool('Bash', { command: 'ls' }))).additionalContext?.length).toBe(1)
  expect((await $.classic.PostToolUse(tool('Bash', { command: 'ls' }))).additionalContext ?? []).toEqual([])
})

test('reading the file again, or editing it yourself, says nothing', async ($, on) => {
  const disk: Disk = { [FILE]: { text: 'v1', mtimeMs: 1 } }
  fake(on, disk)
  await $.skill.prompt({ skill: 'pr-review', text: LOADED })

  disk[FILE] = { text: 'v2', mtimeMs: 2 }
  await $.classic.PostToolUse(tool('Read', { file_path: FILE }))
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext ?? []).toEqual([])

  disk[FILE] = { text: 'v3', mtimeMs: 3 }
  await $.classic.PostToolUse(tool('Edit', { file_path: FILE, old_string: 'v2', new_string: 'v3' }))
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext ?? []).toEqual([])
})

test('a skill file that is gone says nothing and breaks nothing', async ($, on) => {
  const disk: Disk = { [FILE]: { text: 'v1', mtimeMs: 1 } }
  fake(on, disk)
  await $.skill.prompt({ skill: 'pr-review', text: LOADED })
  delete disk[FILE]
  expect((await $.classic.UserPromptSubmit(prompt)).additionalContext ?? []).toEqual([])
})
