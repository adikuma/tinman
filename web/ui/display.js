import { playing, position, voice } from "../audio/playback.js"
import { bend } from "../engine/score.js"
import { clamp, frameRate, vowels as RING, sampleRate as SR } from "../settings.js"
import { drawChamber } from "./chamber.js"
import { toPad } from "./controls.js"
import { $, pad, roll } from "./elements.js"
import { knot, portrait } from "./portrait.js"

const TAU = Math.PI * 2,
  lerp = (a, b, t) => a + (b - a) * t
const timeLabel = $(".time"),
  hzLabel = $(".hz")
function label(element, value) {
  if (element.textContent !== value) element.textContent = value
}
const mouthContext = $(".mouth canvas").getContext("2d"),
  pitchContext = $(".roll canvas").getContext("2d")
const css = getComputedStyle(document.body),
  col = (s) => css.getPropertyValue(`--${s}`).trim()
const fg = col("fg"),
  sub = col("sub"),
  acc = col("accent"),
  alt = col("alt")

// match the real pixels of the screen so lines stay sharp, then wipe
function fit(c, b) {
  const w = b.clientWidth,
    h = b.clientHeight,
    d = Math.min(2, devicePixelRatio)
  if (c.canvas.width !== Math.round(w * d) || c.canvas.height !== Math.round(h * d)) {
    c.canvas.width = Math.round(w * d)
    c.canvas.height = Math.round(h * d)
  }
  c.setTransform(d, 0, 0, d, 0, 0)
  c.clearRect(0, 0, w, h)
  return [w, h]
}
function stroke(c, x, y, a, b, color, width = 1) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(a, b)
  c.stroke()
}
function dot(c, x, y, size, color) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, size, 0, TAU)
  c.fill()
}

export function equalKeys(segments) {
  return roll.clientWidth < 470 && segments.length <= 10
}
export function radius() {
  return Math.min(pad.clientHeight * 0.365, pad.clientWidth * 0.34)
}
let hasPlayed = false
let previousScore,
  previousPoint,
  wasPlaying = false
