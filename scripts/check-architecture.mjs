import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const sourceRoot = "src";
const files = [];

async function walk(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) await walk(fullPath);
    else if (/\.(?:js|mjs|cjs)$/.test(entry.name)) files.push(fullPath);
  }
}

await walk(sourceRoot);
const failures = [];
const normalized = (file) => relative(".", file).split(sep).join("/");
const fail = (message) => failures.push(message);
const schema = await readFile("schema/core.sql", "utf8");
const requiredThreadContracts = [
  "CREATE TABLE request_threads",
  "thread_id TEXT REFERENCES request_threads(thread_id)",
  "FOREIGN KEY (thread_id, owner_actor_id) REFERENCES request_threads(thread_id, owner_actor_id)",
  "FOREIGN KEY (task_id, thread_id) REFERENCES tasks(task_id, thread_id)",
  "CREATE UNIQUE INDEX tasks_task_thread",
  "action_snapshot_ciphertext BLOB NOT NULL",
  "consent_version INTEGER NOT NULL CHECK (consent_version > 0)",
  "CREATE INDEX execution_intents_claim",
  "CREATE TRIGGER approval_action_snapshot_immutable",
  "CREATE TRIGGER execution_action_snapshot_immutable",
  "UNIQUE(approval_id)"
];
requiredThreadContracts.push("lease_owner TEXT","fencing_token INTEGER NOT NULL DEFAULT 0","lease_expires_at TEXT","UNIQUE(approval_id)");
for (const contract of requiredThreadContracts) {
  if (!schema.includes(contract)) fail(`Request-thread schema contract missing: ${contract}`);
}

