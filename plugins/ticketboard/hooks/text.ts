// Small words the hooks share. Pure.

// An error's message, whatever was thrown
export const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

// The last line of a program's error output
export const lastLine = (text: string) => text.trim().split('\n').pop() || ''

// A time as HH:MM, and the pause line the status and the pane head show
const two = (n: number) => String(n).padStart(2, '0')
export const hhmm = (ms: number): string => {
  const d = new Date(ms)
  return two(d.getHours()) + ':' + two(d.getMinutes())
}
export const pausedLine = (at: number): string => 'Paused by you at ' + hhmm(at)

// Validates a link/file target before passing to OS open/xdg-open. Pure.
export function safeOpenTarget(what: string, workPath: string): { ok: true; target: string } | { ok: false; error: string } | null {
  if (what.startsWith('url:')) {
    const target = what.slice(4)
    if (!target) return null
    if (!/^https?:\/\//i.test(target)) return { ok: false, error: 'Refused to open non-HTTP URL: ' + target }
    return { ok: true, target }
  }
  if (what === 'open:work') {
    if (!workPath) return null
    if (workPath.startsWith('-')) return { ok: false, error: 'Refused to open path starting with "-": ' + workPath }
    return { ok: true, target: workPath }
  }
  return null
}
