/**
 * outbound-policy.ts — SSRF (Server-Side Request Forgery) protection.
 *
 * Problem:
 *   If user-supplied URLs are fetched server-side without validation, an
 *   attacker can make the server contact internal services, cloud metadata
 *   endpoints, or other sensitive infrastructure. This is a Server-Side
 *   Request Forgery (SSRF) attack.
 *
 * Defense-in-depth strategy:
 *   1. URL parsing: reject non-HTTP(S) schemes.
 *   2. Hostname allowlist/blocklist: reject known-bad hostnames immediately.
 *   3. Production HTTPS enforcement: non-HTTPS URLs are rejected in production.
 *   4. DNS resolution: resolve the hostname and check all returned IP addresses
 *      against private/reserved ranges. This defeats DNS rebinding attacks
 *      where an initial DNS lookup returns a safe address but a subsequent
 *      lookup returns a private IP.
 *
 * IMPORTANT: This module enforces policy at the URL-validation layer. You
 * must also ensure that the HTTP client used for outbound requests does NOT
 * follow redirects to unchecked URLs. After calling assertAllowedOutboundUrl(),
 * set `redirect: 'error'` (node-fetch) or equivalent in your HTTP client.
 *
 * Usage:
 *   await assertAllowedOutboundUrl(webhookUrl);
 *   const response = await fetch(webhookUrl, { redirect: "error" });
 */

import dns from "node:dns/promises";
import net from "node:net";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const IS_PRODUCTION = process.env["NODE_ENV"] === "production";

/**
 * Hostnames that are always blocked regardless of their resolved IP address.
 * Extend this list as your threat model evolves.
 */
const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",              // GCP metadata alias
  "169.254.169.254",            // AWS/Azure/GCP IMDS (also blocked by IP check)
  "fd00:ec2::254",              // AWS IPv6 IMDS
  "100.100.100.200",            // Alibaba Cloud ECS metadata
]);

// ---------------------------------------------------------------------------
// IP range classification helpers
// ---------------------------------------------------------------------------

/**
 * Returns true if the given IPv4 address string falls within a private,
 * loopback, link-local, or otherwise reserved range.
 *
 * RFC references:
 *   - 10.0.0.0/8       RFC 1918 private
 *   - 172.16.0.0/12    RFC 1918 private
 *   - 192.168.0.0/16   RFC 1918 private
 *   - 127.0.0.0/8      Loopback (RFC 5735)
 *   - 169.254.0.0/16   Link-local / cloud metadata (RFC 3927)
 *   - 0.0.0.0/8        "This" network (RFC 1122)
 *   - 100.64.0.0/10    Carrier-grade NAT (RFC 6598)
 *   - 192.0.2.0/24     TEST-NET-1 (RFC 5737)
 *   - 198.51.100.0/24  TEST-NET-2 (RFC 5737)
 *   - 203.0.113.0/24   TEST-NET-3 (RFC 5737)
 *   - 240.0.0.0/4      Reserved (RFC 1112)
 *   - 255.255.255.255  Broadcast
 */
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return false; // malformed — treat as non-private (parse error will surface elsewhere)
  }

  const [a, b, c] = parts;

  // Loopback: 127.0.0.0/8
  if (a === 127) return true;
  // Private: 10.0.0.0/8
  if (a === 10) return true;
  // Private: 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // Private: 192.168.0.0/16
  if (a === 192 && b === 168) return true;
  // Link-local / IMDS: 169.254.0.0/16
  if (a === 169 && b === 254) return true;
  // "This" network: 0.0.0.0/8
  if (a === 0) return true;
  // Carrier-grade NAT: 100.64.0.0/10 (100.64–100.127)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // TEST-NET-1: 192.0.2.0/24
  if (a === 192 && b === 0 && c === 2) return true;
  // TEST-NET-2: 198.51.100.0/24
  if (a === 198 && b === 51 && c === 100) return true;
  // TEST-NET-3: 203.0.113.0/24
  if (a === 203 && b === 0 && c === 113) return true;
  // Reserved / future use: 240.0.0.0/4
  if (a >= 240) return true;
  // Broadcast
  if (ip === "255.255.255.255") return true;

  return false;
}

/**
 * Returns true if the given IPv6 address is loopback (::1), unspecified (::),
 * link-local (fe80::/10), unique local (fc00::/7), or any other reserved range.
 */
