import { sampleRate as SAMPLE_RATE } from "../settings.js"

// a clean saw wave
function saw(p, d) {
  let s = 2 * p - 1
  if (p < d) {
    const t = p / d
    s -= 2 * t - t * t - 1
  }
  if (p > 1 - d) {
    const t = (p - 1) / d
    s -= t * t + 2 * t + 1
  }
  return s
}

// snap the melody to notes
export function notes(f0) {
  const out = new Float64Array(f0.length)
  let held = null
  for (let i = 0; i < f0.length; i++) {
    const m = 69 + 12 * Math.log2(f0[i] / 440)
    if (held === null || Math.abs(m - held) > 0.7) held = Math.floor(m + 0.5)
    out[i] = 440 * 2 ** ((held - 69) / 12)
  }
  return out
}

// the synth chord. root fifth and octave
export function chord(f0) {
  const voices = []
  for (const [ratio, level] of [
    [1, 0.5],
    [2 ** (7 / 12), 0.35],
    [2, 0.3],
  ])
    for (const cents of [-7, 7])
      voices.push({ ratio: ratio * 2 ** (cents / 1200), level, phase: 0 })
  const out = new Float64Array(f0.length)
  for (let i = 0; i < f0.length; i++) {
    let v = 0
    for (const voice of voices) {
      const step = (f0[i] * voice.ratio) / SAMPLE_RATE
      voice.phase = (voice.phase + step) % 1
      v += voice.level * saw(voice.phase, step)
    }
    out[i] = v
  }
  return out
}

// a short loop of the chord for the held vowel
export function chordCycle(size) {
  return Float64Array.from({ length: size * 2 }, (_v, i) => {
    const p = i / size
    return (
      0.5 * (2 * (p % 1) - 1) + 0.35 * (2 * ((p * 1.5) % 1) - 1) + 0.3 * (2 * ((p * 2) % 1) - 1)
    )
  })
}

// the vocal folds. starts remembers where each cycle begins
export function buzz(f0) {
  const out = new Float64Array(f0.length),
    starts = []
  let phase = 0,
    y = 0
  for (let i = 0; i < f0.length; i++) {
    phase += f0[i] / SAMPLE_RATE
    if (phase >= 1) {
      phase -= 1
      starts.push(i)
    }
    const x = phase / 0.6
    y = 0.75 * (phase < 0.6 ? 2 * x - 3 * x * x : 0) + 0.25 * y
    out[i] = y
  }
  return { out, starts }
}
