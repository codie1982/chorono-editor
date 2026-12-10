#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends dbus pkexec polkitd xvfb xauth python3 openssl ca-certificates libstdc++6
apt-get install -y --no-install-recommends /workspace/live-bootstrap/Chorono-Editor-0.6.1-beta.1-ubuntu-x64.deb
[[ "$(dpkg-query -W -f='${Version}' chorono-editor)" == '0.6.1~beta.1' ]]
useradd --create-home chorono-live
install -d -m 0755 /run/dbus
dbus-daemon --system --fork
# Grant just the updater helper to the test user inside this disposable container.
cat > /etc/polkit-1/rules.d/49-chorono-ci.rules <<'RULE'
polkit.addRule(function(action, subject) {
  if (action.id === "org.freedesktop.policykit.exec" &&
      action.lookup("program") === "/opt/Chorono Editor/resources/update-assets/install-deb.py" &&
      subject.user === "chorono-live") return polkit.Result.YES;
});
RULE
/usr/lib/polkit-1/polkitd --no-debug &
runuser -u chorono-live -- xvfb-run -a node /workspace/.github/scripts/check-live-desktop-update.mjs '/opt/Chorono Editor/chorono-editor'
