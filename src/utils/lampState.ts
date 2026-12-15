export type LampIntroPhase =
  | 'idle'
  | 'appear'
  | 'crouch'
  | 'jump'
  | 'pull'
  | 'ignited'
  | 'revealed';

export const CINASTAR_LAMP_LIT_KEY = 'cinastar_lamp_lit';
const LEGACY_LAMP_KEY = 'cinamax_admin_lamp_lit';
const OLD_ADMIN_LAMP_KEY = 'cinastar_admin_lamp_lit';

export function clearLampLitState(): void {
  try {
    window.sessionStorage.removeItem(CINASTAR_LAMP_LIT_KEY);
    window.sessionStorage.removeItem(OLD_ADMIN_LAMP_KEY);
    window.sessionStorage.removeItem(LEGACY_LAMP_KEY);
  } catch {
    // ignore storage errors
  }
}
