import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const forbidden = [
  /WhatsAppSessionEngine/i,
  /EmploymentJourneyEngine/i,
  /JobSeekerOnboardingEngine/i,
  /AgentExecutionEngine/i,
  /PersonalAgent/i,
  /legacy[-_/]?(router|engine|orchestrator)/i
];
const sourceRoots = ["src"];
const files = [];

async function walk(path) {
  let entries;
  try { entries = await readdir(path, { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (/\\.(js|mjs|cjs)$/.test(entry.name)) files.push(full);
  }
}

for (const root of sourceRoots) await walk(root);
const violations = [];
for (const file of files) {
  const content = await readFile(file, "utf8");
  for (const pattern of forbidden) {
    if (pattern.test(content)) violations.push({ file, pattern: String(pattern) });
  }
}
if (violations.length) {
  process.stderr.write(JSON.stringify(violations, null, 2) + "\\n");
  process.exit(1);
}
process.stdout.write(`Architecture scan passed for ${files.length} source files.\\n`);
