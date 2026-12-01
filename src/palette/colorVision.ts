/**
 * Colour as a reader perceives it.
 *
 * The high-contrast palette's promise is that it stays distinguishable under
 * the common forms of colour vision deficiency, and that promise needs a
 * measure rather than an opinion. This module holds the two pieces of that
 * measure: a simulation of what a colour looks like to a reader with each
 * deficiency, and CIEDE2000, the perceptual distance between two colours.
 *
 * The simulation uses the Machado, Oliveira and Fernandes (2009) matrices for
 * the three deficiencies at full severity, applied in linear RGB. The distance
 * uses the CIEDE2000 formula with its published worked examples as the test's
 * independent check.
 */

/** The three forms of colour vision deficiency the palette is designed for. */
export type ColorVisionDeficiency = 'protanopia' | 'deuteranopia' | 'tritanopia'

export const CVD_TYPES: readonly ColorVisionDeficiency[] = [
  'protanopia',
  'deuteranopia',
  'tritanopia',
]

/** A colour in CIELAB, the space CIEDE2000 measures distances in. */
export type Lab = { l: number; a: number; b: number }

type Rgb = { r: number; g: number; b: number }

/** One row of a 3×3 colour transform, applied to linear RGB. */
type Matrix = readonly [readonly number[], readonly number[], readonly number[]]

/**
 * The full-severity simulation matrices of Machado et al., in linear RGB.
 *
 * A row sums to one, so a neutral grey stays neutral: the transform moves
 * colour, not brightness.
 */
const SIMULATIONS: Record<ColorVisionDeficiency, Matrix> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
}

/** The D65 white point, which is the white of sRGB. */
const WHITE = { x: 0.95047, y: 1, z: 1.08883 } as const

function parseHex(hex: string): Rgb {
  const value = hex.replace('#', '')
  const expanded =
    value.length === 3
      ? value
          .split('')
          .map((character) => character + character)
          .join('')
      : value
  return {
    r: parseInt(expanded.slice(0, 2), 16) / 255,
    g: parseInt(expanded.slice(2, 4), 16) / 255,
    b: parseInt(expanded.slice(4, 6), 16) / 255,
  }
}

function toHex(channel: number): string {
  const clamped = Math.min(1, Math.max(0, channel))
  return Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0')
}

