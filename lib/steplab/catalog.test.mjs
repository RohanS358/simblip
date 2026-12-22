import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ENGINES } from './registry.ts'
import { ENGINE_CATALOG } from './catalog.ts'

test('catalog matches the engine registry (regenerate with scripts/gen-steplab-catalog.mjs)', () => {
  assert.deepEqual(ENGINE_CATALOG, ENGINES.map(({ id, label, group }) => ({ id, label, group })))
})
