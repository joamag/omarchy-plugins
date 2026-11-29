.pragma library

// Pure helpers for the Remote desktops widget: the machines setting and the
// quick connect field, what remote.sh reports about checks and sessions, the
// machines table's order, and the strings the bar, tooltip and popup share.

var ICON = "󰢹"

// The VNC server's port on a machine when its entry names none.
var DEFAULT_PORT = 5900

// [user@]host with no spaces, quotes or leading dash, the only shape
// remote.sh accepts, so a machine never turns into an ssh option or shell
// syntax on its way to the script.
var USER_PATTERN = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/
var HOST_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

// Columns of the machines table, left to right, each sorting by its key.
var COLUMNS = [
  { key: "host", label: "Machine" },
  { key: "group", label: "Group" },
  { key: "user", label: "User" },
  { key: "port", label: "Port" },
  { key: "ping", label: "Ping" }
]

// A session that has not reached its tunnel after this long is given up on:
// the supervisor never started.
var PENDING_TIMEOUT_MS = 15000

var INVALID_ENTRY_TEXT = "Use host, user@host or user@host:port"

// The panel the popup opens on while no machine is set up.
var WELCOME_TITLE = "Connect to your first machine"
var WELCOME_TEXT = "Open the desktop of a computer you reach over SSH, through a tunnel that closes with the viewer. The machine needs a VNC server, on port 5900 unless its entry says another."

// One entry of the machines setting or the quick connect field,
// "[user@]host[:port]", the port being the VNC server's on that machine.
// Anything else is null.
function parseMachine(text) {
  var m = /^(?:([^@\s]+)@)?([^@:\s]+)(?::(\d{1,5}))?$/.exec(String(text || "").trim())
  if (!m) return null
  var user = m[1] || ""
  var host = m[2]
  var port = m[3] !== undefined ? Number(m[3]) : DEFAULT_PORT
  if (user !== "" && !USER_PATTERN.test(user)) return null
  if (!HOST_PATTERN.test(host) || port < 1 || port > 65535) return null
  var target = user !== "" ? user + "@" + host : host
  return { key: target + ":" + port, target: target, user: user, host: host, port: port, group: groupOf(host) }
}

// The domain a machine sits in, ".hive" for hgomes.hive; none for a bare
// name or an IP address.
function groupOf(host) {
  var s = String(host || "")
  if (/^[0-9.]+$/.test(s)) return ""
  var dot = s.lastIndexOf(".")
  return dot > 0 && dot < s.length - 1 ? s.slice(dot) : ""
}

// The machines setting: entries separated by commas or spaces, in the order
// written, the ones that do not parse and repeats left out.
function parseMachines(text) {
  var out = []
  var seen = {}
  var parts = String(text || "").split(/[\s,]+/)
  for (var i = 0; i < parts.length; i++) {
    var machine = parseMachine(parts[i])
    if (!machine || seen[machine.key]) continue
    seen[machine.key] = true
    out.push(machine)
  }
  return out
}

// The entry for a machine as the setting spells it, the port only when it is
// not the default.
function formatMachine(machine) {
  return machine.target + (machine.port !== DEFAULT_PORT ? ":" + machine.port : "")
}

// The machines setting with one more entry at the end, as written so far;
// unchanged when the machine is already there.
function addMachine(text, machine) {
  var current = String(text || "").trim()
  var list = parseMachines(current)
  for (var i = 0; i < list.length; i++) if (list[i].key === machine.key) return current
  current = current.replace(/[\s,]+$/, "")
  return current === "" ? formatMachine(machine) : current + ", " + formatMachine(machine)
}

// The targets to check, each once: two entries for one machine on different
// VNC ports share their SSH check.
function checkTargets(machines) {
  var out = []
  for (var i = 0; i < machines.length; i++) if (out.indexOf(machines[i].target) < 0) out.push(machines[i].target)
  return out
}

// remote.sh check emits "machine<TAB>target<TAB>online|offline|proxied<TAB>
// ms" per machine; read into { target: { state, ms } }.
function parseCheck(raw) {
  var out = {}
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i].split("\t")
    if (parts[0] !== "machine" || parts.length < 3) continue
    if (parts[2] !== "online" && parts[2] !== "offline" && parts[2] !== "proxied") continue
    var ms = parts[2] === "online" && /^\d+$/.test(parts[3] || "") ? Number(parts[3]) : null
    out[parts[1]] = { state: parts[2], ms: ms }
  }
  return out
}

