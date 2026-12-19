import { clamp, defaults } from "../settings.js"

let lastPulse = -Infinity

// a tiny vibration on phones
export function pulse(event, duration = 14) {
  if (event?.pointerType !== "touch" || !navigator.vibrate) return
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const now = performance.now()
  if (now - lastPulse < 55) return
  lastPulse = now
  navigator.vibrate(duration)
}

// lowest, highest, step and unit for each knob
const dims = {
  pitch: [60, 260, 1, " Hz"],
  speed: [0.5, 2, 0.01, "×"],
  breath: [0, 100, 1, "%"],
  size: [0.7, 1.45, 0.01, "×"],
}

export function knobs(settings, onChange) {
  const bank = document.querySelector(".bank")
  const mode = bank.querySelector(".mode")
  function makeKnob(key) {
    const [min, max, step, unit] = dims[key]
    const dial = document.createElement("div")
    dial.className = "dial"
    const label = key[0].toUpperCase() + key.slice(1)
    const arc = "M17.47 82.53 A46 46 0 1 1 82.53 82.53"
    dial.innerHTML = `
      <svg viewBox="0 0 100 100" aria-hidden="true" fill="none">
        <path d="${arc}" stroke="var(--line)"/>
        <path d="${arc}" stroke="var(--accent)" pathLength="100"/>
        <circle cx="50" cy="50" r="38" fill="#f7f5de"/>
        <rect class="needle" x="46" width="8" height="18" rx="1" fill="#f7f5de"/>
      </svg>
      <span>${label}</span><output></output>
      <input aria-label="${key}" type="range" min="${min}" max="${max}" step="${step}">
    `
    if (key === "pitch" || key === "speed") mode.before(dial)
    else bank.append(dial)
    const paths = dial.querySelectorAll("path"),
      range = dial.querySelector("input"),
      out = dial.querySelector("output")
    const say = {
      pitch: "Pitch · how high the voice sounds",
      speed: "Speed · how fast the words pass",
      size: "Size · a longer mouth lowers resonances",
      breath: "Breath · air mixed into the buzz",
    }
    range.setAttribute("aria-description", say[key])
    function update() {
      const f = (settings[key] - min) / (max - min)
      paths[1].setAttribute("stroke-dasharray", `${100 * f} 100`)
      dial.querySelector(".needle").setAttribute("transform", `rotate(${270 * f - 135} 50 50)`)
      range.value = settings[key]
      out.textContent = settings[key].toFixed(step === 1 ? 0 : 2) + unit
    }
    let down, lastTap
    const detent = (value) => Math.round(((value - min) / (max - min)) * 20)
    // snap to a step, stay in range and tell the owner
    function change(v, event) {
      const previous = settings[key]
      settings[key] = +clamp(Math.round(v / step) * step, min, max).toFixed(2)
      if (previous === settings[key]) return
      if (settings[key] === min || settings[key] === max) pulse(event)
      else if (detent(previous) !== detent(settings[key])) pulse(event, 8)

      update()

      onChange()
    }
    // remember where the drag began. capture keeps it going outside the knob
    dial.onpointerdown = (e) => {
      if (!e.isPrimary) return
      dial.setPointerCapture(e.pointerId)
      down = [e.clientX, e.clientY, settings[key]]
    }
    dial.onpointermove = (e) => {
      if (down && dial.hasPointerCapture(e.pointerId))
        change(
          down[2] +
            ((down[1] - e.clientY + e.clientX - down[0]) * (max - min)) / (e.shiftKey ? 900 : 175),
          e,
        )
    }
    dial.onlostpointercapture = () => {
      down = null
    }
    // two quick taps put the knob back
    dial.onpointerup = (e) => {
      if (!down || e.pointerType !== "touch") return
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) {
        lastTap = undefined
        return
      }
      if (lastTap && e.timeStamp - lastTap < 320) {
        change(defaults[key], e)
        lastTap = undefined
      } else lastTap = e.timeStamp
    }
    dial.ondblclick = () => change(defaults[key])
    range.oninput = () => change(+range.value)

    update()
    return update
  }
  const redraw = Object.keys(dims).map(makeKnob)
  return () =>
    redraw.forEach((update) => {
      update()
    })
}
// where a finger is inside a box, from 0 to 1
export function pos(e, b) {
  const rect = b.getBoundingClientRect()
  return [
    clamp((e.clientX - rect.left) / rect.width, 0, 1),
    clamp((e.clientY - rect.top) / rect.height, 0, 1),
  ]
}

// mouth peaks to a place on the pad and back again
export const toPad = (f1, f2) => [
  clamp((Math.log(2200 / f2) / Math.log(2200 / 800)) * 2 - 1, -1, 1),
  clamp(((f1 - 250) / 510) * 2 - 1, -1, 1),
]
export const fromPad = (x, y) => [
  250 + ((clamp(y, -1, 1) + 1) / 2) * 510,
  2200 * (800 / 2200) ** ((clamp(x, -1, 1) + 1) / 2),
]
