import { clamp, frameRate as FRAME_RATE } from "../settings.js"
import { data, toWords } from "./phonemes.js"

const LEAD = 0.15,
  TAIL = 0.25,
  SLOTS = 3
// lays the sounds on a timeline and decides how long each one lasts
function place(words, speed) {
  const segments = [{ phone: null, start: 0, duration: LEAD }]
  let t = LEAD
  words.forEach((word, index) => {
    const phraseEnd = word.pause > 0 || index === words.length - 1
    const vowels = word.phones.map((p, i) => (p.stress !== null ? i : -1)).filter((i) => i >= 0)
    const lastVowel = vowels.length ? vowels.at(-1) : word.phones.length
    word.start = t
    word.phones.forEach((phone, i) => {
      const [inherent, minimum] = data.sounds[phone.symbol].duration
      let pct
      if (phone.stress !== null) {
        pct = { 1: 1.0, 2: 0.8, 0: 0.55 }[phone.stress]
        if (vowels.length > 1) pct *= 0.85
      } else {
        pct = 0.85
        const near = [word.phones[i - 1], word.phones[i + 1]].filter(Boolean)
        if (near.some((n) => n.stress === null)) pct *= 0.8
      }
      if (phraseEnd && i >= lastVowel) pct *= 1.4
      const seconds = (minimum + (inherent - minimum) * pct) / 1000 / speed
      segments.push({ phone, start: t, duration: seconds, word: index })
      t += seconds
    })
    word.end = t
    if (word.pause) {
      segments.push({ phone: null, start: t, duration: word.pause / speed })
      t += word.pause / speed
    }
  })
  segments.push({ phone: null, start: t, duration: TAIL })
  segments.forEach((s) => {
    s.end = s.start + s.duration
    s.symbol = s.phone ? s.phone.symbol : ""
    s.info = s.phone ? data.sounds[s.symbol] : null
  })
  return segments
}

// looks left or right for the closest vowel
function nearbyVowel(segments, i, step) {
  for (i += step; i >= 0 && i < segments.length && segments[i].phone; i += step)
    if (segments[i].info.kind === "vowel") return segments[i].info
  return null
}

// how much of a stop is silence before the pop
const closure = (info) => (info.kind === "affricate" ? 0.35 : info.voiced ? 0.7 : 0.55)

// where the mouth heads for a stop, which depends on the vowel beside it
function aim(symbol, vowel, which) {
  const info = data.sounds[symbol]
  let [f2, f3] = info.locus
  if (vowel && (symbol === "K" || symbol === "G")) {
    f2 = Math.min(2300, vowel.formants[which][1] + 300)
    return [250, f2, f2 + 400]
  }
  if (vowel) {
    f2 += info.blend * (vowel.formants[which][1] - f2)
    f3 += info.blend * (vowel.formants[which][2] - f3)
  }
  return [250, f2, f3]
}

// the colour of the pop. k and g change with the vowel after them
function burst(segments, i) {
  const { info, symbol } = segments[i],
    vowel = nearbyVowel(segments, i, 1)
  if ((symbol !== "K" && symbol !== "G") || !vowel) return info.burst
  const peak = Math.min(3200, Math.max(1300, 1.1 * vowel.formants[0][1] + 250))
  return {
    bands: [
      [peak, 400, 1.0],
      [peak * 1.5, 700, 0.35],
    ],
    bypass: 0,
  }
}

// where the mouth should be and when. interp fills in the gaps
function mouth(segments, i) {
  const seg = segments[i],
    { info, symbol } = seg,
    d = seg.duration
  const before = nearbyVowel(segments, i, -1),
    after = nearbyVowel(segments, i, 1)
  if (info.kind === "vowel")
    return [
      [seg.start + 0.25 * d, info.formants[0], info.bandwidths],
      [seg.end - 0.25 * d, info.formants[1], info.bandwidths],
    ]
  if (info.kind === "aspirate") {
    const vowel = after || before
    return vowel
      ? [
          [seg.start, vowel.formants[0], vowel.bandwidths],
          [seg.end, vowel.formants[0], vowel.bandwidths],
        ]
      : []
  }
  if (info.kind === "stop" || info.kind === "affricate") {
    const widths = [60, 100, 150]
    return [
      [seg.start, aim(symbol, before, 1), widths],
      [seg.start + closure(info) * d, aim(symbol, after, 0), widths],
    ]
  }
  let target = info.formants[0]
  if (symbol === "NG" && before) {
    const f2 = Math.min(2300, before.formants[1][1] + 300)
    target = [target[0], f2, f2 + 400]
  }
  return [
    [seg.start + 0.3 * d, target, info.bandwidths],
    [seg.end - 0.3 * d, target, info.bandwidths],
  ]
}

