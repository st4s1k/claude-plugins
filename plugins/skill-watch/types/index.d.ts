// What skill-watch keeps for the session ($.state: reset by /clear, /resume and /branch, kept across a reload).
export type Seen = {
  file: string          // the skill's SKILL.md
  hash: string          // of the text the session last read
  mtimeMs: number       // the file as last looked at: a change here means read it again
  size: number
  told?: string         // the hash the session was told about, so each change is said once
}

declare module 'claude-code' {
  interface PluginState {
    'skill-watch': { read: Record<string, Seen> }
  }
}
