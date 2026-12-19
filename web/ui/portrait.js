import { sampleRate as SR } from "../settings.js"
// draws the sound against itself a quarter and half a cycle later
export function knot(samples, end, f0, rate, cut = 1800) {
  const period = rate / Math.max(50, f0),
    quarter = Math.max(2, Math.round(period / 4)),
    count = Math.round(period * 2.15),
    pts = [],
    step = Math.max(1, Math.floor(count / 420))
  let top = 0.02
  const wide = Math.max(1, Math.round(rate / cut)),
    soft = (i) => {
      let v = 0
      for (let j = 0; j < wide; j++) v += samples[i + j] || 0
      return v / wide
    }
  for (
    let i = Math.max(0, end - count);
    i < Math.min(samples.length - 2 * quarter - wide, end);
    i += step
  )
    pts.push([soft(i), soft(i + quarter), soft(i + 2 * quarter)])
  let x0 = 1e9,
    x1 = -1e9,
    y0 = 1e9,
    y1 = -1e9
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (pts.length) {
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2
    for (const p of pts) {
      p[0] -= cx
      p[1] -= cy
      p[2] -= cy
    }
    top = Math.max(0.02, (x1 - x0) / 2, (y1 - y0) / 2)
  }
  return { pts, top }
}

// the shape of the voice at one moment, lined up with the buzz
export function portrait(out, at, pitch) {
  const index = out.starts.findLast((i) => i <= at) ?? at
  const k = knot(out.samples, index, pitch, SR, 1600)
  return k.pts.map((p) => p.map((v) => (v / k.top) * 0.94))
}
