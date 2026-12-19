import { defaults, sampleRate } from "../settings.js"
import { portrait } from "../ui/portrait.js"
import { data, tokens } from "./phonemes.js"
import { render } from "./render.js"
import { plan } from "./score.js"

// downloads one data file
async function load(name) {
  const response = await fetch(`../data/${name}.json`)
  if (!response.ok) throw new Error(name)
  return response.json()
}
// the shape shown before anything plays
function idleShape(vocoder) {
  const settings = { ...defaults, speed: 0.6, vocoder }
  const score = plan("say, oh, low", settings)
  const audio = render(score, settings)
  return score.segments
    .filter((s) => s.info.kind === "vowel")
    .slice(0, 2)
    .map((s) => portrait(audio, (s.start + s.duration * 0.6) * sampleRate, settings.pitch))
}
// the whole engine. plan the score, render it and measure the bars
function synthesize({ text, settings, curve }) {
  const score = plan(text, settings, curve)
  if (!score) return null
  const { begin, duration, lanes } = score
  const audio = render(score, settings)
  const peaks = new Float32Array(320)
  for (let i = 0; i < peaks.length; i++) {
    const start = Math.floor((begin + (i * duration) / peaks.length) * sampleRate)
    for (let j = start; j < start + (duration * sampleRate) / peaks.length; j++)
      peaks[i] = Math.max(peaks[i], Math.abs(audio.samples[j]))
  }
  return { ...score, ...audio, peaks, lanes: { f0: lanes.f0, f1: lanes.f1, f2: lanes.f2 } }
}
// fetch the basics together, then draw the resting shape
const ready = Promise.all([load("sounds"), load("spelling"), load("presets")]).then(
  ([sounds, spelling, dictionary]) => {
    Object.assign(data, { sounds, spelling, dictionary })
    self.postMessage({ idle: [idleShape(false), idleShape(true)] })
  },
)
const dictionaries = new Map()
// fetch the words for one letter and never ask twice
function loadLetter(letter) {
  if (!dictionaries.has(letter)) {
    const request = load(letter)
      .then((words) => {
        Object.assign(data.dictionary, words)
      })
      .catch(() => {
        dictionaries.delete(letter)
      })
    dictionaries.set(letter, request)
  }
  return dictionaries.get(letter)
}
let latest
// a request arrived from the page
self.onmessage = async ({ data: request }) => {
  const { id, text } = request
  latest = id
  try {
    await ready
    const words = tokens(text).filter((token) => /^[a-z]/.test(token))
    const missing = words.filter((word) => !Object.hasOwn(data.dictionary, word))
    await Promise.all(missing.map((word) => loadLetter(word[0])))
    if (id !== latest) return
    const result = synthesize(request)
    self.postMessage({ id, result }, result ? [result.samples.buffer] : [])
  } catch (error) {
    console.error(error)
    self.postMessage({ id, error: true })
  }
}
