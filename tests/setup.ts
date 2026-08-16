import '@testing-library/jest-dom/vitest'

import { cleanup } from '@solidjs/testing-library'
import { afterEach, beforeEach, vi } from 'vitest'

import { resetLang } from '../src/lib/i18n'

afterEach(cleanup)

beforeEach(() => {
  vi.stubGlobal('navigator', { language: 'ja' })
  resetLang()
})

vi.spyOn(window, 'close').mockImplementation(() => {})

vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)

vi.stubGlobal('browser', {
  storage: {
    session: {
      get: vi.fn().mockResolvedValue({}),
      set: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    },
    local: {
      get: vi.fn().mockResolvedValue({}),
      set: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    },
    sync: {
      get: vi.fn().mockResolvedValue({}),
      set: vi.fn().mockResolvedValue(undefined),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  tabs: {
    query: vi.fn().mockResolvedValue([]),
    remove: vi.fn().mockResolvedValue(undefined),
  },
  windows: {
    getCurrent: vi.fn().mockResolvedValue({ id: 1 }),
    create: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
    onRemoved: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  runtime: {
    openOptionsPage: vi.fn(),
    sendMessage: vi.fn().mockResolvedValue({}),
  },
})
