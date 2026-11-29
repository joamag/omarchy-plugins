#!/bin/bash

# VNC sessions through SSH tunnels for the widget, as tab-separated lines:
#
#   remote.sh check TARGET...       how each machine answers, one line each as
#                                   its check finishes:
#     machine  target  online | offline | proxied  ms
#   remote.sh list                  the sessions the widget opened:
#     state    ok | missing
#     missing  command, only with state missing
#     session  local-port  target  vnc-port  started  phase  viewer-pid  message
#   remote.sh session TARGET PORT   opens a tunnel from a free local port to
#                                   PORT on TARGET ([user@]host), runs the
#                                   viewer on it and closes the tunnel when
#                                   the viewer exits; the widget starts it
#                                   detached, so it outlives a shell restart
#   remote.sh close LOCAL-PORT [STARTED]
#                                   closes that session's viewer and tunnel;
#                                   with STARTED, only the session started then
#   remote.sh dismiss LOCAL-PORT    forgets a session that failed
#   remote.sh hosts                 hosts this user already reaches over SSH,
#                                   suggested while no machine is set up:
#     host     name  config | known_hosts
#
# A machine is online when its SSH port takes a TCP connection, which needs
# no sign-in, so opening the popup never asks the 1Password agent for
# anything. The host name and port are the ones ssh itself would use after
# ~/.ssh/config, and ms is how long the connection took. A machine ssh
# reaches through a ProxyJump or ProxyCommand cannot be tested that way and
# is reported as proxied, never offline.
#
# Each session keeps a one-line file named after its local port in the state
# directory: target, VNC port, start (epoch seconds), phase (tunnel | open |
# failed), the supervisor's pid, the viewer's pid (0 before it runs) and,
# once it failed, the last thing ssh said. A session whose supervisor is gone
# is dropped from the list, except a failed one, which stays until the widget
# has shown why.
#
# The close and dismiss actions print "error<TAB>message" when they fail and
# nothing on success.

set -o pipefail

if [[ -n ${XDG_RUNTIME_DIR:-} ]]; then
  default_state_dir="$XDG_RUNTIME_DIR/joamag.remote"
else
  default_state_dir="/tmp/joamag.remote-$UID"
fi
state_dir="${OMARCHY_REMOTE_STATE:-$default_state_dir}"

FIRST_PORT=5901
LAST_PORT=5999
CHECK_TIMEOUT=2
TUNNEL_TIMEOUT=60
# Tenths of a second the viewer has to stay up before its session counts as
# open; one that exits sooner failed to start.
VIEWER_GRACE=10
MAX_HOSTS=50

# Code hosts people reach over SSH that never serve a desktop.
CODE_HOSTS=" github.com ssh.github.com gitlab.com bitbucket.org ssh.bitbucket.org codeberg.org git.sr.ht ssh.dev.azure.com vs-ssh.visualstudio.com "

fail() {
  printf 'error\t%s\n' "$*"
  exit 0
}

# [user@]host with no spaces, quotes or leading dash, so a machine can never
# turn into an ssh option or shell syntax. The widget checks the same.
valid_target() {
  [[ $1 =~ ^([A-Za-z0-9._][A-Za-z0-9._-]*@)?[A-Za-z0-9][A-Za-z0-9._-]*$ ]]
}

valid_port() {
  [[ $1 =~ ^[0-9]{1,5}$ ]] && (( 10#$1 >= 1 && 10#$1 <= 65535 ))
}

# Something listens on local TCP port $1.
listening() {
  [[ -n $(ss -Hltn "sport = :$1" 2>/dev/null) ]]
}

# $1 is a running session supervisor of this script, not a pid recycled by
# another process since its state file was written.
supervisor() {
  local cmdline
  [[ $1 =~ ^[0-9]+$ ]] || return 1
  cmdline=$(tr '\0' ' ' 2>/dev/null </proc/"$1"/cmdline) || return 1
  [[ $cmdline == *remote.sh\ session\ * ]]
}

# The state directory is created private, and refused when it is not a
# directory of this user's, since the fallback lives in the shared /tmp.
state_ready() {
  [[ -d $state_dir ]] || mkdir -m 700 "$state_dir" 2>/dev/null
  [[ -d $state_dir && ! -L $state_dir && -O $state_dir ]]
}

# Host name and port ssh would connect to for TARGET, and whether it goes
# through a proxy (yes | no).
resolve() {
  local host=${1#*@} port=22 proxied=no key value
  while read -r key value; do
    case "$key" in
      hostname) host=$value ;;
      port) port=$value ;;
      proxyjump | proxycommand) [[ ${value,,} != none ]] && proxied=yes ;;
    esac
  done < <(timeout 5 ssh -G -- "$1" 2>/dev/null)
  printf '%s\t%s\t%s\n' "$host" "$port" "$proxied"
}

