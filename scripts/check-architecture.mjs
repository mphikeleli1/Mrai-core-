import { readdir } from "node:fs/promises";
import { join } from "node:path";

const sourceRoots = ["src"];
const sourceFiles = [];

async function walk(path) {
  let entries;
  try { entries = await readdir(path, { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (/\\.(js|mjs|cjs)$/.test(entry.name)) sourceFiles.push(full);
  }
}

for (const root of sourceRoots) await walk(root);

const workerEntrypoints = sourceFiles.filter((file) => file === join("src", "worker.js"));
if (workerEntrypoints.length !== 1) {
  process.stderr.write(`Expected exactly one Core Worker entrypoint; found ${workerEntrypoints.length}.\\n`);
  process.exit(1);
}

process.stdout.write(`Architecture scan passed: ${sourceFiles.length} source files, one Core Worker entrypoint.\\n`);
