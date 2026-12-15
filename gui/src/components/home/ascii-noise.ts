export const ramp = ' .·:-=+*#%@'
export const cell = { w: 9, h: 15 }

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

interface Axis {
  whole: Int32Array
  part: Float64Array
}

function axis(count: number): Axis {
  return { whole: new Int32Array(count), part: new Float64Array(count) }
}

function sample(into: Axis, count: number, scale: number, offset: number): void {
  for (let i = 0; i < count; i++) {
    const p = i * scale + offset
    const whole = Math.floor(p)
    into.whole[i] = whole
    into.part[i] = smooth(p - whole)
  }
}

class NoiseLayer {
  readonly sx: number
  readonly sy: number
  xs: Axis = axis(0)
  ys: Axis = axis(0)
  lattice = new Float64Array(0)
  x0 = 0
  y0 = 0
  span = 0

  constructor(sx: number, sy: number) {
    this.sx = sx
    this.sy = sy
  }

  prepare(cols: number, rows: number, ox: number, oy: number): void {
    if (this.xs.whole.length < cols) this.xs = axis(cols)
    if (this.ys.whole.length < rows) this.ys = axis(rows)
    sample(this.xs, cols, this.sx, ox)
    sample(this.ys, rows, this.sy, oy)
    this.x0 = this.xs.whole[0]
    this.y0 = this.ys.whole[0]
    this.span = this.xs.whole[cols - 1] - this.x0 + 2
    const height = this.ys.whole[rows - 1] - this.y0 + 2
    if (this.lattice.length < this.span * height)
      this.lattice = new Float64Array(this.span * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < this.span; x++) {
        this.lattice[y * this.span + x] = hash(this.x0 + x, this.y0 + y)
      }
    }
  }

  at(x: number, y: number): number {
    const i = (this.ys.whole[y] - this.y0) * this.span + (this.xs.whole[x] - this.x0)
    const u = this.xs.part[x]
    const v = this.ys.part[y]
    const a = this.lattice[i]
    const b = this.lattice[i + 1]
    const c = this.lattice[i + this.span]
    const d = this.lattice[i + this.span + 1]
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
}

export interface Glyphs {
  count: number
  data: Float32Array
}

export function noiseField(): (cols: number, rows: number, time: number) => Glyphs {
  const broad = new NoiseLayer(0.06, 0.1)
  const fine = new NoiseLayer(0.15, 0.25)
  const glyphs: Glyphs = { count: 0, data: new Float32Array(0) }
  return (cols, rows, time) => {
    glyphs.count = 0
    if (cols <= 0 || rows <= 0) return glyphs
    if (glyphs.data.length < cols * rows * 4) glyphs.data = new Float32Array(cols * rows * 4)
    const t = time / 9000
    broad.prepare(cols, rows, t, 0)
    fine.prepare(cols, rows, -(t * 1.6), t)
    const { data } = glyphs
    let k = 0
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const n = broad.at(x, y) * 0.65 + fine.at(x, y) * 0.35
        const v = Math.max(0, (n - 0.42) / 0.58)
        if (v <= 0) continue
        const glyph = Math.min(ramp.length - 1, Math.floor(v * ramp.length))
        if (glyph === 0) continue
        data[k++] = x
        data[k++] = y
        data[k++] = glyph
        data[k++] = 0.12 + v * 0.38
      }
    }
    glyphs.count = k / 4
    return glyphs
  }
}
