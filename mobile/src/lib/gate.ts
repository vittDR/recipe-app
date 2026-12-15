// Where the onboarding gate sends someone (shared/lib/gate.ts has the rules).
// /install is also open to everyone signed out (the web build's
// add-to-Home-Screen step).
import { gateTarget as target, PUBLIC_PATHS, type GateSession } from '@shared/lib/gate.ts';

export { sessionUnavailable } from '@shared/lib/gate.ts';

const PUBLIC = [...PUBLIC_PATHS, '/install'];

export function gateTarget(s: GateSession, pathname: string): string | null {
  return target(s, pathname, PUBLIC);
}
