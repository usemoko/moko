import { cell, ramp } from './ascii-noise'
import type { Glyphs } from './ascii-noise'

const font = '12px ui-monospace, SFMono-Regular, Menlo, monospace'
const pad = 3
const slot = { w: cell.w + pad * 2, h: cell.h + pad * 2 }

export interface GlyphRenderer {
  animated: boolean
  resize: (width: number, height: number, dpr: number) => void
  setColor: (color: string) => void
  draw: (glyphs: Glyphs) => void
  dispose: () => void
}

function canvasRenderer(canvas: HTMLCanvasElement): GlyphRenderer | undefined {
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  let color = ''
  let width = 0
  let height = 0
  return {
    animated: true,
    resize: (w, h, dpr) => {
      width = w
      height = h
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    },
    setColor: (value) => {
      color = value
    },
    draw: ({ count, data }) => {
      ctx.clearRect(0, 0, width, height)
      ctx.font = font
      ctx.textBaseline = 'top'
      ctx.fillStyle = color
      for (let i = 0; i < count * 4; i += 4) {
        ctx.globalAlpha = data[i + 3]
        ctx.fillText(ramp[data[i + 2]], data[i] * cell.w, data[i + 1] * cell.h)
      }
      ctx.globalAlpha = 1
    },
    dispose: () => {},
  }
}

const vertexShader = `#version 300 es
in vec2 corner;
in vec4 glyph;
uniform vec2 view;
uniform vec2 pitch;
uniform vec2 slot;
uniform float inset;
uniform float glyphs;
out vec2 uv;
out float alpha;
void main() {
  vec2 origin = floor(glyph.xy * pitch - inset + 0.5);
  vec2 p = origin + corner * slot;
  uv = vec2((glyph.z - 1.0 + corner.x) / glyphs, corner.y);
  alpha = glyph.w;
  gl_Position = vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0);
}`

const fragmentShader = `#version 300 es
precision highp float;
in vec2 uv;
in float alpha;
uniform sampler2D atlas;
out vec4 color;
void main() {
  color = texture(atlas, uv) * alpha;
}`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
}

function glyphAtlas(color: string, dpr: number): HTMLCanvasElement {
  const atlas = document.createElement('canvas')
  const w = Math.ceil(slot.w * dpr)
  atlas.width = w * (ramp.length - 1)
  atlas.height = Math.ceil(slot.h * dpr)
  const ctx = atlas.getContext('2d')
  if (!ctx) return atlas
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.font = font
  ctx.textBaseline = 'top'
  ctx.fillStyle = color
  for (let i = 1; i < ramp.length; i++) {
    ctx.fillText(ramp[i], ((i - 1) * w) / dpr + pad, pad)
  }
  return atlas
}

const softwareRenderers = /swiftshader|llvmpipe|softpipe|software|mesa offscreen/i

export function isSoftwareRenderer(name: string): boolean {
  return softwareRenderers.test(name)
}

function rendererName(gl: WebGL2RenderingContext): string {
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const name: unknown = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  return typeof name === 'string' ? name : ''
}

function webglRenderer(canvas: HTMLCanvasElement): GlyphRenderer | undefined {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  })
  if (!gl) return undefined
  let color = ''
  let dpr = 1
  let ready = false
  let instances: WebGLBuffer | null = null
  let uniforms: Record<string, WebGLUniformLocation | null> = {}
  let last: Glyphs = { count: 0, data: new Float32Array(0) }

  const upload = (): void => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphAtlas(color, dpr))
    gl.uniform2f(uniforms.slot, Math.ceil(slot.w * dpr), Math.ceil(slot.h * dpr))
    gl.uniform2f(uniforms.pitch, cell.w * dpr, cell.h * dpr)
    gl.uniform1f(uniforms.inset, pad * dpr)
  }

  const setup = (): boolean => {
    const vertex = compile(gl, gl.VERTEX_SHADER, vertexShader)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentShader)
    const program = gl.createProgram()
    if (!vertex || !fragment || !program) return false
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false
    gl.useProgram(program)
    uniforms = Object.fromEntries(
      ['view', 'pitch', 'slot', 'inset', 'glyphs'].map((name) => [
        name,
        gl.getUniformLocation(program, name),
      ]),
    )
    gl.uniform1f(uniforms.glyphs, ramp.length - 1)
    gl.bindVertexArray(gl.createVertexArray())
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    const corner = gl.getAttribLocation(program, 'corner')
    gl.enableVertexAttribArray(corner)
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
    instances = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, instances)
    const glyph = gl.getAttribLocation(program, 'glyph')
    gl.enableVertexAttribArray(glyph)
    gl.vertexAttribPointer(glyph, 4, gl.FLOAT, false, 0, 0)
    gl.vertexAttribDivisor(glyph, 1)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
    return true
  }

  const viewport = (): void => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(uniforms.view, canvas.width, canvas.height)
  }

  const draw = (glyphs: Glyphs): void => {
    last = glyphs
    if (!ready) return
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (glyphs.count === 0) return
    gl.bindBuffer(gl.ARRAY_BUFFER, instances)
    gl.bufferData(gl.ARRAY_BUFFER, glyphs.data.subarray(0, glyphs.count * 4), gl.DYNAMIC_DRAW)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, glyphs.count)
  }

  const lost = (event: Event): void => {
    event.preventDefault()
    ready = false
  }
  const restored = (): void => {
    ready = setup()
    if (!ready) return
    upload()
    viewport()
    draw(last)
  }

  ready = setup()
  if (!ready) return undefined
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)
  return {
    animated: !isSoftwareRenderer(rendererName(gl)),
    resize: (w, h, ratio) => {
      dpr = ratio
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      if (!ready) return
      upload()
      viewport()
    },
    setColor: (value) => {
      color = value
      if (ready) upload()
    },
    draw,
    dispose: () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    },
  }
}

export function glyphRenderer(canvas: HTMLCanvasElement): GlyphRenderer | undefined {
  return webglRenderer(canvas) ?? canvasRenderer(canvas)
}
