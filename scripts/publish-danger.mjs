#!/usr/bin/env node
/**
 * Publishes ./dist to spell.host (Danger+ / Spell Network) using ~/.config/danger-network/agent.json.
 */
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';

const SLUG = process.env.SPELL_SLUG || 'deflock-router';
const CONFIG_PATH =
  process.env.DANGER_CONFIG ||
  join(homedir(), '.config', 'danger-network', 'agent.json');
const DIST_DIR = new URL('../dist', import.meta.url).pathname;

async function collectFiles(dir, root = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath, root)));
    } else if (entry.isFile()) {
      const relPath = relative(root, fullPath).replace(/\\/g, '/');
      const content = await readFile(fullPath, 'utf8');
      files.push({ path: relPath, text: content });
    }
  }
  return files;
}

const agent = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
const files = await collectFiles(DIST_DIR);

const res = await fetch('https://spell.social/api/publish', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${agent.key}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ slug: SLUG, files }),
});

const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error('Failed to publish spell:', res.status, data);
  process.exit(1);
}
console.log(`Published to ${data.url} (deployment ${data.deployment})`);
