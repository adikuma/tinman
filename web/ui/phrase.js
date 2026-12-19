import { phraseError } from "../engine/phonemes.js"
import { notify, play, prepare, stop } from "../session.js"
import { presets } from "../settings.js"
import { state } from "../state.js"
import { $, input } from "./elements.js"

let presetIndex = 0

// a new phrase means a fresh start for everything drawn from the old one
function changePhrase(text, index = -1) {
  stop()
  presetIndex = index
  Object.assign(state, {
    text,
    score: null,
    curve: null,
    press: null,
    selectedPoint: -1,
    message: "",
  })
  prepare(index < 0 ? 120 : 0)
}

// moves through the presets and wraps around at the ends
export function choose(i) {
  input.blur()
  const index = (i + presets.length) % presets.length
  input.value = presets[index]
  changePhrase(input.value, index)
}

// if the new text is not allowed, put the old text back and say why
function edit() {
  const error = phraseError(input.value)
  if (error) {
    const caret = Math.max(0, input.selectionStart - (input.value.length - state.text.length))
    input.value = state.text
    input.setSelectionRange(caret, caret)
    notify(error)
    return
  }
  if (input.value !== state.text) changePhrase(input.value)
}

input.onpaste = (e) => {
  if (!e.clipboardData) return
  e.preventDefault()
  const text = e.clipboardData.getData("text/plain").replace(/\s+/g, " ").trim()
  const next =
    input.value.slice(0, input.selectionStart) + text + input.value.slice(input.selectionEnd)
  const error = phraseError(next)
  if (error) return notify(error)
  input.setRangeText(text, input.selectionStart, input.selectionEnd, "end")
  edit()
}
input.onfocus = () => {
  if (presetIndex >= 0) input.select()
}
input.onblur = () => {
  state.text = input.value = state.text.trimEnd()
  input.scrollLeft = 0
}
input.onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing) {
    input.blur()
    play()
  }
}
input.oninput = (e) => {
  if (!e.isComposing) edit()
}
input.oncompositionend = edit

$(".next").onclick = () => choose(presetIndex + 1)
$(".prev").onclick = () => choose(presetIndex < 0 ? -1 : presetIndex - 1)
