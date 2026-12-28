// Granite Ghosts — entry builder.
//
// Copies game/ and screenshots/ into the output directory
// (MAKEFUN_OUTPUT_DIR, or /output by default) and writes dossier.json there
// with the vendored make.fun game library, using exactly the bounty's caps.
// Run with plain Node 22+:  node main.ts

import { chmodSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// The bounty's caps, mirrored so this program fails exactly where the
// scorer would refuse the entry.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(here, name);
  const to = join(outDir, name);
  if (!existsSync(from)) {
    throw new Error(`${name}/ is missing next to main.ts — nothing to hand in`);
  }
  // Start clean so a stale file from an earlier build can never sneak into
  // the dossier.
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

function main(): void {
  mkdirSync(outDir, { recursive: true });
  copyTree('game');
  copyTree('screenshots');

  const dossier = buildDossier(outDir, CAPS);
  const dossierPath = join(outDir, 'dossier.json');
  // Write directly (never via a temp file + rename) and make the result
  // world-readable: the grader runs as a different user.
  writeFileSync(dossierPath, dossier);
  chmodSync(dossierPath, 0o644);

  console.log(`Granite Ghosts: game/ + screenshots/ copied to ${outDir}`);
  console.log(`dossier.json written (${dossier.length} bytes)`);
}

try {
  main();
} catch (err) {
  if (err instanceof DossierError) {
    const limit = err.limit ? ` [cap: ${err.limit}]` : '';
    console.error(`dossier refused: ${err.message}${limit}`);
  } else {
    console.error(`build failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exit(1);
}
