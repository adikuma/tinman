import { audio, holdVowel, updateVoice, voice } from "../audio/playback.js"
import { stop } from "../session.js"
import { vowels } from "../settings.js"
import { state } from "../state.js"
import { fromPad, pos, pulse, toPad } from "./controls.js"
import { radius } from "./display.js"
import { input, pad } from "./elements.js"

const { hand, settings } = state
const keys = ["a", "s", "d", "f", "g"]
let held = ""

export const shape = () => updateVoice(settings, hand)
export const hold = () => holdVowel(settings, hand)

// plays a recorded slide again and again while loop is on
export function replayGesture() {
  if (!state.gestureDuration || !voice) return
  const elapsed = (audio().currentTime - state.gestureStart) % state.gestureDuration
  const [, f1, f2] = state.gesture.findLast((k) => k[0] <= elapsed) || state.gesture[0]
  Object.assign(hand, { f1, f2 })
  shape()
}

// turns a finger position into two mouth peaks
function move(e) {
  const [x, y] = pos(e, pad)
  ;[hand.f1, hand.f2] = fromPad(
    ((x - 0.5) * pad.clientWidth) / (radius() * 1.13),
    ((y - 0.5) * pad.clientHeight) / (radius() * 1.06),
  )
  if (state.gesture.length < 2400)
    state.gesture.push([audio().currentTime - state.gestureStart, hand.f1, hand.f2])
  shape()
}

pad.onpointerdown = (e) => {
  if (!e.isPrimary) return
  audio()
  stop()
  pad.setPointerCapture(e.pointerId)
  pulse(e)
  state.gesture = []
  state.gestureStart = audio().currentTime
  move(e)
  hold()
}
pad.onpointermove = (e) => {
  if (pad.hasPointerCapture(e.pointerId)) move(e)
}
// with loop on, keep the slide and repeat it
pad.onpointerup = () => {
  if (state.loop && voice && state.gesture.length) {
    state.gestureDuration = Math.max(0.25, audio().currentTime - state.gestureStart)
    state.gestureStart = audio().currentTime
  } else stop()
}
pad.onpointercancel = stop
pad.onblur = () => {
  if (voice && !state.gestureDuration) stop()
}

pad.onkeydown = (e) => {
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault()
    if (!e.repeat) {
      stop()
      state.gesture = []
      hold()
    }
  }
  if (e.key.startsWith("Arrow")) {
    e.preventDefault()
    const [x, y] = toPad(hand.f1, hand.f2)
    ;[hand.f1, hand.f2] = fromPad(
      x + 0.13 * ((e.key === "ArrowRight") - (e.key === "ArrowLeft")),
      y + 0.13 * ((e.key === "ArrowDown") - (e.key === "ArrowUp")),
    )
    shape()
  }
}
pad.onkeyup = (e) => {
  if ([" ", "Enter"].includes(e.key)) stop()
}

// hold a s d f or g to sing a vowel
window.addEventListener("keydown", (e) => {
  if (e.target === input || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
  const i = keys.indexOf(e.key.toLowerCase())
  if (i < 0) return
  const [, f1, f2] = vowels[i]
  held = keys[i]
  stop()
  state.gesture = []
  Object.assign(hand, { f1, f2 })
  hold()
})
window.addEventListener("keyup", (e) => {
  if (held === e.key.toLowerCase()) {
    held = ""
    if (voice && !state.gestureDuration) stop()
  }
})
