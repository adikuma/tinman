import { audio } from "../audio/playback.js"
import { play, playWhenReady, prepare, stop, toggle } from "../session.js"
import { clamp } from "../settings.js"
import { state } from "../state.js"
import { pos, pulse } from "./controls.js"
import { equalKeys } from "./display.js"
import { roll } from "./elements.js"

const KEYS_HEIGHT = 30
let keyIndex = -1

// a finger position as time across and octaves up or down
function rollPoint(e) {
  const [x, y] = pos(e, roll)
  return [x, clamp((0.5 - (y * roll.clientHeight) / (roll.clientHeight - 31)) * 1.6, -0.74, 0.74)]
}

function segmentAt(x) {
  const { segments, duration, begin } = state.score
  const t = begin + x * duration
  return segments.findIndex((s) => s.start <= t && s.end >= t)
}

// which sound key is under the finger
function keyAt(x) {
  const { segments } = state.score
  if (equalKeys(segments)) return Math.min(segments.length - 1, Math.floor(x * segments.length))
  return segmentAt(x)
}

function playKey(index, e, duration) {
  keyIndex = index
  if (index < 0) return
  pulse(e, duration)
  play(state.score.segments[index])
}

// pick up the nearest point or add a new one between two others
function grabPoint(press, y) {
  const { nodes } = state.score
  let i = nodes.findIndex((n) => n.x >= press.x)
  if (i < 1) return 0
  if (press.x - nodes[i - 1].x < 0.03) i--
  else if (nodes[i].x - press.x > 0.03) nodes.splice(i, 0, { x: press.x, y })
  return i
}

// points can not cross their neighbours
function dragPoint(i, x, y) {
  const { nodes } = state.score
  if (i > 0 && i < nodes.length - 1)
    nodes[i].x = clamp(x, nodes[i - 1].x + 0.01, nodes[i + 1].x - 0.01)
  nodes[i].y = y
  state.curve = nodes
}

roll.onpointerdown = (e) => {
  if (!e.isPrimary || !state.score) return
  audio()
  stop()
  roll.setPointerCapture(e.pointerId)
  const [x, y] = rollPoint(e)
  if (pos(e, roll)[1] * roll.clientHeight >= roll.clientHeight - KEYS_HEIGHT) {
    playKey(keyAt(x), e)
    return
  }
  state.selectedPoint = state.score.nodes.findIndex(
    (n) => Math.abs(n.x - x) * roll.clientWidth < 20 && Math.abs(n.y - y) * roll.clientHeight < 38,
  )
  if (state.selectedPoint >= 0) pulse(e)
  state.press = { x, y, wasMoved: false }
}

roll.onpointermove = (e) => {
  if (!state.score || !roll.hasPointerCapture(e.pointerId)) return
  const [x, y] = rollPoint(e)
  if (keyIndex >= 0) {
    const index = keyAt(x)
    if (index >= 0 && index !== keyIndex) playKey(index, e, 8)
    return
  }
  const { press } = state
  if (!press) return
  if (!press.wasMoved && Math.hypot(x - press.x, y - press.y) < 0.014) return
  press.wasMoved = true
  if (state.selectedPoint < 0) {
    pulse(e)
    state.selectedPoint = grabPoint(press, y)
  }
  dragPoint(state.selectedPoint, x, y)
}

roll.onpointerup = () => {
  const { press, score } = state
  if (!press || !score) return
  if (press.wasMoved) playWhenReady()
  else {
    const segment = score.segments[segmentAt(press.x)]
    if (segment) play(segment)
  }
}
roll.onlostpointercapture = () => {
  state.press = null
  state.selectedPoint = -1
  keyIndex = -1
}
roll.onpointercancel = () => {
  stop()
  prepare()
}
roll.onclick = (e) => {
  if (!e.detail) toggle()
}
