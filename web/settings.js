export const presets = [
  "I still owe you.",
  "See, say, ah, oh, you.",
  "Tell me a secret.",
  "Hello, hello, hello?",
]
export const defaults = { pitch: 110, speed: 1, breath: 10, size: 1, vocoder: false }
export const sampleRate = 24000
export const frameRate = 200
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
// where the mouth sits for each vowel, as its first two peaks in hz
export const vowels = [
  ["ee", 290, 2070],
  ["eh", 575, 1600],
  ["ah", 700, 1220],
  ["aw", 585, 870],
  ["oo", 320, 900],
]