// remote.sh list emits "state<TAB>value", "missing<TAB>command" when a tool
// is not installed, then one "session<TAB>local-port<TAB>target<TAB>vnc-port
// <TAB>started<TAB>phase<TAB>viewer-pid<TAB>message" per session.
function parseList(raw) {
  var out = { state: "error", missing: "", sessions: [] }
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    if (line === "") continue
    var parts = line.split("\t")
    if (parts[0] === "session") {
      if (parts.length < 7 || !/^\d+$/.test(parts[1]) || !/^\d+$/.test(parts[3])) continue
      out.sessions.push({
        port: Number(parts[1]),
        target: parts[2],
        vncPort: Number(parts[3]),
        started: /^\d+$/.test(parts[4]) ? Number(parts[4]) * 1000 : 0,
        phase: parts[5],
        viewerPid: /^\d+$/.test(parts[6]) ? Number(parts[6]) : 0,
        message: parts.slice(7).join(" "),
        key: parts[2] + ":" + Number(parts[3])
      })
    } else if (parts[0] === "state") {
      out.state = parts[1] || "error"
    } else if (parts[0] === "missing") {
      out.missing = parts[1] || ""
    }
  }
  out.sessions.sort(function(a, b) { return a.started - b.started || a.port - b.port })
  return out
}

// The close and dismiss actions print "error<TAB>message" on failure and
// nothing on success.
function actionError(raw) {
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i].split("\t")
    if (parts[0] === "error") return parts.slice(1).join(" ") || "remote.sh failed"
  }
  return ""
}

// An own entry of a map keyed by names the user wrote, so an alias such as
// "constructor" is never mistaken for what every object inherits.
function has(map, key) {
  return !!map && Object.prototype.hasOwnProperty.call(map, key)
}

// What the last check found for a target, or null.
function checkFor(checks, target) {
  return has(checks, target) ? checks[target] : null
}

// remote.sh hosts emits "host<TAB>name<TAB>config|known_hosts" per host this
// user already reaches over SSH; each name once, the first source kept.
function parseHosts(raw) {
  var out = []
  var seen = {}
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i].split("\t")
    if (parts[0] !== "host" || parts.length < 3 || !HOST_PATTERN.test(parts[1]) || has(seen, parts[1])) continue
    seen[parts[1]] = true
    out.push({ name: parts[1], source: parts[2] === "config" ? "config" : "known_hosts" })
  }
  return out
}

function isOk(snapshot) {
  return !!snapshot && snapshot.state === "ok"
}

// Sessions whose viewer is up: the ones the bar counts.
function openCount(sessions) {
  return sessions.filter(function(s) { return s.phase === "open" }).length
}

// Sessions with a tunnel up or on its way, oldest first.
function activeSessions(snapshot) {
  if (!isOk(snapshot)) return []
  return snapshot.sessions.filter(function(s) { return s.phase !== "failed" })
}

function failedSessions(snapshot) {
  if (!isOk(snapshot)) return []
  return snapshot.sessions.filter(function(s) { return s.phase === "failed" })
}

function sessionFor(sessions, machine) {
  if (!machine) return null
  for (var i = 0; i < sessions.length; i++) if (sessions[i].key === machine.key) return sessions[i]
  return null
}

// open | connecting | checking | online | offline | proxied | unknown, in
// that order of precedence: a session says more than a check.
function machineState(machine, checks, sessions, pending, checking) {
  var session = sessionFor(sessions, machine)
  if (session) return session.phase === "open" ? "open" : "connecting"
  if (has(pending, machine.key)) return "connecting"
  if (checking) return "checking"
  var check = checkFor(checks, machine.target)
  return check ? check.state : "unknown"
}

function onlineCount(machines, checks) {
  var n = 0
  for (var i = 0; i < machines.length; i++) {
    var check = checkFor(checks, machines[i].target)
    if (check && check.state === "online") n++
  }
  return n
}

