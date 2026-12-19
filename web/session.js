import { audio, playing, playPhrase, position, stopPlayback, voice } from "./audio/playback.js"
import { state } from "./state.js"
import { input } from "./ui/elements.js"

// the worker makes the sound so the page never freezes
const worker = new Worker("./engine/worker.js", { type: "module" })
let revision = 0,
  pending = false,
  autoplay = false,
  timer,
  messageTimer

export const running = () => !!(playing || voice || autoplay)

// shows a short message for a couple of seconds
export function notify(text) {
  clearTimeout(messageTimer)
  state.message = text
  messageTimer = setTimeout(() => {
    state.message = ""
  }, 2200)
}

export function stop() {
  stopPlayback()
  state.gestureDuration = 0
  autoplay = false
}

// asks the worker for a new render. the number tells us which answer is newest
export function prepare(delay = 0) {
  clearTimeout(timer)
  pending = true
  const id = ++revision
  timer = setTimeout(() => {
    const { text, settings, curve } = state
    worker.postMessage({ id, text: text.trim(), settings, curve })
  }, delay)
}

// plays the phrase, or one sound when given a segment
export function play(segment) {
  audio()
  stop()
  if (pending && !segment) {
    playWhenReady()
    return
  }
  if (state.score) playPhrase(state.score, state.loop, segment)
  else {
    input.focus()
    notify("Type a word to begin")
  }
}

// render first and play as soon as it arrives
export function playWhenReady() {
  autoplay = true
  prepare()
}

export function toggle() {
  if (running()) stop()
  else play()
}

function failed() {
  pending = false
  stop()
  notify("Voice unavailable · Reload")
}

// a new render arrived. if one was playing, carry on from the same spot
function receive(score) {
  const previous = state.score
  pending = false
  state.score = score
  if (state.press?.wasMoved && score) score.nodes = state.curve
  if (autoplay) play()
  else if (playing && !playing.segment && score && previous) {
    const progress = (position() - previous.begin) / previous.duration
    playPhrase(score, state.loop, null, Math.max(0, progress * score.duration + 0.03))
  }
}

worker.onerror = failed
worker.onmessage = ({ data }) => {
  if (data.idle) {
    state.idle = data.idle
    return
  }
  // an older answer that came back late
  if (data.id !== revision) return
  if (data.error) {
    state.score = null
    failed()
    return
  }
  receive(data.result)
}