probe() {
  local target="$1" host port proxied start
  IFS=$'\t' read -r host port proxied < <(resolve "$target")
  if [[ $proxied == yes ]]; then
    printf 'machine\t%s\tproxied\t\n' "$target"
    return
  fi
  [[ $port =~ ^[0-9]+$ ]] || port=22
  # EPOCHREALTIME takes the locale's decimal separator, so only its digits
  # are kept: microseconds since the epoch.
  start=${EPOCHREALTIME//[!0-9]/}
  if timeout "$CHECK_TIMEOUT" bash -c 'exec 3<>"/dev/tcp/$1/$2"' _ "$host" "$port" 2>/dev/null; then
    printf 'machine\t%s\tonline\t%s\n' "$target" "$(( (${EPOCHREALTIME//[!0-9]/} - start) / 1000 ))"
  else
    printf 'machine\t%s\toffline\t\n' "$target"
  fi
}

# Every machine at once, so the slowest one sets how long the check takes.
# Anything that is not [user@]host is skipped: the widget never sends one.
check() {
  local target
  for target in "$@"; do
    valid_target "$target" && probe "$target" &
  done
  wait
}

list() {
  local command file port target vnc started phase pid viewer message
  for command in ssh vncviewer; do
    if ! command -v "$command" >/dev/null 2>&1; then
      printf 'state\tmissing\nmissing\t%s\n' "$command"
      exit 0
    fi
  done
  printf 'state\tok\n'
  [[ -d $state_dir ]] || return 0
  for file in "$state_dir"/*; do
    port=${file##*/}
    [[ $port =~ ^[0-9]+$ && -f $file ]] || continue
    IFS=$'\t' read -r target vnc started phase pid viewer message <"$file" || continue
    if [[ $phase != failed ]] && ! supervisor "$pid"; then
      rm -f "$file" "$file.log"
      continue
    fi
    printf 'session\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$port" "$target" "$vnc" "$started" "$phase" "$viewer" "$message"
  done
}

write_state() {
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$target" "$vnc" "$started" "$1" "$$" "$2" "$3" >"$file.tmp" && mv -f "$file.tmp" "$file"
}

# The viewer and the tunnel go together: whichever way the supervisor ends,
# both are stopped. A failed session keeps its file for the widget to read.
cleanup() {
  [[ -n $viewer_pid ]] && kill "$viewer_pid" 2>/dev/null
  [[ -n $ssh_pid ]] && kill "$ssh_pid" 2>/dev/null
  if [[ $phase == failed ]]; then
    rm -f "$file.log"
  else
    rm -f "$file" "$file.log"
  fi
}