// straight lines between points, like np.interp in python
function interp(x, xs, ys) {
  const out = new Float64Array(x.length)
  let k = 0
  for (let i = 0; i < x.length; i++) {
    while (k < xs.length - 1 && xs[k + 1] <= x[i]) k++
    if (x[i] <= xs[0]) out[i] = ys[0]
    else if (k >= xs.length - 1) out[i] = ys.at(-1)
    else out[i] = ys[k] + ((ys[k + 1] - ys[k]) * (x[i] - xs[k])) / (xs[k + 1] - xs[k])
  }
  return out
}

// each value becomes a blend of itself and its two neighbours
function smooth3(a, side, mid) {
  return a.map(
    (v, i) => side * (i ? a[i - 1] : 0) + mid * v + side * (i < a.length - 1 ? a[i + 1] : 0),
  )
}

// rounds halves to even so the timing matches python
function evenRound(x) {
  const f = Math.floor(x),
    d = x - f
  return d > 0.5 || (d === 0.5 && f % 2) ? f + 1 : f
}

// the pitch line. it falls for a statement and rises for a question
function melody(words, segments, times, pitch) {
  const marks = [[0, pitch * 1.08]]
  let phraseStart = null
  for (const word of words) {
    if (phraseStart === null) {
      phraseStart = word.start
      marks.push([word.start, pitch * 1.08])
    }
    if (word.pause > 0 || word === words.at(-1)) {
      if (word.question)
        marks.push([Math.max(phraseStart, word.end - 0.3), pitch * 0.95], [word.end, pitch * 1.35])
      else marks.push([word.end, pitch * 0.82])
      phraseStart = null
    }
  }
  marks.push([times.at(-1), marks.at(-1)[1]])
  const line = interp(
    times,
    marks.map((m) => m[0]),
    marks.map((m) => m[1]),
  )
  let first = true
  for (const seg of segments) {
    if (!seg.phone) {
      first = true
      continue
    }
    if (seg.phone.stress !== 1) continue
    const centre = seg.start + seg.duration * 0.4,
      width = Math.max(0.04, seg.duration * 0.5),
      lift = pitch * (first ? 0.16 : 0.09)
    for (let i = 0; i < line.length; i++)
      line[i] += lift * Math.exp(-(((times[i] - centre) / width) ** 2))
    first = false
  }
  const tau = 2 * Math.PI
  return line.map(
    (v, i) =>
      v * (1 + 0.006 * Math.sin(tau * 5.2 * times[i]) + 0.01 * Math.sin(tau * 0.7 * times[i])),
  )
}