// What a column sorts on. Ping puts the fastest first and the machines that
// did not answer, or were not checked, last.
function sortValue(machine, key, checks) {
  if (key === "ping") {
    var check = checkFor(checks, machine.target)
    return check && check.state === "online" && check.ms !== null ? check.ms : Infinity
  }
  if (key === "port") return machine.port
  return String(machine[key] || "").toLowerCase()
}

// A sorted copy of the machines; ties fall back to the machine's name so the
// order is stable from one check to the next.
function sortMachines(machines, sort, checks) {
  var key = sort && sort.key ? sort.key : "host"
  var dir = sort && sort.dir < 0 ? -1 : 1
  return machines.slice().sort(function(a, b) {
    var va = sortValue(a, key, checks)
    var vb = sortValue(b, key, checks)
    if (va !== vb) {
      // Unchecked machines stay last whichever way ping is sorted.
      if (va === Infinity || vb === Infinity) return va === Infinity ? 1 : -1
      return (va < vb ? -1 : 1) * dir
    }
    return a.host < b.host ? -1 : (a.host > b.host ? 1 : a.port - b.port)
  })
}

// A click on a column header: the same column turns the order around, a new
// one sorts by it ascending.
function nextSort(sort, key) {
  if (sort && sort.key === key) return { key: key, dir: sort.dir < 0 ? 1 : -1 }
  return { key: key, dir: 1 }
}

// Elapsed time of a session, mm:ss under an hour and h:mm:ss after.
function elapsedText(started, now) {
  var total = Math.max(0, Math.floor((now - started) / 1000))
  var h = Math.floor(total / 3600)
  var m = Math.floor(total / 60) % 60
  var s = total % 60
  var mm = (m < 10 ? "0" : "") + m
  var ss = (s < 10 ? "0" : "") + s
  return h > 0 ? h + ":" + mm + ":" + ss : mm + ":" + ss
}

function hostOf(target) {
  var s = String(target || "")
  return s.slice(s.indexOf("@") + 1)
}

// "localhost:5901 → hgomes.hive:5900": where the viewer connects and where
// the tunnel lands.
function tunnelText(session) {
  return "localhost:" + session.port + " → " + hostOf(session.target) + ":" + session.vncPort
}

// The Ping column: the session's elapsed time while one is open, otherwise
// what the last check found.
function statusText(state, check, session, now) {
  switch (state) {
  // The row can see its state before its session while both update.
  case "open": return session ? elapsedText(session.started, now) : "open"
  case "connecting": return "connecting"
  case "checking": return "checking"
  case "online": return check && check.ms !== null ? check.ms + " ms" : "online"
  case "offline": return "offline"
  case "proxied": return "via proxy"
  default: return "–"
  }
}

// Headline for the popup when the sessions cannot be shown.
function stateTitle(snapshot) {
  if (snapshot && snapshot.state === "missing") {
    return snapshot.missing === "ssh" ? "OpenSSH is not installed" : "TigerVNC is not installed"
  }
  return snapshot && snapshot.state === "error" ? "Remote desktops error" : "Checking sessions"
}

function stateDetail(snapshot) {
  if (snapshot && snapshot.state === "missing") {
    return snapshot.missing === "ssh"
      ? "Install openssh to open tunnels to your machines."
      : "Install tigervnc for its vncviewer, which shows the remote desktops."
  }
  return snapshot && snapshot.state === "error" ? "remote.sh returned no data." : ""
}

function heroStatus(sessions, machines, checks, checking) {
  if (machines.length === 0 && sessions.length === 0) return "NO MACHINES"
  if (checking) return "CHECKING " + machines.length + " " + (machines.length === 1 ? "MACHINE" : "MACHINES")
  var parts = []
  var open = openCount(sessions)
  if (open > 0) parts.push(open + " OPEN")
  if (checks) parts.push(onlineCount(machines, checks) + " ONLINE")
  parts.push(machines.length + " " + (machines.length === 1 ? "MACHINE" : "MACHINES"))
  return parts.join(" · ")
}

function barText(openCount, vertical) {
  if (vertical || openCount < 1) return ICON
  return ICON + " " + openCount
}

