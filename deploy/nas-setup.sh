#!/bin/sh
# Runs on the NAS (called by setup-ssh.bat). Authorizes shopping_nas.pub for the current user.
# The ZimaOS home is /DATA, which the user can't write to, so sudo is used where needed.
PUB=$(tr -d '\r' < /DATA/AppData/ShoppingDeploy/shopping_nas.pub)
ME=$(id -un)
H=$(getent passwd "$ME" | cut -d: -f6)
[ -n "$H" ] || H=$HOME
AK="$H/.ssh/authorized_keys"
echo "user=$ME home=$H root-home=$(getent passwd root | cut -d: -f6)"

if [ ! -d "$H/.ssh" ]; then
  mkdir -p "$H/.ssh" 2>/dev/null || sudo mkdir -p "$H/.ssh"
fi
if [ ! -w "$H/.ssh" ] || { [ -e "$AK" ] && [ ! -w "$AK" ]; }; then
  # Directory/file belongs to someone else (usually root): append with sudo,
  # keep it root-owned, and make sure sshd can read it as this user.
  sudo touch "$AK"
  sudo grep -qF "$PUB" "$AK" || echo "$PUB" | sudo tee -a "$AK" >/dev/null
  sudo chmod 755 "$H/.ssh"
  sudo chmod 644 "$AK"
else
  touch "$AK"
  grep -qF "$PUB" "$AK" || echo "$PUB" >> "$AK"
  chmod 700 "$H/.ssh"
  chmod 600 "$AK"
fi
grep -qF "$PUB" "$AK" 2>/dev/null || sudo grep -qF "$PUB" "$AK" && echo KEY_OK || echo KEY_FAILED
ls -ld "$H" "$H/.ssh" "$AK"

if docker ps >/dev/null 2>&1; then
  echo DOCKER_OK
else
  D=$(sudo sh -c 'command -v docker') &&
  printf '%s ALL=(root) NOPASSWD: %s\n' "$ME" "$D" | sudo tee /etc/sudoers.d/shopping-docker >/dev/null &&
  sudo chmod 440 /etc/sudoers.d/shopping-docker &&
  sudo -n docker ps >/dev/null && echo DOCKER_SUDO_OK || echo DOCKER_SUDO_FAILED
fi
