import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// The renderer's path aliases, so tests can import renderer helpers that use them.
export default defineConfig({
  resolve: {
    alias: { '@': resolve('src/renderer/src'), '@shared': resolve('src/shared') }
  }
})
