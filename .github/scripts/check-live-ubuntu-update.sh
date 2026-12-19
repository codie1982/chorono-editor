#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
workspace=$1
node_binary=$2
channel=$3
case "$channel" in
  stable) version=0.6.2 ;;
  beta) version=0.6.1-beta.1 ;;
  *) echo "Expected a stable or beta update check." >&2; exit 2 ;;
esac
test_user=$SUDO_USER
[[ "$test_user" =~ ^[A-Za-z_][A-Za-z0-9_-]*$ ]]
apt-get update -qq
apt-get install -y --no-install-recommends dbus pkexec polkitd xvfb xauth python3 openssl ca-certificates libstdc++6 libgbm1
apt-get install -y --no-install-recommends "$workspace/live-bootstrap/Chorono-Editor-$version-ubuntu-x64.deb"
[[ "$(dpkg-query -W -f='${Version}' chorono-editor)" == "${version/-/~}" ]]
# Hosted runners start with /opt mode 0777. Use the stock Ubuntu install root.
test "$(stat -c %u /opt)" = 0
chmod 0755 /opt
stat -c 'Installed permissions %U:%G %a %n' /opt '/opt/Chorono Editor'
systemctl start polkit.service
policy=/etc/polkit-1/rules.d/49-chorono-live-ci.rules
[[ ! -e "$policy" ]]
trap 'rm -f "$policy"' EXIT
# This rule grants the shipped helper to the current user on the disposable CI host.
cat > "$policy" <<RULE
polkit.addRule(function(action, subject) {
  if (action.id === "org.freedesktop.policykit.exec" &&
      action.lookup("program") === "/opt/Chorono Editor/resources/update-assets/install-deb.py" &&
      subject.user === "$test_user") return polkit.Result.YES;
});
RULE
runuser -u "$test_user" -- dbus-run-session -- xvfb-run -a env DEBUG=pw:browser "$node_binary" "$workspace/.github/scripts/check-live-desktop-update.mjs" '/opt/Chorono Editor/chorono-editor' "$channel"
