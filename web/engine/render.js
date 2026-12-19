import { frameRate, sampleRate as SAMPLE_RATE } from "../settings.js"
import { data } from "./phonemes.js"
import { buzz, chord, notes } from "./source.js"

const HOP = SAMPLE_RATE / frameRate,
  BREATH = 0.25,
  HISS = 0.18
// turns a peak and its width into the three numbers a filter needs
function coefficients(freq, width) {
  const c = -Math.exp((-2 * Math.PI * width) / SAMPLE_RATE),
    b =
      2 * Math.exp((-Math.PI * width) / SAMPLE_RATE) * Math.cos((2 * Math.PI * freq) / SAMPLE_RATE)
  return [1 - b - c, b, c]
}

// one peak of the mouth. z0 and z1 are its memory
class Resonator {
  constructor(peak = false) {
    this.peak = peak
    this.z0 = 0
    this.z1 = 0
  }
  run(x, freq, width) {
    let [a, b, c] = coefficients(freq, width)
    if (this.peak) {
      const w = (2 * Math.PI * freq) / SAMPLE_RATE,
        re = 1 - b * Math.cos(w) - c * Math.cos(2 * w),
        im = b * Math.sin(w) + c * Math.sin(2 * w)
      a = Math.hypot(re, im)
    }
    const y = new Float64Array(x.length)
    for (let i = 0; i < x.length; i++) {
      const v = a * x[i] + this.z0
      this.z0 = b * v + this.z1
      this.z1 = c * v
      y[i] = v
    }
    return y
  }
}

// the opposite, a dip. the nose makes one for m and n
class AntiResonator {
  constructor() {
    this.z0 = 0
    this.z1 = 0
  }
  run(x, freq, width) {
    const [a, b, c] = coefficients(freq, width),
      y = new Float64Array(x.length)
    for (let i = 0; i < x.length; i++) {
      y[i] = x[i] / a + this.z0
      this.z0 = (-b / a) * x[i] + this.z1
      this.z1 = (-c / a) * x[i]
    }
    return y
  }
}

// the same seed always gives the same noise
function noise(n, seed) {
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    out[i] = ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1
  }
  return out
}

// stretches a lane from one value every 5 ms to one per sample
function perSample(lane, n) {
  const out = new Float64Array(n),
    last = lane.length - 1
  for (let i = 0; i < n; i++) {
    const p = i / HOP,
      k = Math.floor(p)
    out[i] = k >= last ? lane[last] : lane[k] + (lane[k + 1] - lane[k]) * (p - k)
  }
  return out
}

// 18 bands from low to high
const BANDS = Array.from({ length: 18 }, (_v, i) => 120 * (7000 / 120) ** (i / 17)),
  WIDTH = 3,
  FOLLOW = 40

// one band of the sound
function band(x, freq) {
  const w = (2 * Math.PI * freq) / SAMPLE_RATE,
    alpha = Math.sin(w) / (2 * WIDTH),
    a0 = 1 + alpha,
    b0 = alpha / a0,
    a1 = (-2 * Math.cos(w)) / a0,
    a2 = (1 - alpha) / a0
  let y = x
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float64Array(y.length)
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] - b0 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = y[i]
      y2 = y1
      y1 = v
      out[i] = v
    }
    y = out
  }
  return y
}

// how loud a band is right now
function follow(x) {
  const k = Math.exp((-2 * Math.PI * FOLLOW) / SAMPLE_RATE),
    out = new Float64Array(x.length)
  let a = 0,
    b = 0
  for (let i = 0; i < x.length; i++) {
    a = (1 - k) * Math.abs(x[i]) + k * a
    b = (1 - k) * a + k * b
    out[i] = b
  }
  return out
}

const loudness = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length) || 1

// make each synth band as loud as the voice band
function vocode(voice, synth) {
  const out = new Float64Array(voice.length)
  for (const freq of BANDS) {
    const v = follow(band(voice, freq)),
      s = band(synth, freq),
      level = follow(s)
    for (let i = 0; i < out.length; i++) out[i] += (s[i] * v[i]) / (level[i] + 1e-4)
  }
  // same loudness as the voice
  const scale = loudness(voice) / loudness(out)
  return out.map((v) => v * scale)
}

// cuts low rumble then sets the level and softens the peaks
function finish(x) {
  const k = Math.tan((Math.PI * 70) / SAMPLE_RATE),
    norm = 1 / (1 + Math.SQRT2 * k + k * k),
    a1 = 2 * (k * k - 1) * norm,
    a2 = (1 - Math.SQRT2 * k + k * k) * norm
  let z0 = 0,
    z1 = 0,
    peak = 0
  const y = new Float64Array(x.length)
  for (let i = 0; i < x.length; i++) {
    const v = norm * x[i] + z0
    z0 = -2 * norm * x[i] - a1 * v + z1
    z1 = norm * x[i] - a2 * v
    y[i] = v
    peak = Math.max(peak, Math.abs(v))
  }
  peak = peak || 1
  return Float32Array.from(y, (v) => (Math.tanh((1.2 * v) / peak) / Math.tanh(1.2)) * 0.9)
}

// plays the score through the sources and the mouth
export function render(score, { vocoder, size }) {
  const { lanes, frames } = score,
    n = frames * HOP,
    fixed = data.sounds.fixed
  const glottis = buzz(perSample(lanes.f0, n)),
    av = perSample(lanes.av, n),
    ah = perSample(lanes.ah, n),
    af = perSample(lanes.af, n)
  const airA = noise(n, 7),
    airB = noise(n, 8)
  const voice = new Float64Array(n),
    hiss = new Float64Array(n),
    out = new Float64Array(n)
  let mouth = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    voice[i] = glottis.out[i] * av[i] + airA[i] * ah[i] * BREATH
    hiss[i] = airB[i] * af[i] * HISS
  }
  const pole = new Resonator(),
    zero = new AntiResonator(),
    cascade = [0, 1, 2, 3, 4].map(() => new Resonator()),
    bands = [0, 1, 2].map(() => new Resonator(true))
  for (let f = 0; f < frames; f++) {
    const a = f * HOP,
      b = a + HOP,
      air = hiss.subarray(a, b)
    // path one. buzz and breath go through the nose and then five peaks in a row
    let x = pole.run(voice.subarray(a, b), fixed.nasal_pole, fixed.nasal_pole_width)
    x = zero.run(
      x,
      fixed.nasal_pole + lanes.nasal[f] * (fixed.nasal_zero - fixed.nasal_pole),
      fixed.nasal_zero_width,
    )
    x = cascade[4].run(x, fixed.f5 / size, fixed.b5)
    x = cascade[3].run(x, fixed.f4 / size, fixed.b4)
    for (const j of [2, 1, 0]) x = cascade[j].run(x, lanes[`f${j + 1}`][f], lanes[`b${j + 1}`][f])
    // path two. hiss skips the mouth and uses its own filters side by side
    for (let i = 0; i < HOP; i++) {
      mouth[a + i] = x[i]
      out[a + i] = air[i] * lanes.bypass[f]
    }
    bands.forEach((band, k) => {
      const y = band.run(air, lanes[`nf${k}`][f], lanes[`nw${k}`][f]),
        gain = lanes[`ng${k}`][f]
      for (let i = 0; i < HOP; i++) out[a + i] += y[i] * gain
    })
  }
  // swap the voice for the synth chord
  if (vocoder) mouth = vocode(mouth, chord(perSample(notes(lanes.f0), n)))
  for (let i = 0; i < n; i++) out[i] += mouth[i]
  return { samples: finish(out), starts: glottis.starts }
}
