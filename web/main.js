import { playing, voice } from "./audio/playback.js"
import { prepare, running, stop, toggle } from "./session.js"
import { defaults } from "./settings.js"
import { state } from "./state.js"
import { knobs } from "./ui/controls.js"
import { draw } from "./ui/display.js"
import { $, mode } from "./ui/elements.js"
import { hold, replayGesture, shape } from "./ui/mouth.js"
import { choose } from "./ui/phrase.js"
import "./ui/pitch.js"

const { settings } = state
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
let lastChange = 0,
  lastFrame = 0,
  showingStop = false

// when a knob turns, update the live vowel and ask for a new render
const resetKnobs = knobs(settings, () => {
  shape()
  const now = performance.now()
  const live = playing && now - lastChange > 70
  if (live) lastChange = now
  prepare(live ? 0 : 35)
})

function showMode() {
  mode.setAttribute("aria-checked", String(settings.vocoder))
  document.body.classList.toggle("synth", settings.vocoder)
}

function setLoop(on) {
  state.loop = on
  $(".loop").setAttribute("aria-pressed", String(on))
}

$(".play").onclick = toggle
$(".loop").onclick = () => {
  setLoop(!state.loop)
  if (state.gestureDuration) stop()
  if (playing && !playing.segment) playing.src.loop = state.loop
}
mode.onclick = () => {
  settings.vocoder = !settings.vocoder
  showMode()
  if (voice) hold()
  prepare()
}
$(".reset").onclick = () => {
  stop()
  Object.assign(settings, defaults)
  showMode()
  resetKnobs()
  state.curve = null
  setLoop(false)
  prepare()
}
window.addEventListener("blur", stop)

// swap the icon only when it actually changes
function showPlayButton() {
  if (showingStop === running()) return
  showingStop = running()
  $(".play path").setAttribute("d", showingStop ? "M2 2H14V14H2Z" : "M3 1L15 8L3 15Z")
  $(".play").ariaLabel = showingStop ? "Stop" : "Play sentence"
}

// runs before every screen refresh. slower when nothing is happening
function frame(now) {
  requestAnimationFrame(frame)
  const wait = running() || state.press ? 15 : 50
  if (now - lastFrame < wait) return
  lastFrame = now
  showPlayButton()
  replayGesture()
  draw({ ...state, idle: state.idle?.[Number(settings.vocoder)] }, reduced.matches ? 0 : now)
}

choose(0)
requestAnimationFrame(frame)
// everything is built, so show it all at once
requestAnimationFrame(() => document.body.classList.add("ready"))
