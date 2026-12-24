# Cloudflare Container image for the private mrAI Vault scanner.
# Official ClamAV image includes clamd and FreshClam signature updates.
FROM clamav/clamav:stable

# Do not publish port 3310. It is reachable only through the owning
# Cloudflare Durable Object's internal container TCP port.