const source = new Map(await Promise.all(files.map(async (file) => [file, await readFile(file, "utf8")])));
const compositionSource = source.get("src/core/green-api-composition.js") ?? "";
const vaultSource = source.get("src/core/vault-service.js") ?? "";
const scanSource = source.get("src/core/malware-scan-service.js") ?? "";
if (!scanSource.includes("scanner.scan") || !compositionSource.includes("createMalwareScanService") ||
    !compositionSource.includes("malwareScanner:malwareScanService") ||
    !vaultSource.includes("malwareScanner.scan")) {
  fail("Every file upload must pass through the one Core malware scanner before Vault storage.");
}
const vaultFile = "src/core/vault-service.js";
const vaultComposition = source.get("src/core/green-api-composition.js") ?? "";
if (!vaultComposition.includes("createVaultService") || !vaultComposition.includes("malwareScanner:malwareScanService")) {
  fail("The single Core composition root must inject the shared malware scanner into Vault.");
}
for (const [file, text] of source) {
  const name = normalized(file);
  if (name !== vaultFile && /\b(?:vaultBucket|bucket|objectBucket|storageBucket)\s*\.\s*put\s*\(/.test(text)) {
    fail("Direct file storage is prohibited outside the shared Vault: " + name);
  }
}
if ((source.get(vaultFile) ?? "").split("bucket.put(").length - 1 !== 1) {
  fail("All persistent file writes must pass through the single Vault upload implementation.");
}
const executionSource = source.get("src/core/execution-service.js");
if (!executionSource) fail("The Core execution service is missing.");
else if (!executionSource.includes("artifactSealer.open") || !executionSource.includes("consentRepository.getActiveGrant") || !executionSource.includes("capabilityRegistry.isExecutableAction")) fail("Execution must revalidate consent, open the approved snapshot and check capability authority.");
const executionCompositionCalls = files.filter((file) => normalized(file) !== "src/core/execution-service.js" && (source.get(file) ?? "").includes("createExecutionService("));
if (executionCompositionCalls.length !== 1 || normalized(executionCompositionCalls[0]) !== "src/core/green-api-composition.js") fail("The execution service must be composed exactly once by the Core composition root.");
if (!(source.get("src/core/green-api-composition.js") ?? "").includes("createD1ExecutionRepository")) fail("Core composition must wire the D1 execution repository.");
if (!(source.get("src/worker.js") ?? "").includes("composition.executionService.dispatchBatch") || !(source.get("src/worker.js") ?? "").includes("composition.executionService.recoverExpiredBatch") || !(source.get("src/worker.js") ?? "").includes("composition.executionService.reconcileUnknownBatch")) fail("Scheduled Core lifecycle must recover and reconcile execution before dispatch.");
for (const [file, text] of source) { if (text.includes(".execute(") && normalized(file) !== "src/core/execution-service.js") fail("Provider execution must be invoked only by the Core executor: " + normalized(file)); }
const workerEntrypoints = files.filter((file) => normalized(file) === "src/worker.js");
if (workerEntrypoints.length !== 1) fail(`Expected exactly one Worker entrypoint at src/worker.js; found ${workerEntrypoints.length}.`);

const compositionRoots = files.filter((file) => /(?:^|\/)core\/[^/]*composition\.js$/.test(normalized(file)));
if (compositionRoots.length !== 1) fail(`Expected exactly one Core composition root; found ${compositionRoots.length}.`);

for (const [file, text] of source) {
  const name = normalized(file);
  // The composition root is the sole allowed outer-layer wiring exception.
  if (name.startsWith("src/core/") && !name.endsWith("/green-api-composition.js")) {
    const imports = [...text.matchAll(/(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g)].map((match) => match[1]);
    for (const specifier of imports) {
      if (/(?:^|\/)(?:providers|transport|infrastructure)(?:\/|$)/.test(specifier)) {
        fail(`Core dependency boundary violated: ${name} imports ${specifier}.`);
      }
    }
    if (/\bfetch\s*\(|\b(?:db|database)\s*\.\s*(?:prepare|batch)\s*\(/.test(text)) {
      fail(`Core policy violation: ${name} performs direct network or database I/O instead of using an injected port.`);
    }
  }
}

const registrySource = source.get("src/core/capability-registry.js") ?? "";
const interpreterSource = source.get("src/core/cloudflare-ai-interpreter.js") ?? "";
const coreHandlerSource = source.get("src/core/handle-event.js") ?? "";
const workerSource = source.get("src/worker.js") ?? "";
const ruleBookLoaderSource = source.get("src/core/rule-book-loader.js") ?? "";
const catalogueSource = source.get("src/core/default-capability-catalogue.js") ?? "";
if (!registrySource.includes("resolveDestination(ref)") || !registrySource.includes("listDestinations()") || !registrySource.includes("listDomainPacks()")) {
  fail("The single Core registry must resolve and enumerate all registered destinations and rule books.");
}
if (!interpreterSource.includes("registeredDestinations") || !interpreterSource.includes("ruleBookInstructions") || !interpreterSource.includes("destinationRef")) {
  fail("The single Core AI gate must interpret against the live registered destination catalogue and rule-book instructions.");
}
if (/NSFAS|SASSA|Home Affairs|government\.service-assistance|nsfas\.student-funding/.test(interpreterSource)) {
  fail("The shared AI interpreter must not contain destination-specific routing or rule-book instructions.");
}
if (!coreHandlerSource.includes("resolveDestination?.(proposal.destinationRef)") || !coreHandlerSource.includes("searchDestinations?.(envelope.content") || !coreHandlerSource.includes("destinationRef")) {
  fail("Core must retrieve relevant destinations from the universal registry and validate AI destination references before routing.");
}
if (!workerSource.includes("createRuleBookLoader") || !workerSource.includes("env.MRAI_RULEBOOKS") || !workerSource.includes("ruleBookConfig.domainPacks")) {
  fail("The Worker must load optional declarative rule books through the single shared catalogue binding.");
}
if (!ruleBookLoaderSource.includes("store.list") || !ruleBookLoaderSource.includes("store.get") || !ruleBookLoaderSource.includes("JSON.parse")) {
  fail("Rule books must be loaded as validated declarative data, not executable domain engines.");
}
if (!catalogueSource.includes("...domainPacks") || !catalogueSource.includes("...capabilities")) {
  fail("The Core catalogue must accept new rule books and capabilities without engine-specific imports.");
}
if (/(?:professional-work-os|trades-os|nsfas-student-support|government-services)\.js/.test(catalogueSource)) {
  fail("The generic Core catalogue must not import or enumerate destination rule books; composition supplies built-in packs and Worker supplies new packs as data.");
}
if (!registrySource.includes("!nonEmpty(destination.capabilityRef)") || !registrySource.includes("READINESS.has(destination.readiness)")) {
  fail("Every destination must map to a registered shared capability and an allowed readiness state.");
}
if (/const domainRef=typeof value\.domainRef/.test(interpreterSource) || /domainRef:\s*typeof value\.domainRef/.test(interpreterSource)) {
  fail("AI must return destination references only; Core derives capability references from the registry.");
}
const interpreterCalls = [];
for (const [file, text] of source) {
  for (const match of text.matchAll(/\binterpreter\s*\.\s*interpret\s*\(/g)) interpreterCalls.push(normalized(file));
}
if (interpreterCalls.length !== 1 || interpreterCalls[0] !== "src/core/handle-event.js") {
  fail(`Free-form interpretation must have one call site in Core.handle: ${interpreterCalls.join(", ") || "none"}.`);
}

const aiRuntimeCalls = [];
for (const [file, text] of source) {
  if (/\bai\s*\.\s*run\s*\(/.test(text)) aiRuntimeCalls.push(normalized(file));
}
if (aiRuntimeCalls.some((file) => file !== "src/core/cloudflare-ai-interpreter.js")) {
  fail(`AI runtime calls must remain inside the single interpretation adapter: ${aiRuntimeCalls.join(", ")}.`);
}

const compositionCalls = [];
for (const [file, text] of source) {
  if (/\bcreateGreenApiCoreComposition\s*\(/.test(text) && normalized(file) !== "src/core/green-api-composition.js") {
    compositionCalls.push(normalized(file));
  }
}
if (compositionCalls.length !== 1 || compositionCalls[0] !== "src/worker.js") {
  fail(`Only src/worker.js may instantiate the composition root: ${compositionCalls.join(", ") || "none"}.`);
}

const forbidden = [
  "WhatsAppSessionEngine",
  "EmploymentJourneyEngine",
  "JobSeekerOnboardingEngine",
  "AgentExecutionEngine",
  "PersonalAgent",
  "commandParser",
  "regexIntentRouter"
];
for (const [file, text] of source) {
  for (const token of forbidden) {
    if (text.includes(token)) fail(`Prohibited legacy orchestration reference "${token}" in ${normalized(file)}.`);
  }
}

if (failures.length) {
  process.stderr.write(failures.map((failure) => `FAIL: ${failure}`).join("\n") + "\n");
  process.exit(1);
}
process.stdout.write(`Architecture boundary scan passed: ${files.length} source files; one Worker; one composition root; one Core interpretation call site; AI runtime isolated to the interpretation adapter; Core has no direct network or database I/O; no detected legacy orchestration references.\n`);