session() {
  local command i
  target="$1"
  vnc="$2"
  valid_target "$target" || fail "target must be [user@]host"
  valid_port "$vnc" || fail "port must be 1 to 65535"
  vnc=$((10#$vnc))
  for command in ssh vncviewer ss; do
    command -v "$command" >/dev/null 2>&1 || fail "$command not found"
  done
  state_ready || fail "cannot use $state_dir"

  # The first local port nothing listens on and no other session holds; the
  # file is created only if it does not exist yet, so two sessions starting
  # together never share one.
  for (( port = FIRST_PORT; port <= LAST_PORT; port++ )); do
    file="$state_dir/$port"
    listening "$port" && continue
    ( set -C; : >"$file" ) 2>/dev/null && break
  done
  (( port <= LAST_PORT )) || fail "no free local port from $FIRST_PORT to $LAST_PORT"

  started=$(date +%s)
  phase=tunnel
  trap cleanup EXIT
  trap 'exit 0' TERM INT HUP
  write_state tunnel 0 ""

  # BatchMode keeps ssh from asking for a password or a host key nobody can
  # answer; the 1Password agent still signs, and may take a while to be
  # approved, hence the long wait for the forward. The connection is the
  # session's own (no shared master to hold the forward after it ends, no
  # fork to the background away from ssh_pid), and the forward listens on
  # loopback whatever GatewayPorts says.
  ssh -N -n -S none -o ExitOnForwardFailure=yes -o ForkAfterAuthentication=no \
    -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -L "localhost:$port:localhost:$vnc" -- "$target" 2>"$file.log" &
  ssh_pid=$!

  for (( i = 0; i < TUNNEL_TIMEOUT * 10; i++ )); do
    listening "$port" && break
    if ! kill -0 "$ssh_pid" 2>/dev/null; then
      ssh_pid=""
      message=$(grep -v '^[[:space:]]*$' "$file.log" 2>/dev/null | tail -n 1)
      phase=failed
      write_state failed 0 "${message:-ssh closed before the tunnel was ready}"
      exit 0
    fi
    sleep 0.1
  done
  if ! listening "$port"; then
    phase=failed
    write_state failed 0 "the tunnel was not ready after $TUNNEL_TIMEOUT seconds"
    exit 0
  fi

  vncviewer "localhost::$port" 2>>"$file.log" &
  viewer_pid=$!
  for (( i = 0; i < VIEWER_GRACE; i++ )); do
    if ! kill -0 "$viewer_pid" 2>/dev/null; then
      viewer_pid=""
      message=$(grep -v '^[[:space:]]*$' "$file.log" 2>/dev/null | tail -n 1)
      phase=failed
      write_state failed 0 "${message:-the viewer closed as it started}"
      exit 0
    fi
    sleep 0.1
  done
  phase=open
  write_state open "$viewer_pid" ""
  wait "$viewer_pid"
  viewer_pid=""
}

close() {
  local started pid
  [[ $1 =~ ^[0-9]+$ ]] || fail "local port required"
  file="$state_dir/$1"
  [[ -f $file ]] || fail "no session on port $1"
  IFS=$'\t' read -r _ _ started _ pid _ <"$file"
  # The widget names the session it means by when it started, so a Close
  # left on screen never stops a newer session on the same port.
  [[ -z $2 || $2 == "$started" ]] || fail "the session on port $1 already ended"
  # Its supervisor is already gone: nothing is left to stop.
  if ! supervisor "$pid"; then
    rm -f "$file" "$file.log"
    return 0
  fi
  kill -TERM "$pid" 2>/dev/null || fail "could not close the session on port $1"
}

dismiss() {
  [[ $1 =~ ^[0-9]+$ ]] || fail "local port required"
  file="$state_dir/$1"
  [[ -f $file ]] || return 0
  IFS=$'\t' read -r _ _ _ phase _ <"$file"
  [[ $phase == failed ]] || fail "the session on port $1 is still running"
  rm -f "$file" "$file.log"
}

# The Host names of ~/.ssh/config and the names in ~/.ssh/known_hosts, the
# config's first when both have one, sorted and at most MAX_HOSTS. Patterns,
# hashed or marked known_hosts lines, entries on another port ([host]:port,
# which a plain ssh to the name would miss), addresses, localhost and code
# hosts are left out.
hosts() {
  local ssh_dir="$HOME/.ssh" key rest fields name source
  {
    if [[ -r $ssh_dir/config ]]; then
      while read -r key rest; do
        [[ ${key,,} == host ]] || continue
        read -r -a fields <<<"$rest"
        for name in "${fields[@]}"; do printf '%s\tconfig\n' "$name"; done
      done <"$ssh_dir/config"
    fi
    if [[ -r $ssh_dir/known_hosts ]]; then
      while read -r key _; do
        [[ $key == @* || $key == \|* ]] && continue
        IFS=, read -r -a fields <<<"$key"
        for name in "${fields[@]}"; do printf '%s\tknown_hosts\n' "$name"; done
      done <"$ssh_dir/known_hosts"
    fi
  } | while IFS=$'\t' read -r name source; do
    [[ $name =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || continue
    [[ $name =~ ^[0-9.]+$ || ${name,,} == localhost ]] && continue
    [[ $CODE_HOSTS == *" ${name,,} "* ]] && continue
    printf '%s\t%s\n' "$name" "$source"
  done | sort -s -t $'\t' -k1,1 -u | head -n "$MAX_HOSTS" | while IFS=$'\t' read -r name source; do
    printf 'host\t%s\t%s\n' "$name" "$source"
  done
}

case "${1:-}" in
  check)
    shift
    check "$@"
    ;;
  list)
    list
    ;;
  session)
    session "${2:-}" "${3:-}"
    ;;
  close)
    close "${2:-}" "${3:-}"
    ;;
  dismiss)
    dismiss "${2:-}"
    ;;
  hosts)
    hosts
    ;;
  *)
    echo "Usage: remote.sh check TARGET... | list | session TARGET PORT | close LOCAL-PORT [STARTED] | dismiss LOCAL-PORT | hosts" >&2
    exit 1
    ;;
esac
