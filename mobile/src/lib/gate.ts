// Where the onboarding gate sends someone: shared with the web app's router
// (web/src/lib/gate.ts has the rules). Like the web app, /install is open to
// everyone signed out (the web build's add-to-Home-Screen step).
import { gateTarget as target, PUBLIC_PATHS, type GateSession } from '@web/lib/gate.ts';

export { sessionUnavailable } from '@web/lib/gate.ts';

const PUBLIC = [...PUBLIC_PATHS, '/install'];

export function gateTarget(s: GateSession, pathname: string): string | null {
  return target(s, pathname, PUBLIC);
}
