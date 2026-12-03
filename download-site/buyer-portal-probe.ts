// Probe only the completed install's HTTPS origin. Pin the resolved public address, keep the
// original TLS hostname and never forward a credential or follow a redirect.
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { isPrivateAddress } from "./providers";

export function lacksPortalCapability(status: number | undefined, type: string | undefined) {
  // 1.0.30 routes unknown API paths through its normal auth guard ("Please sign in.", 401).
  return status === 401 || status === 404 || status === 405 || (status === 200 && type === "text/html");
}

function publicAddress(address: string) {
  if (isPrivateAddress(address)) return false;
  if (!address.includes(":")) return !/^(192\.0\.2|192\.88\.99|198\.51\.100|203\.0\.113)\./.test(address);
  // Only global unicast, excluding transition/tunnel prefixes (which can embed private IPv4)
  // and the reserved protocol/documentation ranges. DNS lookup returns numeric addresses.
  const [prefix, subnet] = address.toLowerCase().split(":");
  const first = parseInt(prefix, 16), second = parseInt(subnet || "0", 16);
  return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 &&
    !(first === 0x2001 && (second < 0x200 || second === 0xdb8)) && !(first === 0x3fff && second < 0x1000);
}

export async function probeCapability(origin: string, nonce: string): Promise<string | null> {
  const host = new URL(origin).hostname;
  const ips = await lookup(host, { all: true });
  if (!ips.length || ips.some(ip => !publicAddress(ip.address))) throw new Error("No public address");
  const address = (ips.find(ip => ip.family === 4) || ips[0]).address;
  return new Promise((resolve, reject) => {
    const req = get({
      hostname: address, servername: host, agent: false, headers: { Host: host, Accept: "application/json" },
      path: "/api/buyer-portal/capability?nonce=" + nonce, signal: AbortSignal.timeout(5000),
    }, (res) => {
      const type = res.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      if (lacksPortalCapability(res.statusCode, type)) {
        resolve(null);
        res.destroy();
        return;
      }
      if (res.statusCode !== 200 || type !== "application/json") {
        reject(new Error("Capability unavailable"));
        res.destroy();
        return;
      }
      let size = 0;
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= 512) chunks.push(chunk);
        else { reject(new Error("Invalid capability")); res.destroy(); }
      });
      res.on("error", reject);
      res.on("end", () => {
        try {
          const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (typeof result?.proof !== "string") throw new Error("Invalid capability");
          resolve(result.proof);
        } catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
  });
}
