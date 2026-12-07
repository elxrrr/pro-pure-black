/** Native status segments, shared by skin generation and the toolbar preview. */
export const STATUS_KEYS = Object.freeze(['master', 'cpu', 'battery', 'clock']);
// Match the 23px space from the native Mac logo's right edge (172) to status (195).
export const STATUS_LOGO_GAP = 23;
const WIDTHS = Object.freeze({ master: 160, cpu: 50, battery: 50, clock: 76 });

export function normaliseStatusOptions(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Status options must be an object.');
  }
  return Object.fromEntries(STATUS_KEYS.map(key => {
    if (options[key] !== undefined && typeof options[key] !== 'boolean') {
      throw new TypeError(`Status option ${key} must be on or off.`);
    }
    return [key, options[key] ?? true];
  }));
}

/** Positions are native subgroup coordinates; item.x is its allocated slot. */
export function statusLayout(options = {}, { batteryAvailable = true } = {}) {
  if (typeof batteryAvailable !== 'boolean') throw new TypeError('Battery availability must be on or off.');
  const selected = normaliseStatusOptions(options);
  const positions = Object.fromEntries(STATUS_KEYS.map(key => [key, null]));
  const items = [];
  const separators = [];
  let width = 0;
  for (const key of STATUS_KEYS) {
    if (!selected[key] || key === 'battery' && !batteryAvailable) continue;
    if (items.length) separators.push(width);
    positions[key] = width + (key === 'clock' ? 0 : 10);
    items.push({ key, x: width, width: WIDTHS[key] });
    width += WIDTHS[key];
  }
  return { positions, items, separators, width };
}

/** Equal spacing after the full status controls; no gap for an empty status. */
export function statusLogoOffset(options = {}) {
  const width = statusLayout(options).width;
  return width ? width + STATUS_LOGO_GAP : 0;
}
