import { expect, it } from 'vitest'

it('fails on purpose, to see one part turn the pull request red', () => {
  expect('green').toBe('red')
})