let pitchDirty = true
new ResizeObserver(() => {
  pitchDirty = true
}).observe(roll)
document.fonts.ready.then(() => {
  pitchDirty = true
})
// draws both panels for this moment
export function draw({ score, settings, hand, gesture, selectedPoint, message, idle }, time) {
  const { segments = [], begin = 0, duration = 1, peaks = [], nodes = [], lanes } = score ?? {}
  const vocoderEnabled = settings.vocoder
  const t = time / 1000,
    [w, h] = fit(mouthContext, pad)
  if (!w || !h) return
  const cx = w / 2,
    cy = h / 2,
    R = radius()
  let pts,
    at = -1,
    point,
    segment,
    pitch = settings.pitch
  // a vowel is being held, so read the live sound
  if (voice) {
    const ctx = voice.osc.context
    point = toPad(hand.f1, hand.f2)
    voice.seeOut.getFloatTimeDomainData(voice.b)
    voice.seeIn.getFloatTimeDomainData(voice.a)
    let index = 2000
    for (let i = 2000; i < Math.min(3950, 2000 + ctx.sampleRate / pitch); i++)
      if (voice.a[i] < voice.a[index]) index = i
    const samples = voice.b
    const k = knot(samples, index, pitch, ctx.sampleRate)
    if (k.top > 0.021) pts = k.pts.map((p) => p.map((v) => (v / k.top) * 0.94))
    label(hzLabel, `${Math.round(hand.f1)} / ${Math.round(hand.f2)} Hz`)
  } else if (playing && score) {
    at = position()
    const f = clamp(Math.floor(at * frameRate), 0, lanes.f0.length - 1)
    pitch = lanes.f0[f]
    segment = segments.find((s) => s.start <= at && s.end > at)
    if (segment) {
      pts = portrait(score, Math.floor(at * SR), pitch)
      point = toPad(lanes.f1[f], lanes.f2[f])
    }
    label(hzLabel, `${segment?.symbol || ""}   ${Math.round(pitch)} Hz`)
  } else label(hzLabel, "Hold + slide")
  if (playing) hasPlayed = true
  label(
    timeLabel,
    message ||
      (!hasPlayed
        ? "Drag to bend"
        : score
          ? `${segments.length} sounds   ·   ${duration.toFixed(2)} s`
          : "—"),
  )
  if (!idle) return
  mouthContext.canvas.classList.add("shown")
  // nothing is playing, so show the resting shape
  if (!pts?.length) {
    const a = 0.09 + 0.09 * Math.sin(t * 0.9),
      u = 0.5 - 0.5 * Math.cos(Math.PI * a)
    pts = Array.from({ length: 220 }, (_, j) =>
      [0, 1, 2].map((k) =>
        lerp(
          idle[0][Math.floor((j * idle[0].length) / 220)][k],
          idle[1][Math.floor((j * idle[1].length) / 220)][k],
          u,
        ),
      ),
    )
  }

  drawChamber(mouthContext, pts, {
    cx,
    cy,
    radius: R,
    time: t,
    color: vocoderEnabled ? "#ffb458" : alt,
    mouth: point,
  })
  if (voice) {
    mouthContext.beginPath()
    mouthContext.strokeStyle = "#93c5b988"
    mouthContext.lineWidth = 1
    for (const [, a, b] of gesture.slice(-180)) {
      const [x, y] = toPad(a, b)
      mouthContext.lineTo(cx + x * R * 1.13, cy + y * R * 1.06)
    }
    mouthContext.stroke()
  }
  mouthContext.font = `500 14px ${col("font")}`
  mouthContext.textAlign = "center"
  mouthContext.textBaseline = "middle"
  const ink = fg
  for (const [label, f1, f2] of RING) {
    const [x, y] = toPad(f1, f2)
    const X = cx + x * R * 1.13,
      Y = cy + y * R * 1.06
    dot(mouthContext, X, Y, 2.5, vocoderEnabled ? "#ffb458" : alt)
    mouthContext.fillStyle = ink
    mouthContext.lineWidth = 3
    mouthContext.strokeStyle = "#10100f"
    const tx = clamp(X + (x < 0 ? -18 : 18), 12, w - 12)
    mouthContext.strokeText(label, tx, Y)
    mouthContext.fillText(label, tx, Y)
  }
  if (point) dot(mouthContext, cx + point[0] * R * 1.13, cy + point[1] * R * 1.06, 5, acc)
  // the pitch panel only needs drawing when something changed
  if (
    !pitchDirty &&
    !playing &&
    !wasPlaying &&
    score === previousScore &&
    selectedPoint === -1 &&
    previousPoint === -1
  )
    return
  const [W, H] = fit(pitchContext, roll)
  if (!W || H < 35) return
  if (score) pitchContext.canvas.classList.add("shown")
  previousScore = score
  previousPoint = selectedPoint
  wasPlaying = Boolean(playing)
  pitchDirty = false
  const height = H - 31,
    mid = height / 2
  const posX = (x) => x * (W - 14) + 7,
    posY = (y) => mid - (y * height) / 1.6
  const cursor = (at - begin) / duration
  const gap = W > 450 ? 5 : 4

  // the waveform bars, coloured up to the playhead
  for (let i = 0; i < W; i += gap) {
    const v = peaks[Math.floor((i / W) * peaks.length)] || 0,
      bar = Math.max(2, v * height * 0.7)
    pitchContext.fillStyle = i / W < cursor ? (vocoderEnabled ? "#e4a351" : alt) : "#575753"
    pitchContext.fillRect(i, mid - bar / 2, gap - 2, bar)
  }
  if (nodes.length) {
    pitchContext.beginPath()
    pitchContext.strokeStyle = acc
    pitchContext.lineWidth = 2
    for (let i = 0; i <= W; i++) pitchContext.lineTo(posX(i / W), posY(bend(nodes, i / W)))
    pitchContext.stroke()
    nodes.forEach(({ x, y }, i) => {
      const size = i === selectedPoint ? 12 : 9
      pitchContext.fillStyle = i === selectedPoint ? ink : acc
      pitchContext.strokeStyle = "#111110"
      pitchContext.lineWidth = 1.5
      pitchContext.beginPath()
      pitchContext.roundRect(posX(x) - size / 2, posY(y) - size / 2, size, size, 2)
      pitchContext.fill()
      pitchContext.stroke()
    })
  }
  if (cursor >= 0 && cursor <= 1) stroke(pitchContext, W * cursor, 0, W * cursor, height, ink, 1.5)
  pitchContext.font = `500 13px ${col("font")}`
  pitchContext.textAlign = "center"
  const even = equalKeys(segments)
  let prev = -10
  for (const [idx, s] of segments.entries()) {
    let x = (W * (s.start - begin + s.duration / 2)) / duration
    if (even) x = (W * (idx + 0.5)) / segments.length
    if (x - prev < 17 && s !== segment && !even) continue
    if (segments.length <= 10) {
      const a = even ? (W * idx) / segments.length : (W * (s.start - begin)) / duration,
        b = even ? (W * (idx + 1)) / segments.length : (W * (s.end - begin)) / duration
      pitchContext.fillStyle = s === segment ? acc : "#242423"
      pitchContext.beginPath()
      pitchContext.roundRect(a + 1.5, H - 24, Math.max(1, b - a - 3), 24, 3)
      pitchContext.fill()
    }
    pitchContext.fillStyle =
      s === segment ? (segments.length <= 10 ? "#111" : acc) : s.info.kind === "vowel" ? acc : sub
    pitchContext.fillText(s.symbol || s.phone, clamp(x, 10, W - 10), H - 6)
    prev = x
  }
}
