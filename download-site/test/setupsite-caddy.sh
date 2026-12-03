#!/usr/bin/env bash
# Offline routing-generation regression. Optional CADDY_BIN=caddy checks actual Caddy adaptation.
set -euo pipefail
site=$(cd "$(dirname "$0")/.." && pwd)
render=(bash "$site/deploy/aws/render-setupsite-caddy.sh")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
canonical=setup.sageai.agency
legacy=previous.example.com # synthetic, never an asserted live hostname

"${render[@]}" "$canonical" '' "$legacy" > "$tmp/canonical"
"${render[@]}" "$legacy" > "$tmp/old-default"
"${render[@]}" "$canonical" '' "$canonical" > "$tmp/dedup"
"${render[@]}" setup.chloeeai.co setup.chloeeai.co > "$tmp/dedup-historical"
"${render[@]}" "$legacy" setup.chloeeai.co > "$tmp/old-provider-admin"
"${render[@]}" "$canonical" > "$tmp/canonical-only"

# Each exact host is declared once. The canonical/legacy group contains direct proxy routes
# and no redirect, including unmatched /setup/*, /api/* and /buyer requests.
python3 - "$tmp" "$canonical" "$legacy" <<'PY'
import pathlib, sys, re
root, canonical, legacy = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]
def sites(name):
    text=(root/name).read_text()
    blocks={}
    for match in re.finditer(r'(?m)^([^#\s][^\n]*) \{\n(.*?)^\}', text, re.S|re.M):
        for host in match.group(1).split(', '):
            assert host not in blocks, f'duplicate host: {host}'
            blocks[host] = match.group(2)
    return blocks
s=sites('canonical')
assert set(s)=={canonical, legacy, 'setup.chloeeai.co', 'https://'}
assert s[canonical]==s[legacy]
b=s[canonical]
assert 'redir ' not in b
assert re.search(r'@training\s*\{\s*method POST\s*path /admin/training/add\s*\}', b)
assert re.search(r'@offers\s*\{\s*method POST\s*path /admin/sales-packages /buyer/packages\s*\}', b)
for handler, size in (('handle @training', '2129920'), ('handle @offers', '262144'), ('handle', '128KB')):
    assert re.search(rf'{handler} \{{[^{{]*request_body \{{\s*max_size {size}\s*\}}\s*reverse_proxy setup-site:4500', b)
assert 'max_size 128KB' in s['https://']
assert 'max_size 2129920' not in s['https://'] and 'max_size 262144' not in s['https://']
assert '/api/* /oauth/broker/* /healthz' in s['setup.chloeeai.co']
assert f'redir https://{canonical}{{uri}} 308' in s['setup.chloeeai.co']
old=sites('old-default')
assert f'redir https://{canonical}/admin 302' in old[canonical]
assert '/admin /admin/*' in old[canonical]
assert f'redir https://{legacy}{{uri}} 308' in old['setup.chloeeai.co']
assert sites('dedup')==sites('canonical-only')
assert set(sites('dedup-historical'))=={'setup.chloeeai.co', 'https://'}
provider=sites('old-provider-admin')
assert '/api/* /oauth/broker/* /healthz /admin /admin/*' in provider['setup.chloeeai.co']
PY
for bad in 'https://previous.example.com' 'previous..example.com' '-bad.example.com' 'bad-.example.com' 'previous.example.com:443' '1.2.3.4' 'previous.example.com/' 'bad.example.com {' 'bad_label.example.com' "$(printf 'a%.0s' {1..64}).example.com"; do
  if "${render[@]}" "$canonical" '' "$bad" >/dev/null 2>&1; then echo "accepted invalid legacy hostname" >&2; exit 1; fi
  if "${render[@]}" "$bad" >/dev/null 2>&1; then echo "accepted invalid canonical hostname" >&2; exit 1; fi
  if "${render[@]}" "$canonical" "$bad" >/dev/null 2>&1; then echo "accepted invalid admin hostname" >&2; exit 1; fi
done
if "${render[@]}" "$legacy" '' "$canonical" >/dev/null 2>&1; then echo "accepted conflicting admin alias" >&2; exit 1; fi
if "${render[@]}" "$canonical" '' setup.chloeeai.co >/dev/null 2>&1; then echo "accepted conflicting historical alias" >&2; exit 1; fi

if [ -n "${CADDY_BIN:-}" ]; then
  for rendered in "$tmp"/{canonical,old-default,dedup,dedup-historical,old-provider-admin,canonical-only}; do
    { printf '{\n\ton_demand_tls {\n\t\task http://127.0.0.1:4500/api/tls-allowed\n\t}\n}\n'; cat "$rendered"; } > "$tmp/Caddyfile"
    "$CADDY_BIN" adapt --adapter caddyfile --config "$tmp/Caddyfile" >/dev/null
  done
fi
echo "setup-site routing generation passed"
