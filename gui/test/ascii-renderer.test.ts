import { describe, expect, it } from 'vite-plus/test'

import { isSoftwareRenderer } from '../src/components/home/ascii-renderer'

describe('isSoftwareRenderer', () => {
  it.each([
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 17.0.6, 256 bits)',
    'softpipe',
    'Google SwiftShader',
    'Microsoft Basic Render Driver (Software Adapter)',
    'Mesa OffScreen',
  ])('treats %s as software', (name) => {
    expect(isSoftwareRenderer(name)).toBe(true)
  })

  it.each([
    'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
    'Apple M2',
    'NVIDIA GeForce RTX 3060/PCIe/SSE2',
    'AMD Radeon Graphics (radeonsi, renoir, LLVM 17.0.6, DRM 3.54)',
    'WebKit WebGL',
    '',
  ])('treats %s as hardware', (name) => {
    expect(isSoftwareRenderer(name)).toBe(false)
  })
})
