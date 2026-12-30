// What the module keeps between hooks, in one place. A reload starts it over.
import type { Shared, Usage } from './usage.ts'
export const state: { usage: Usage | null; own: Shared | null } = { usage: null, own: null }
