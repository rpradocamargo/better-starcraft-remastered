// Ends StarCraft's films with Escape, then leaves from its menu with X. Run by the Windows Node.js:
// `node --experimental-ffi leave.mjs`. Films have no cursor, and the menu does.
import ffi from 'node:ffi'

const { functions: windows } = ffi.dlopen('user32.dll', {
  FindWindowA: { arguments: ['u64', 'string'], return: 'u64' },
  GetCursorInfo: { arguments: ['pointer'], return: 'i32' },
  PostMessageA: { arguments: ['u64', 'u32', 'u64', 'i64'], return: 'i32' },
})
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const find = () => windows.FindWindowA(0n, 'Brood War')
function hasCursor() {
  const info = Buffer.alloc(24)
  info.writeUInt32LE(info.length)
  windows.GetCursorInfo(ffi.getRawPointer(info))
  return info.readBigUInt64LE(8) !== 0n
}
function press(key, scan) {
  windows.PostMessageA(find(), 0x100, key, (scan << 16n) | 1n)
  windows.PostMessageA(find(), 0x101, key, (scan << 16n) | 0xc0000001n)
}

for (let i = 0; i < 20 && find() && !hasCursor(); i++) {
  press(0x1bn, 1n)
  await wait(2000)
}
// The menu slides in first, and may have a message about settings in front for a moment.
for (let i = 0; i < 6 && find(); i++) {
  await wait(4000)
  if (find()) press(0x58n, 0x2dn)
}
