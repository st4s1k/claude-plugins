// What the tool takes and what the fresh chat is told. Pure: no $, tested without stubs.
export const CLEAR_TOOL = {
  name: 'clear',
  description: 'Clear this chat at the end of the turn and resume from the hand-over: give key and name for a ticket\'s ' +
    'hand-over in WORK.md, or file for a session with no ticket. Call it after the hand-over is written and checked. ' +
    'Then end the turn with one short line; the clear happens by itself.',
  inputSchema: {
    type: 'object' as const,
    properties: {
      key: { type: 'string', description: 'The story or subtask key, e.g. ABC-123' },
      name: { type: 'string', description: 'The name in the WORK.md heading "## Hand-over <name>", e.g. ABC-7-acme-invoices' },
      file: { type: 'string', description: 'The hand-over file of a session with no ticket, under ~/.claude/projects/' },
    },
    required: [],
  },
}

export const KEY = /^[A-Z][A-Z0-9]+-\d+$/
export const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/

export type Handover = { key: string; name: string } | { file: string }
export type Action = 'settle' | 'handover'

// The tool's input as a hand-over, or the reason to give back. Pure.
export function parse(input: { key?: unknown; name?: unknown; file?: unknown }): Handover | string {
  const file = String(input.file || '').trim()
  if (file) return parseFile(file)
  const key = String(input.key || '').trim().toUpperCase()
  const name = String(input.name || '').trim()
  if (!KEY.test(key)) return 'Give a ticket key, such as ABC-123.'
  if (!NAME.test(name)) return 'Give the hand-over name, such as ABC-7-acme-invoices.'
  return { key, name }
}

function parseFile(file: string): Handover | string {
  if (file.startsWith('/') && file.endsWith('.md') && !/\/\.\.?\//.test(file)) return { file }
  return 'Give the hand-over file: an absolute path under ~/.claude/projects/, ending in .md.'
}

// The first prompt of the cleared chat. It cannot start with "/" (the engine refuses that).
export const resumeText = (h: Handover) =>
  'file' in h
    ? `Resume from the hand-over file ${h.file}. Read it first, then continue the work where it left off.`
    : `Resume ${h.key}. Read the "## Hand-over ${h.name}" section in the ticket's WORK.md first (and follow your ` +
      'ticket-workflow skill\'s Settle Resume steps when installed).'

export const WORKFLOW_SKILL = 'ticket-workflow'

// Args when the ticket-workflow skill is installed
export const workflowArgs = (action: Action, dir: string | null) =>
  action === 'settle'
    ? 'Settle now: the user typed /settle. With a ticket, follow the Settle section only. ' +
      `With no ticket, write a concise hand-over file${dir ? ` in ${dir}` : ' under ~/.claude/projects/'}, ` +
      'call mcp__ticket-settle__clear with { file }, and stop.'
    : 'Hand over now: the user typed /handover. With a ticket, follow the Settle section only. ' +
      `With no ticket, write a concise hand-over file${dir ? ` in ${dir}` : ' under ~/.claude/projects/'}, ` +
      'call mcp__ticket-settle__clear with { file }, and stop.'

// Self-contained prompt when no ticket-workflow skill is installed
export const standalonePrompt = (action: Action, dir: string | null) => {
  const place = dir ? `in ${dir}` : 'under ~/.claude/projects/'
  return action === 'settle'
    ? `Settle this chat now: summarize what finished, record any durable lessons in memory if needed, write a short hand-over .md file ${place} with open next steps, call mcp__ticket-settle__clear with { file }, and end with one short line.`
    : `Hand over this chat now: write a concise hand-over .md file ${place} capturing current state, key files, and exact next steps, call mcp__ticket-settle__clear with { file }, and end with one short line.`
}
