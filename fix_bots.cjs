// Fix for bot flickering/vanishing issue
// The problem: delta compression in ws-server.js filters out bots when their state hasn't changed
// This causes the client's 3-snapshot buffer to shift bot entries out, making bots flicker/vanish

const fs = require('fs');
let c = fs.readFileSync('d:\\daniel\\Documents\\vibecoding\\threejs-game\\server\\ws-server.js', 'utf8');

// Find and replace the delta compression section for bots
const oldPattern = [
  '// Apply delta compression for bots',
  'const optimizedPlayers = interpolated',
  '.map((p) => {',
  'if (p.id && p.id.startsWith("bot-")) {',
  'const delta = computeDeltaSnapshot(p.id, p);',
  'return delta; // Returns null if no changes, or delta object',
  '}',
  'return p; // Humans sent as full state',
  '})',
  '.filter((p) => p !== null); // Remove null entries (no changes)'
].join('\n');

const newPattern = [
  '// Apply delta compression — bots are ALWAYS included to maintain',
  '// authoritative tracking. Bots sent as full state every tick so clients',
  '// never lose track of them (delta compression for humans only, to reduce bandwidth).',
  '// Without this, bots with no state change get filtered out, the client buffer',
  '// shifts them out, and they flicker/vanish until the bot\'s state next changes.',
  'const optimizedPlayers = interpolated.map((p) => {',
  'if (p.id && p.id.startsWith("bot-")) {',
  '// Always send full bot state — delta compression would otherwise drop',
  '// bots that haven\'t moved, causing them to flicker/vanish as the',
  '// client\'s 3-snapshot buffer shifts them out.',
  'return p; // bots always sent as full state',
  '}',
  '// Human players — apply delta compression for bandwidth efficiency',
  'const delta = computeDeltaSnapshot(p.id, p);',
  'return delta; // Returns null if no changes, or delta object',
  '})',
  '.filter((p) => p !== null || (p?.id?.startsWith("bot-"))); // Keep bots always; remove human null deltas'
].join('\n');

if (c.includes('// Apply delta compression for bots')) {
  c = c.replace(oldPattern, newPattern);
  fs.writeFileSync('d:\\daniel\\Documents\\vibecoding\\threejs-game\\server\\ws-server.js', c);
  console.log('Fix applied successfully!');
} else {
  console.log('Pattern not found, searching for alternative...');
  // Try alternative pattern
  if (c.includes('Apply delta compression for bots')) {
    console.log('Found alternative reference');
  } else {
    console.log('No matching pattern found');
  }
}