function tooltip(openCount, machines, checks) {
  var parts = ["Remote desktops"]
  if (openCount > 0) parts.push(openCount + " open")
  if (checks) parts.push(onlineCount(machines, checks) + " of " + machines.length + " online")
  else parts.push(machines.length + " " + (machines.length === 1 ? "machine" : "machines"))
  return parts.join(" · ")
}

// POSIX single quotes around anything, for the commands the bar runs
// through bash.
function shellQuote(text) {
  return "'" + String(text).replace(/'/g, "'\\''") + "'"
}

// The detached supervisor for a machine; empty when the machine would not
// pass remote.sh's own check, so nothing malformed ever reaches the shell.
function sessionCommand(scriptPath, machine) {
  if (!machine || parseMachine(formatMachine(machine)) === null) return ""
  return shellQuote(scriptPath) + " session " + shellQuote(machine.target) + " " + machine.port
}

// Brings a session's viewer to the front through Hyprland.
function focusCommand(session) {
  if (!session || !(session.viewerPid > 0)) return ""
  return "hyprctl dispatch focuswindow pid:" + session.viewerPid
}

// The welcome panel shows while nothing is set up and nothing is open.
function shouldWelcome(machines, sessions) {
  return machines.length === 0 && sessions.length === 0
}

// The SSH hosts the welcome panel offers, each marked added once a machine
// of that name is in the setting.
function suggestionRows(hosts, machines) {
  return hosts.map(function(h) {
    var added = false
    for (var i = 0; i < machines.length; i++) if (machines[i].host === h.name) added = true
    return { name: h.name, source: h.source, added: added }
  })
}

function sourceText(source) {
  return source === "config" ? "ssh config" : "known hosts"
}

// A copy of a map with one key set, or removed when the value is undefined,
// so QML sees a new object and updates what depends on it.
function withEntry(map, key, value) {
  var out = {}
  for (var k in map) if (k !== key) out[k] = map[k]
  if (value !== undefined) out[key] = value
  return out
}

// Connections asked for but not open yet, keyed by machine, checked against
// the sessions remote.sh lists: the ones whose viewer is up are opened, the
// ones that failed or never started are over, and the rest still wait. Only
// a session started since the request answers it (to the second remote.sh
// keeps), so an older failure on the same machine never ends a retry.
function settlePending(pending, snapshot, now) {
  var out = { pending: {}, opened: [], failed: [], expired: [] }
  var sessions = isOk(snapshot) ? snapshot.sessions : []
  for (var key in pending) {
    var session = null
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].key === key && sessions[i].started >= pending[key] - 1000) session = sessions[i]
    }
    if (session && session.phase === "open") out.opened.push(key)
    else if (session && session.phase === "failed") out.failed.push(key)
    else if (!session && now - pending[key] > PENDING_TIMEOUT_MS) out.expired.push(key)
    else out.pending[key] = pending[key]
  }
  return out
}

// One key per row the keyboard cursor walks, in its order, so the cursor can
// stay on its row when rows come, go or move.
function cursorKeys(sessions, suggestions, rows) {
  var keys = []
  for (var i = 0; i < sessions.length; i++) keys.push("session:" + sessions[i].port + ":" + sessions[i].started)
  for (var j = 0; j < suggestions.length; j++) keys.push("host:" + suggestions[j].name)
  for (var k = 0; k < rows.length; k++) keys.push("machine:" + rows[k].key)
  return keys
}

function connectedText(session) {
  return "Connected to " + hostOf(session.target) + " · closing the viewer closes the tunnel"
}

function failedText(session) {
  return "Could not connect to " + hostOf(session.target) + (session.message !== "" ? ": " + session.message : "")
}

// A session that never showed up: its key is "target:port".
function notStartedText(key) {
  var s = String(key || "")
  var colon = s.lastIndexOf(":")
  return "Could not start a session to " + hostOf(colon > 0 ? s.slice(0, colon) : s)
}

function unreachableText(machine) {
  return machine.host + " did not answer over SSH: check that it is on and on the network"
}

function closedText(session) {
  return "Closed " + hostOf(session.target) + " and its tunnel"
}

function savedText(machine) {
  return "Connected to " + machine.host + " and saved " + formatMachine(machine) + " to your machines"
}

function addedText(machine) {
  return "Added " + formatMachine(machine) + " to your machines"
}
