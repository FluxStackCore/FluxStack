// Cálculos de harmonia de cores do ColorWheel/ThemePicker (sem React —
// arquivo separado para o Fast Refresh do ColorWheel.tsx funcionar).

export type HarmonyMode = 'analogous' | 'complementary' | 'triadic' | 'split-complementary' | 'square' | 'monochromatic' | 'custom'

/** Get harmony offsets for preset modes */
export function getHarmonyOffsets(mode: HarmonyMode): number[] {
  switch (mode) {
    case 'analogous':           return [0, -30, 30, -60, 60]
    case 'complementary':       return [0, 180]
    case 'triadic':             return [0, 120, 240]
    case 'split-complementary': return [0, 150, 210]
    case 'square':              return [0, 90, 180, 270]
    case 'monochromatic':       return [0]
    case 'custom':              return [0, 40, -30, 180, 120] // defaults, but each is independent
  }
}

/** Get number of points for each mode */
export function getPointCount(mode: HarmonyMode): number {
  return getHarmonyOffsets(mode).length
}

/** Generate initial hues from base hue and mode */
export function generateHuesFromMode(baseHue: number, mode: HarmonyMode): number[] {
  return getHarmonyOffsets(mode).map(o => ((baseHue + o) % 360 + 360) % 360)
}
