# Isolated Argon2id Durable Object benchmark

This is a disposable performance and compatibility test. It is **not** mrAI's production PIN adapter and is not connected to the main Worker, D1, Vault, WhatsApp, or identity services.

It uses the RustCrypto `argon2` crate (pinned to 0.6.0) inside a Cloudflare Durable Object. The only accepted profile is Argon2id v=19, m=65536 KiB, t=3, p=1. The request cannot choose or weaken the work factors. The benchmark stores no PINs or hashes.

## Safety boundaries

- Deploy only as `mrai-argon2id-benchmark-preview`.
- Do not change the main mrAI Worker or its bindings.
- Do not use a real PIN. The smoke test uses the synthetic value `4827`.
- The public route requires a separately configured 32-character-or-longer secret.
- The Durable Object is dedicated to one benchmark instance and keeps no persistent data.
- Hashes are returned only to the caller for the immediate verify test.
- Do not connect this test to the live identity or Vault services.

## Build and local test

From this directory, with Rust 1.85+ and Wrangler 4 installed:

```sh
cargo install worker-build --version 0.8.7
worker-build --release
npx wrangler dev --config wrangler.toml
```

For local testing, create a `.dev.vars` file in this directory containing `BENCHMARK_TOKEN=<new-random-secret-of-32-characters-or-more>`. Keep this file private; `.gitignore` excludes it.

## Separate preview deployment

From this directory:

```sh
npx wrangler deploy --config wrangler.toml
npx wrangler secret put BENCHMARK_TOKEN --config wrangler.toml
```

When prompted, enter a newly generated random secret of at least 32 characters. Do not reuse a mrAI production secret.

Wrangler will create the Durable Object class only in this separate benchmark Worker. It does not apply any mrAI D1 migration or change the production Worker.

## Run the real benchmark

Set the deployed Worker URL and the same secret in your shell, then run:

```sh
BENCHMARK_URL="https://mrai-argon2id-benchmark-preview.<your-subdomain>.workers.dev" BENCHMARK_TOKEN="<your-secret>" node smoke.mjs
```

The script performs three hash / correct-PIN verification / wrong-PIN rejection cycles. It prints both Durable Object elapsed time and total request time. Keep the output, including any timeout or platform error.

## Pass criteria

The Free-plan route remains a candidate only if:

1. The Rust Worker builds and deploys successfully on the Free plan.
2. All three cycles complete without CPU-limit, memory, isolate, or timeout errors.
3. Correct PINs verify and incorrect PINs are rejected.
4. Every stored-format hash is Argon2id v=19 with exactly m=65536, t=3, p=1.
5. The worst observed verification time is acceptable for an interactive Vault unlock journey.

A successful smoke test proves only that this isolated profile can execute in the tested environment. It does not establish production security, pepper management, rate limiting, device enrolment, PIN recovery, session delivery, or Vault unlock readiness. Those remain separate requirements before this can be used by mrAI.