function toHexColor(rgb: Rgb): string {
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`
}

/** sRGB's gamma curve, removed: the linear light the matrices act on. */
function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

/** sRGB's gamma curve, applied again after a transform. */
function toGamma(channel: number): number {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055
}

function linearise(rgb: Rgb): Rgb {
  return { r: toLinear(rgb.r), g: toLinear(rgb.g), b: toLinear(rgb.b) }
}

function gammaEncode(rgb: Rgb): Rgb {
  return { r: toGamma(rgb.r), g: toGamma(rgb.g), b: toGamma(rgb.b) }
}

/** What a colour looks like to a reader with the given deficiency. */
export function simulateCvd(hex: string, deficiency: ColorVisionDeficiency): string {
  const linear = linearise(parseHex(hex))
  const matrix = SIMULATIONS[deficiency]
  const transformed: Rgb = {
    r: matrix[0]![0]! * linear.r + matrix[0]![1]! * linear.g + matrix[0]![2]! * linear.b,
    g: matrix[1]![0]! * linear.r + matrix[1]![1]! * linear.g + matrix[1]![2]! * linear.b,
    b: matrix[2]![0]! * linear.r + matrix[2]![1]! * linear.g + matrix[2]![2]! * linear.b,
  }
  return toHexColor(gammaEncode(transformed))
}

/** The CIELAB coordinates of a colour, under the D65 white. */
export function labFromHex(hex: string): Lab {
  const linear = linearise(parseHex(hex))
  const x = 0.4124564 * linear.r + 0.3575761 * linear.g + 0.1804375 * linear.b
  const y = 0.2126729 * linear.r + 0.7151522 * linear.g + 0.072175 * linear.b
  const z = 0.0193339 * linear.r + 0.119192 * linear.g + 0.9503041 * linear.b

  const pivot = (value: number): number =>
    value > 216 / 24389 ? Math.cbrt(value) : (841 / 108) * value + 4 / 29

  const fx = pivot(x / WHITE.x)
  const fy = pivot(y / WHITE.y)
  const fz = pivot(z / WHITE.z)
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

const DEGREES = 180 / Math.PI
const RADIANS = Math.PI / 180

/** The hue angle of a Lab colour, in degrees. */
function hue(lab: Lab): number {
  const angle = Math.atan2(lab.b, lab.a) * DEGREES
  return angle < 0 ? angle + 360 : angle
}

/** The chroma of a Lab colour. */
function chroma(lab: Lab): number {
  return Math.hypot(lab.a, lab.b)
}

/**
 * The CIEDE2000 distance between two colours.
 *
 * Zero for the same colour; roughly 2.3 is the smallest difference a reader
 * notices, and 10 is a difference that reads as two colours at a glance.
 */
export function deltaE2000(left: Lab, right: Lab): number {
  const c1 = chroma(left)
  const c2 = chroma(right)
  const cBar = (c1 + c2) / 2
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)))

  const a1Prime = (1 + g) * left.a
  const a2Prime = (1 + g) * right.a
  const c1Prime = Math.hypot(a1Prime, left.b)
  const c2Prime = Math.hypot(a2Prime, right.b)
  const h1Prime = hue({ l: left.l, a: a1Prime, b: left.b })
  const h2Prime = hue({ l: right.l, a: a2Prime, b: right.b })

  const deltaLPrime = right.l - left.l
  const deltaCPrime = c2Prime - c1Prime

  let deltaHuePrime = 0
  if (c1Prime * c2Prime !== 0) {
    const difference = h2Prime - h1Prime
    if (Math.abs(difference) <= 180) deltaHuePrime = difference
    else if (difference > 180) deltaHuePrime = difference - 360
    else deltaHuePrime = difference + 360
  }
  const deltaHPrime = 2 * Math.sqrt(c1Prime * c2Prime) * Math.sin((deltaHuePrime / 2) * RADIANS)

  const lBarPrime = (left.l + right.l) / 2
  const cBarPrime = (c1Prime + c2Prime) / 2

  let hBarPrime = 0
  if (c1Prime * c2Prime === 0) hBarPrime = h1Prime + h2Prime
  else if (Math.abs(h1Prime - h2Prime) <= 180) hBarPrime = (h1Prime + h2Prime) / 2
  else if (h1Prime + h2Prime < 360) hBarPrime = (h1Prime + h2Prime + 360) / 2
  else hBarPrime = (h1Prime + h2Prime - 360) / 2

  const t =
    1 -
    0.17 * Math.cos((hBarPrime - 30) * RADIANS) +
    0.24 * Math.cos(2 * hBarPrime * RADIANS) +
    0.32 * Math.cos((3 * hBarPrime + 6) * RADIANS) -
    0.2 * Math.cos((4 * hBarPrime - 63) * RADIANS)

  const deltaTheta = 30 * Math.exp(-(((hBarPrime - 275) / 25) ** 2))
  const rc = 2 * Math.sqrt(cBarPrime ** 7 / (cBarPrime ** 7 + 25 ** 7))
  const sl = 1 + (0.015 * (lBarPrime - 50) ** 2) / Math.sqrt(20 + (lBarPrime - 50) ** 2)
  const sc = 1 + 0.045 * cBarPrime
  const sh = 1 + 0.015 * cBarPrime * t
  const rt = -Math.sin(2 * deltaTheta * RADIANS) * rc

  return Math.sqrt(
    (deltaLPrime / sl) ** 2 +
      (deltaCPrime / sc) ** 2 +
      (deltaHPrime / sh) ** 2 +
      rt * (deltaCPrime / sc) * (deltaHPrime / sh),
  )
}
