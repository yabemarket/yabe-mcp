import { readFileSync } from 'node:fs';

// Resolves to docs/ from both src/ (tsx) and dist/ (compiled).
export const SERVER_INSTRUCTIONS = readFileSync(
  new URL('../docs/instructions.md', import.meta.url),
  'utf8',
).trim();
