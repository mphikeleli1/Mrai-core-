# Private mrAI ClamAV Container (dormant until launch)

This directory contains the image definition for mrAI's platform-wide malware scanner. It is intentionally not connected to a live Worker and must not be deployed before launch approval. Every file-upload journey (CVs, identity documents, certificates, employment records, contracts, invoices, NSFAS evidence and future upload types) must pass through the single Core malware-scan service and Vault before storage or processing. No journey may skip scanning.

## Design

- Official `clamav/clamav:stable` image; ClamAV and FreshClam are managed by the upstream image.
- Cloudflare Container instance type: `standard-1` (4 GiB RAM, 8 GB disk).
- A private Durable Object (`MraiClamAvContainer`) starts the container on demand and reaches ClamAV over the container's internal TCP port 3310.
- The Worker calls the Durable Object namespace internally. There is no public scan URL and port 3310 must never be published to the Internet.
- One Core malware-scan service validates ClamAV engine/version/signature freshness and exact SHA-256 for every Vault upload. The Vault remains the single file-storage boundary; all future upload journeys must use it. Infected files are rejected and missing, stale, malformed or unavailable scans block storage.
- Container outbound Internet access is currently required for FreshClam updates. Restrict this further before launch if Cloudflare's supported networking controls allow it without breaking signature updates.

## Not activated

Do not add the Durable Object binding/export to the production Worker, create a Container application, upgrade Workers to Paid, or enable Vault uploads as part of this preparation. Cloudflare Containers require Workers Paid. No paid resources should be provisioned before the user approves launch spending.

## Launch activation checklist

1. Confirm current Cloudflare Containers pricing, plan and region availability.
2. Review and pin the official ClamAV image to a tested release digest; `stable` is a preparation default, not a production pin.
3. Add the `MRAI_CLAMAV` Durable Object binding and export using the existing Worker configuration style. Preserve existing Durable Object migrations/configuration; do not combine incompatible `exports` and legacy `migrations` declarations.
4. Configure `MraiClamAvContainer` with `infrastructure/cloudflare-clamav/Dockerfile`, `standard-1`, and a single instance initially.
5. Test container startup, FreshClam freshness, clean files, EICAR test file, malformed responses, timeout, oversized files, and scanner outage. Never send real personal documents during testing.
6. Wire `createCloudflareContainerMalwareScanner` into the single Core malware-scan service only after the binding is configured.
7. Prove every file intake (including CVs, identity documents, contracts, invoices and NSFAS evidence) uses the same Core scan service and Vault. Add no direct object-storage upload path.
8. Complete authenticated WhatsApp media intake and the existing task-bound consent path before enabling uploads. Do not create a second NSFAS consent or evidence workflow.
9. Keep ingress and uploads closed until all end-to-end tests pass and launch is explicitly approved.

## Local image check

A local Docker build/pull is optional and should only be done when a developer machine with Docker is available. It does not provision Cloudflare resources or incur Cloudflare Container charges.