// turns words into a timeline and every automation lane
function build(words, pitch = 110, speed = 1) {
  const segments = place(words, speed),
    n = Math.ceil(segments.at(-1).end * FRAME_RATE) + 1
  const times = Float64Array.from({ length: n }, (_v, i) => i / FRAME_RATE),
    lanes = {}
  for (const name of ["av", "ah", "af", "nasal", "bypass"]) lanes[name] = new Float64Array(n)
  for (let k = 0; k < SLOTS; k++) {
    lanes[`nf${k}`] = new Float64Array(n).fill(1000)
    lanes[`nw${k}`] = new Float64Array(n).fill(500)
    lanes[`ng${k}`] = new Float64Array(n)
  }
  // draws a flat block on one lane between two times
  const put = (lane, t0, t1, value) => {
    const a = evenRound(t0 * FRAME_RATE),
      b = evenRound(t1 * FRAME_RATE)
    if (b > a) lanes[lane].fill(value, a, b)
  }
  const hiss = (t0, t1, spectrum, level) => {
    put("af", t0, t1, level)
    put("bypass", t0, t1, spectrum.bypass)
    for (let k = 0; k < SLOTS; k++) {
      const [freq, width, gain] = spectrum.bands[k] || [1000, 500, 0]
      put(`nf${k}`, t0, t1, freq)
      put(`nw${k}`, t0, t1, width)
      put(`ng${k}`, t0, t1, gain)
    }
  }
  const keys = [],
    breaths = []
  segments.forEach((seg, i) => {
    if (!seg.phone) return
    const { info, start: s, end: e } = seg,
      kind = info.kind
    keys.push(...mouth(segments, i))
    if (kind === "vowel") {
      put("av", s, e, seg.phone.stress ? 1 : 0.75)
      put("ah", s, e, 0.03)
    } else if (kind === "glide" || kind === "nasal") {
      put("av", s, e, info.voice)
      if (kind === "nasal") put("nasal", s, e, 1)
    } else if (kind === "fricative") {
      hiss(s, e, info.noise, info.voiced ? 0.7 : 1)
      if (info.voiced) put("av", s, e, 0.45)
    } else if (kind === "aspirate") put("ah", s, e, 0.6)
    else {
      const release = s + closure(info) * seg.duration,
        pop = Math.min(e, release + info.burst_ms / 1000)
      if (info.voiced) put("av", s, release, 0.12)
      hiss(release, pop, burst(segments, i), 1)
      if (kind === "affricate") {
        hiss(pop, e, info.noise, 1)
        if (info.voiced) put("av", pop, e, 0.3)
      } else if (info.voiced) put("av", pop, e, 0.7)
      else {
        put("ah", pop, e, 0.5)
        breaths.push([i, pop])
      }
    }
  })
  // after p t and k the next vowel starts with breath and no buzz
  for (const [i, pop] of breaths) {
    const next = segments[i + 1]
    if (
      segments[i - 1].symbol === "S" ||
      !next ||
      !next.phone ||
      !["vowel", "glide"].includes(next.info.kind)
    )
      continue
    const until = pop + segments[i].info.breath_ms / 1000
    put("av", pop, until, 0)
    put("ah", pop, until, 0.5)
  }
  keys.sort((a, b) => a[0] - b[0])
  const at = keys.map((k) => k[0])
  for (let j = 0; j < 3; j++) {
    lanes[`f${j + 1}`] = interp(
      times,
      at,
      keys.map((k) => k[1][j]),
    )
    lanes[`b${j + 1}`] = interp(
      times,
      at,
      keys.map((k) => k[2][j]),
    )
  }
  for (const lane of ["av", "ah", "nasal"]) lanes[lane] = smooth3(lanes[lane], 1 / 3, 1 / 3)
  lanes.af = smooth3(lanes.af, 0.25, 0.5)
  lanes.f0 = melody(words, segments, times, pitch)
  return { segments, lanes, frames: n }
}

// the height of the drawn pitch curve at x, easing between points
export function bend(nodes, x) {
  if (!nodes.length) return 0
  const i = nodes.findIndex((n) => n.x >= x)
  if (i < 1) return nodes[i === 0 ? 0 : nodes.length - 1].y
  const a = nodes[i - 1],
    b = nodes[i],
    u = (x - a.x) / (b.x - a.x)
  return a.y + (b.y - a.y) * (u * u * (3 - 2 * u))
}

// puts a drag point on each vowel of the automatic melody
function points(segments, begin, duration, f, pitch) {
  const nodes = [{ x: 0, y: Math.log2(f[Math.floor(begin * FRAME_RATE)] / pitch) }]
  for (const seg of segments) {
    if (seg.info.kind !== "vowel") continue
    const t = seg.start + seg.duration * 0.48
    const x = (t - begin) / duration
    if (x - nodes.at(-1).x > 0.075 && x <= 0.95)
      nodes.push({ x, y: Math.log2(f[Math.floor(t * FRAME_RATE)] / pitch) })
  }
  nodes.push({ x: 1, y: Math.log2(f[Math.floor((begin + duration) * FRAME_RATE) - 1] / pitch) })
  return nodes
}
// builds the score, then applies the curve, size and breath
export function plan(text, { pitch, speed, breath, size }, curve) {
  const words = toWords(text)
  if (!words.length) return null
  const { segments: all, lanes, frames } = build(words, pitch, speed)
  const segments = all.filter((s) => s.phone)
  const begin = segments[0].start,
    end = segments.at(-1).end,
    duration = end - begin
  const nodes = curve ?? points(segments, begin, duration, lanes.f0, pitch)
  for (let i = 0; i < frames; i++) {
    if (curve)
      lanes.f0[i] = pitch * 2 ** bend(nodes, clamp((i / FRAME_RATE - begin) / duration, 0, 1))
    lanes.f1[i] /= size
    lanes.f2[i] /= size
    lanes.f3[i] /= size
    lanes.ah[i] = Math.max(0, lanes.ah[i] + (breath - 10) * 0.006 * lanes.av[i])
  }
  return { segments, lanes, frames, nodes, begin, end, duration }
}
