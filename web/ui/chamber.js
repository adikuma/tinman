import { clamp } from "../settings.js"
import { pad } from "./elements.js"

// the 3d room around the voice
const SIDES = [-1, 1]
let dragStart = 0,
  drift = 0

// the room leans a little as you drag
pad.addEventListener("pointerdown", (e) => {
  if (e.isPrimary) dragStart = e.clientX
})
pad.addEventListener("pointermove", (e) => {
  if (e.isPrimary && pad.hasPointerCapture(e.pointerId))
    drift = clamp((e.clientX - dragStart) / pad.clientWidth, -0.65, 0.65)
})
pad.addEventListener("lostpointercapture", () => {
  drift = 0
})

function line(c, from, to, color, width = 1) {
  c.beginPath()
  c.moveTo(...from)
  c.lineTo(...to)
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
}

function path(c, points, color, width = 1) {
  c.beginPath()
  for (const [x, y] of points) c.lineTo(x, y)
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
}

function drawFloor(c, corner, height, color) {
  const shade = c.createLinearGradient(0, height * 0.36, 0, height)
  shade.addColorStop(0, "#10100f")
  shade.addColorStop(1, `${color}0c`)
  c.beginPath()
  for (const [x, z] of [
    [-1, 0],
    [-1, 1],
    [1, 1],
    [1, 0],
  ])
    c.lineTo(...corner(x, 1, z))
  c.fillStyle = shade
  c.fill()
}

function drawGrid(c, corner) {
  for (let k = 1; k < 8; k++) {
    const u = k / 8,
      z = u / (0.52 + 0.48 * u),
      x = u * 2 - 1
    line(c, corner(x, 1, 0), corner(x, 1, 1), "#41413b", 0.8)
    line(c, corner(-1, 1, z), corner(1, 1, z), "#41413b", 0.8)
    if (k % 2) continue
    for (const side of SIDES) {
      line(c, corner(side, -1, z), corner(side, 1, z), "#2c2c28", 0.7)
      line(c, corner(side, x, 0), corner(side, x, 1), "#30302c", 0.7)
    }
  }
}

function drawFrame(c, corner, color) {
  for (const a of SIDES) {
    for (const z of [0, 1]) {
      const ink = z ? "#444640" : "#62645b"
      line(c, corner(-1, a, z), corner(1, a, z), ink, 0.85)
      line(c, corner(a, -1, z), corner(a, 1, z), ink, 0.85)
    }
    for (const b of SIDES) {
      line(c, corner(a, b, 0), corner(a, b, 1), "#585951", 0.85)
      for (const z of [0, 1]) {
        const [x, y] = corner(a, b, z),
          ink = z ? "#818278" : color
        line(c, [x - a * 6, y], [x, y], ink, 1.5)
        line(c, [x, y - b * 6], [x, y], ink, 1.5)
      }
    }
  }
}

// the shape is drawn twice for depth, with a shadow on the floor
function drawVoice(c, points, width, height, radius, sway, color) {
  const back = points.map(([x, y, z]) => [
    (x * 0.79 + z * 0.12 + sway * 0.18) * radius,
    (-y * 0.77 - z * 0.13) * radius,
  ])
  const front = points.map(([x, y, z]) => [
    (x * 0.76 + z * 0.19 + sway * 0.18) * radius,
    (-y * 0.75 - z * 0.065) * radius,
  ])
  const shadow = back.map(([x, y]) => [x * 0.91 + width * 0.045, height * 0.68 + y * 0.21])
  path(c, shadow, `${color}57`)
  c.setLineDash([2, 4])
  for (const part of [0, 0.2, 0.42, 0.62, 0.79]) {
    const i = Math.floor(part * back.length)
    line(c, back[i], shadow[i], `${color}78`)
  }
  c.setLineDash([])
  path(c, back, color, 2.5)
  path(c, front, "#f8f5dc", 1.7)
}

export function drawChamber(c, points, { cx, cy, radius, time, color, mouth }) {
  const width = Math.min(cx - 5, cy * 1.44),
    height = Math.min(cy - 6, cx * 1.04)
  // places a point in the room on the flat screen. things further back get smaller
  const corner = (x, y, z) => [
    width * (x * (1 - 0.47 * z) + z * (0.08 - 0.085 * drift)),
    height * (y * (1 - 0.48 * z) - z * 0.14),
  ]
  const sway = mouth?.[0] ?? Math.sin(time * 0.75) * 0.3
  c.save()
  c.translate(cx, cy)
  c.lineJoin = "round"
  c.lineCap = "round"
  drawFloor(c, corner, height, color)
  drawGrid(c, corner)
  drawFrame(c, corner, color)
  drawVoice(c, points, width, height, radius, sway, color)
  c.restore()
}