function isPrivateIPv6(ip: string): boolean {
  // Loopback
  if (ip === "::1") return true;
  // Unspecified
  if (ip === "::") return true;

  const lower = ip.toLowerCase();

  // Link-local: fe80::/10
  if (lower.startsWith("fe8") || lower.startsWith("fe9") ||
      lower.startsWith("fea") || lower.startsWith("feb")) {
    return true;
  }
  // Unique local: fc00::/7 (fc and fd prefix)
  if (lower.startsWith("fc") || lower.startsWith("fd")) {
    return true;
  }
  // IPv4-mapped IPv6: ::ffff:x.x.x.x — check the embedded IPv4 part
  const ipv4MappedMatch = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (ipv4MappedMatch) {
    return isPrivateIPv4(ipv4MappedMatch[1]);
  }

  return false;
}

/**
 * Returns true if the resolved IP address is in a private or reserved range.
 */
function isPrivateIP(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return false; // unrecognized format — allow, let DNS fail later
}

// ---------------------------------------------------------------------------
// Core assertion
// ---------------------------------------------------------------------------

/**
 * Validates that the given URL is safe to make an outbound HTTP request to.
 *
 * Checks performed (in order):
 *   1. URL is parseable.
 *   2. Scheme is "https" (or "http" in non-production environments).
 *   3. No explicit port that maps to a non-web port (blocks port scanning).
 *   4. Hostname is not in the blocked-hostname list.
 *   5. Hostname is not a bare IP address in a private range.
 *   6. DNS resolution: all returned IP addresses are public.
 *
 * @throws {Error} With a descriptive message if the URL is not allowed.
 *                 The message is safe to return to clients (it does not
 *                 include internal infrastructure details).
 */
export async function assertAllowedOutboundUrl(url: string): Promise<void> {
  // --- Step 1: Parse -------------------------------------------------------
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL: "${url}" could not be parsed.`);
  }

  // --- Step 2: Scheme enforcement ------------------------------------------
  if (IS_PRODUCTION) {
    if (parsed.protocol !== "https:") {
      throw new Error(
        `Outbound requests must use HTTPS in production. Received: "${parsed.protocol}".`,
      );
    }
  } else {
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(
        `Outbound requests must use HTTP or HTTPS. Received: "${parsed.protocol}".`,
      );
    }
  }

  // --- Step 3: Port restriction --------------------------------------------
  // Allow standard ports (80, 443) and empty (default for scheme).
  // Block everything else to prevent the server being used as a port scanner.
  const port = parsed.port;
  if (port !== "" && port !== "80" && port !== "443") {
    throw new Error(
      `Outbound requests to non-standard ports are not allowed. Port: ${port}.`,
    );
  }

  // --- Step 4: Blocked hostname list ----------------------------------------
  const hostname = parsed.hostname.toLowerCase();

  if (BLOCKED_HOSTNAMES.has(hostname)) {
    throw new Error(`Outbound requests to "${hostname}" are not allowed.`);
  }

  // --- Step 5: Bare IP address check ----------------------------------------
  // If the hostname is already an IP address (no DNS needed), check it directly.
  if (net.isIP(hostname) !== 0) {
    if (isPrivateIP(hostname)) {
      throw new Error(
        `Outbound requests to private IP addresses are not allowed. Address: "${hostname}".`,
      );
    }
    // It's a public IP — no DNS resolution needed.
    return;
  }

  // --- Step 6: DNS resolution check -----------------------------------------
  // Resolve the hostname and verify all returned addresses are public.
  // We check ALL addresses (A + AAAA) to defend against split-horizon DNS
  // and DNS rebinding where one address is public but another is private.
  let addresses: string[];
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    addresses = records.map((r) => r.address);
  } catch (err) {
    // DNS resolution failure — do not allow the request.
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Could not resolve hostname "${hostname}": ${detail}. Outbound request blocked.`,
    );
  }

  if (addresses.length === 0) {
    throw new Error(
      `Hostname "${hostname}" resolved to no addresses. Outbound request blocked.`,
    );
  }

  for (const addr of addresses) {
    if (isPrivateIP(addr)) {
      throw new Error(
        `Outbound requests are not allowed: hostname "${hostname}" resolved to ` +
        `a private IP address. Outbound request blocked.`,
      );
    }
  }
}
