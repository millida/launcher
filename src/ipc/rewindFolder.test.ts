import { expect, mock, test } from 'bun:test'

const calls: unknown[] = []
const bridge = await import('./tauri')
mock.module('./tauri', () => ({
  ...bridge,
  tauri: () => ({
    core: {
      invoke: async (cmd: string, args: unknown) => {
        calls.push([cmd, args])
        return null
      },
    },
  }),
}))

const { rewindChangeFolder, rewindDeleteClip, rewindRevealClip, momentPrepare, momentPut } = await import('./commands')

test('folder picker cancellation is not a reset; neither command supplies a path', async () => {
  calls.length = 0
  expect(await rewindChangeFolder(false)).toBeNull()
  await rewindChangeFolder(true)
  expect(calls).toEqual([
    ['rewind_change_folder', { reset: false }],
    ['rewind_change_folder', { reset: true }],
  ])
})

test('every action keeps the original gallery identity, not a path or just the file name', async () => {
  calls.length = 0
  const ref = { name: 'game.mp4', folderId: 'original' }
  const clip = { ...ref, path: 'not-an-argument', durationMs: 1000, sizeBytes: 120, createdAt: 0 }
  await rewindRevealClip(clip)
  await momentPrepare(clip)
  await momentPut(clip, 'https://example.invalid/upload', 'video/mp4')
  await rewindDeleteClip(clip)
  expect(calls).toEqual([
    ['rewind_reveal_clip', ref],
    ['moment_prepare', ref],
    ['moment_put', { ...ref, url: 'https://example.invalid/upload', contentType: 'video/mp4' }],
    ['rewind_delete_clip', ref],
  ])
})
