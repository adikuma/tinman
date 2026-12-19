import { buzz, chordCycle } from "../engine/source.js"
import { sampleRate as SR } from "../settings.js"

let ctx, master
const buffers = new WeakMap()
export let voice, playing
// opens the sound system. browsers keep it muted until someone taps
export function audio() {
  ctx ??= new AudioContext({ latencyHint: "interactive" })
  if (ctx.state !== "running") ctx.resume()
  if (!master) {
    master = ctx.createGain()
    master.gain.value = 0.76
    master.connect(ctx.destination)
  }
  return ctx
}
export function stopPlayback() {
  if (playing) {
    const { src, vol } = playing
    src.onended = null
    vol.gain.cancelScheduledValues(ctx.currentTime)
    vol.gain.setTargetAtTime(0, ctx.currentTime, 0.005)
    src.stop(ctx.currentTime + 0.03)
    playing = null
  }
  if (voice) {
    voice.out.gain.setTargetAtTime(0, ctx.currentTime, 0.012)
    for (const node of [voice.osc, voice.hiss, voice.wobble]) node.stop(ctx.currentTime + 0.07)
    voice = null
  }
}
// where we are in the phrase according to the audio clock
export function position() {
  if (!playing) return -1
  const { start, from, until, src } = playing
  const elapsed = Math.max(0, ctx.currentTime - start)
  return from + (src.loop ? elapsed % (until - from) : elapsed)
}
// wraps the samples in a buffer and plays them with a short fade
export function playPhrase(score, loop, segment, offset = 0) {
  audio()
  stopPlayback()
  const { samples, begin, end } = score
  let buffer = buffers.get(samples)
  if (!buffer) {
    buffer = ctx.createBuffer(1, samples.length, SR)
    buffer.copyToChannel(samples, 0)
    buffers.set(samples, buffer)
  }
  const src = ctx.createBufferSource(),
    vol = ctx.createGain()
  src.buffer = buffer
  src.connect(vol).connect(master)
  const from = segment ? segment.start - 0.01 : begin - 0.03
  const until = segment ? segment.end + 0.015 : end + 0.19
  const start = ctx.currentTime
  src.loopStart = from
  src.loopEnd = until
  src.loop = loop && !segment
  const seek = Math.min(until - 0.015, from + offset)
  vol.gain.setValueAtTime(0, start)
  vol.gain.linearRampToValueAtTime(1, start + 0.005)
  if (segment) {
    vol.gain.setValueAtTime(1, start + until - seek - 0.008)
    vol.gain.linearRampToValueAtTime(0, start + until - seek)
    src.start(start, seek, until - seek)
  } else src.start(start, seek)
  playing = { start: start - (seek - from), from, until, src, vol, segment }
  src.onended = () => {
    playing = null
  }
}
// a held vowel is live. one tiny buzz on repeat through the browsers own filters
export function holdVowel(settings, hand) {
  stopPlayback()
  const c = audio()
  const size = Math.round(SR / 110),
    cycle = settings.vocoder
      ? chordCycle(size)
      : buzz(new Float64Array(size * 3).fill(SR / size)).out.slice(size * 2),
    buffer = c.createBuffer(1, cycle.length, SR)
  buffer.copyToChannel(Float32Array.from(cycle), 0)
  const osc = c.createBufferSource(),
    drive = c.createGain(),
    seeIn = c.createAnalyser(),
    seeOut = c.createAnalyser(),
    bend = c.createWaveShaper(),
    out = c.createGain(),
    wobble = c.createOscillator(),
    depth = c.createGain()
  osc.buffer = buffer
  osc.loop = true
  seeIn.fftSize = seeOut.fftSize = 4096
  drive.gain.value = 0.16
  out.gain.value = 0
  bend.curve = Float32Array.from({ length: 1025 }, (_v, i) => Math.tanh((i / 512 - 1) * 1.6) * 0.8)
  wobble.frequency.value = 5.2
  depth.gain.value = 0.006
  wobble.connect(depth)
  depth.connect(osc.playbackRate)
  wobble.start()
  const tubes = [3750, 3300, 2500, 1400, 520].map((f, i) => {
    const t = c.createBiquadFilter()
    t.type = "lowpass"
    t.frequency.value = f
    t.Q.value = 20 * Math.log10(f / [300, 250, 150, 90, 75][i])
    return t
  })
  osc.connect(seeIn)
  osc.connect(drive)
  tubes.reduce((source, filter) => source.connect(filter), drive).connect(bend)
  bend.connect(seeOut)
  bend.connect(out)
  out.connect(master)
  osc.start()
  const hiss = c.createBufferSource(),
    air = c.createGain(),
    wind = c.createBuffer(1, SR, SR)
  wind.getChannelData(0).set(Float32Array.from({ length: SR }, () => Math.random() * 2 - 1))
  hiss.buffer = wind
  hiss.loop = true
  air.gain.value = 0
  hiss.connect(air)
  air.connect(drive)
  hiss.start()
  voice = {
    hiss,
    wobble,
    air,
    osc,
    size,
    tubes,
    out,
    seeIn,
    seeOut,
    a: new Float32Array(4096),
    b: new Float32Array(4096),
  }
  voice.out.gain.setTargetAtTime(0.75, c.currentTime, 0.02)
  updateVoice(settings, hand)
}
// glide each filter to where the mouth is now
export function updateVoice(settings, hand) {
  if (!voice) return
  voice.air.gain.setTargetAtTime(settings.breath * 0.001, ctx.currentTime, 0.02)
  const t = ctx.currentTime,
    at = [3750, 3300, Math.max(2400, hand.f2 + 450), hand.f2, hand.f1],
    width = [300, 250, 150, 90, 75]
  voice.tubes.forEach((tube, i) => {
    tube.frequency.setTargetAtTime(at[i] / settings.size, t, 0.02)
    tube.Q.setTargetAtTime(20 * Math.log10(at[i] / settings.size / width[i]), t, 0.02)
  })
  // the vocoder plays the nearest note
  const pitch = settings.vocoder
    ? 440 * 2 ** (Math.round(12 * Math.log2(settings.pitch / 440)) / 12)
    : settings.pitch
  voice.osc.playbackRate.setTargetAtTime((pitch * voice.size) / SR, t, 0.02)
}
