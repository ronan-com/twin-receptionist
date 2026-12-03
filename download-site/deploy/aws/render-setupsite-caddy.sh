#!/usr/bin/env bash
# Pure Caddy site renderer. No network, filesystem writes or Docker calls.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/routing-hosts.sh"
DOMAIN=${1:?supply a canonical setup hostname}
ADMIN_DOMAIN=${2:-setup.sageai.agency}
LEGACY_SETUP_DOMAIN=${3:-}
validate_setup_hosts "$DOMAIN" "$ADMIN_DOMAIN" "$LEGACY_SETUP_DOMAIN"

# A former generic host remains a first-class backend address, preserving methods, paths,
# query strings and private wizard links without any cross-origin redirect.
hosts=$DOMAIN
if [ -n "$LEGACY_SETUP_DOMAIN" ] && [ "$LEGACY_SETUP_DOMAIN" != "$DOMAIN" ]; then
  hosts="$hosts, $LEGACY_SETUP_DOMAIN"
fi
sed -e "s/__SITE_HOSTS__/$hosts/" -e "s/__DOMAIN__/$DOMAIN/" "$here/setupsite.caddy.tmpl"

ADMIN_PATHS="/admin /admin/* /styles.css /favicon.svg /admin-live.js /admin.css /tickets.css /wizard.css /wizard.js /chat.css /chat.js /fonts/*"
site_block() { # <host> <paths served here> [redirect target for everything else, default: the generic DOMAIN]
  local to=${3:-}
  [ -n "$to" ] || to="https://$DOMAIN{uri} 308"
  printf '\n%s {\n\t@own path %s\n\thandle @own {\n\t\treverse_proxy setup-site:4500\n\t}\n\thandle {\n\t\tredir %s\n\t}\n}\n' "$1" "$2" "$to"
}
# Preserve the fixed provider API and OAuth callback address, and the admin-only alias default.
if [ "$DOMAIN" != "setup.chloeeai.co" ]; then
  if [ "$ADMIN_DOMAIN" = "setup.chloeeai.co" ]; then
    site_block setup.chloeeai.co "/api/* /oauth/broker/* /healthz $ADMIN_PATHS"
  else
    site_block setup.chloeeai.co "/api/* /oauth/broker/* /healthz"
  fi
fi
if [ "$ADMIN_DOMAIN" != "$DOMAIN" ] && [ "$ADMIN_DOMAIN" != "setup.chloeeai.co" ]; then
  site_block "$ADMIN_DOMAIN" "/oauth/broker/* $ADMIN_PATHS" "https://$ADMIN_DOMAIN/admin 302"
fi
