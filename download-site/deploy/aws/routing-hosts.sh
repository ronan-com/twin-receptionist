#!/usr/bin/env bash
# Plain ASCII DNS names only; do not accept shell/Caddy syntax, URLs or IPs.
valid_setup_host() {
  local name=$1
  [[ ${#name} -le 253 && $name =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]
}

validate_setup_hosts() {
  local domain=$1 admin=$2 legacy=${3:-}
  valid_setup_host "$domain" || { echo "DOMAIN must be a plain DNS hostname" >&2; return 1; }
  valid_setup_host "$admin" || { echo "ADMIN_DOMAIN must be a plain DNS hostname" >&2; return 1; }
  if [ -n "$legacy" ]; then
    valid_setup_host "$legacy" || { echo "LEGACY_SETUP_DOMAIN must be a plain DNS hostname" >&2; return 1; }
    # Do not silently turn the dedicated admin or historical provider host into a generic setup host.
    if [ "$legacy" != "$domain" ] && { [ "$legacy" = "$admin" ] || [ "$legacy" = "setup.chloeeai.co" ]; }; then
      echo "LEGACY_SETUP_DOMAIN conflicts with an existing dedicated alias; choose a previous generic setup hostname" >&2
      return 1
    fi
  fi
}
