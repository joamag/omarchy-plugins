// Tests for joamag.remote: Model.js in declaration order, then remote.sh.

const { describe, it } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const net = require("node:net")
const path = require("node:path")
const { loadModel, runScript, runScriptAsync, tmpdir, fakeCommand } = require("./helpers")

const Model = loadModel("joamag.remote")

const MACHINES = "joamag@hgomes.hive, pie2.hive, rasp4.hive, s4.hive, oak.home:5910, mafaldamagalhaes@mafalda.home, s1.home"
const machines = Model.parseMachines(MACHINES)
const byHost = Object.fromEntries(machines.map((m) => [m.host, m]))

const CHECK = [
  "machine\tjoamag@hgomes.hive\tonline\t18",
  "machine\tpie2.hive\toffline\t",
  "machine\trasp4.hive\tonline\t9",
  "machine\ts4.hive\tonline\t23",
  "machine\toak.home\tonline\t4",
  "machine\tmafaldamagalhaes@mafalda.home\tonline\t7",
  "machine\ts1.home\toffline\t",
].join("\n") + "\n"
const checks = Model.parseCheck(CHECK)

const LIST = [
  "state\tok",
  "session\t5902\toak.home\t5910\t1764410000\ttunnel\t0\t",
  "session\t5901\tjoamag@hgomes.hive\t5900\t1764409808\topen\t4242\t",
  "session\t5903\ts1.home\t5900\t1764410010\tfailed\t0\tssh: connect to host s1.home port 22: No route to host",
].join("\n") + "\n"
const listed = Model.parseList(LIST)
const sessions = Model.activeSessions(listed)

// Opens a TCP server on a free local port, closed after the test.
function listenTcp(t) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => socket.destroy())
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      t.after(() => new Promise((done) => server.close(done)))
      resolve(server.address().port)
    })
  })
}

// A local port nothing listens on: taken from the kernel, then let go.
function closedPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// Whether a process signalled to stop has gone within a couple of seconds.
async function gone(pid) {
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((done) => setTimeout(done, 50))
  return !alive(pid)
}

describe("parseMachine", () => {
  it("reads host, user@host and a VNC port", () => {
    assert.deepEqual(Model.parseMachine("joamag@hgomes.hive"), {
      key: "joamag@hgomes.hive:5900",
      target: "joamag@hgomes.hive",
      user: "joamag",
      host: "hgomes.hive",
      port: 5900,
      group: ".hive",
    })
    assert.deepEqual(Model.parseMachine("  oak.home:5910 "), {
      key: "oak.home:5910",
      target: "oak.home",
      user: "",
      host: "oak.home",
      port: 5910,
      group: ".home",
    })
  })

  it("refuses anything that could become an ssh option or shell syntax", () => {
    for (const text of ["", "   ", "-oProxyCommand=x", "joamag@-host", "-user@host", "host;rm", "a b", "it's.home", "$(id).hive", "user@@host", "host:", "host:0", "host:65536", "host:123456", "user@host:5900:1", null, undefined]) {
      assert.equal(Model.parseMachine(text), null, String(text))
    }
  })
})

describe("groupOf", () => {
  it("takes the last domain label, none for bare names, addresses or a trailing dot", () => {
    assert.equal(Model.groupOf("hgomes.hive"), ".hive")
    assert.equal(Model.groupOf("a.b.home"), ".home")
    assert.equal(Model.groupOf("mafalda"), "")
    assert.equal(Model.groupOf("192.168.1.5"), "")
    assert.equal(Model.groupOf("odd."), "")
    assert.equal(Model.groupOf(""), "")
    assert.equal(Model.groupOf(undefined), "")
  })
})

describe("parseMachines", () => {
  it("keeps the written order and splits on commas and spaces", () => {
    assert.deepEqual(machines.map((m) => m.key), [
      "joamag@hgomes.hive:5900",
      "pie2.hive:5900",
      "rasp4.hive:5900",
      "s4.hive:5900",
      "oak.home:5910",
      "mafaldamagalhaes@mafalda.home:5900",
      "s1.home:5900",
    ])
    assert.deepEqual(Model.parseMachines("a.hive b.hive,\n c.hive").map((m) => m.host), ["a.hive", "b.hive", "c.hive"])
  })

  it("drops entries that do not parse and repeats", () => {
    assert.deepEqual(Model.parseMachines("a.hive, -bad, a.hive, a.hive:5901, ,,").map((m) => m.key), ["a.hive:5900", "a.hive:5901"])
    assert.deepEqual(Model.parseMachines(""), [])
    assert.deepEqual(Model.parseMachines(null), [])
  })
})

describe("formatMachine", () => {
  it("writes the port only when it is not the default", () => {
    assert.equal(Model.formatMachine(byHost["hgomes.hive"]), "joamag@hgomes.hive")
    assert.equal(Model.formatMachine(byHost["oak.home"]), "oak.home:5910")
  })
})

describe("addMachine", () => {
  it("appends to what was written, after any trailing separator", () => {
    assert.equal(Model.addMachine("a.hive", Model.parseMachine("me@b.home:5911")), "a.hive, me@b.home:5911")
    assert.equal(Model.addMachine("a.hive,  ", Model.parseMachine("b.home")), "a.hive, b.home")
    assert.equal(Model.addMachine("", Model.parseMachine("b.home")), "b.home")
    assert.equal(Model.addMachine(undefined, Model.parseMachine("b.home")), "b.home")
  })

  it("leaves the setting alone when the machine is already there", () => {
    assert.equal(Model.addMachine(MACHINES, Model.parseMachine("oak.home:5910")), MACHINES)
    assert.equal(Model.addMachine(MACHINES, Model.parseMachine("oak.home")), MACHINES + ", oak.home")
  })
})

describe("checkTargets", () => {
  it("lists each target once, whatever its VNC ports", () => {
    assert.deepEqual(Model.checkTargets(Model.parseMachines("a.hive, a.hive:5901, me@a.hive")), ["a.hive", "me@a.hive"])
    assert.equal(Model.checkTargets(machines).length, 7)
    assert.deepEqual(Model.checkTargets([]), [])
  })
})

describe("parseCheck", () => {
  it("reads online machines with their time and offline ones without", () => {
    assert.deepEqual(checks["joamag@hgomes.hive"], { state: "online", ms: 18 })
    assert.deepEqual(checks["pie2.hive"], { state: "offline", ms: null })
    assert.equal(Object.keys(checks).length, 7)
  })

  it("reads a machine behind a proxy, which has no time", () => {
    assert.deepEqual(Model.parseCheck("machine\tjump.hive\tproxied\t\n"), { "jump.hive": { state: "proxied", ms: null } })
  })

  it("skips lines it does not know and a time that is not a number", () => {
    const parsed = Model.parseCheck("noise\nmachine\ta.hive\tmaybe\t3\nmachine\tb.hive\nmachine\tc.hive\tonline\tfast\n")
    assert.deepEqual(parsed, { "c.hive": { state: "online", ms: null } })
    assert.deepEqual(Model.parseCheck(""), {})
    assert.deepEqual(Model.parseCheck(null), {})
  })
})

describe("parseList", () => {
  it("reads the sessions, oldest first, with their keys and times in milliseconds", () => {
    assert.equal(listed.state, "ok")
    assert.deepEqual(listed.sessions.map((s) => s.port), [5901, 5902, 5903])
    assert.deepEqual(listed.sessions[0], {
      port: 5901,
      target: "joamag@hgomes.hive",
      vncPort: 5900,
      started: 1764409808000,
      phase: "open",
      viewerPid: 4242,
      message: "",
      key: "joamag@hgomes.hive:5900",
    })
    assert.equal(listed.sessions[2].message, "ssh: connect to host s1.home port 22: No route to host")
  })

  it("keeps a message with tabs and skips malformed sessions", () => {
    const parsed = Model.parseList("state\tok\nsession\t5901\ta.hive\t5900\tsoon\tfailed\tnope\tbad\tthing\nsession\tx\ta.hive\t5900\t1\topen\t1\t\nsession\t5902\ta.hive\n")
    assert.equal(parsed.sessions.length, 1)
    assert.equal(parsed.sessions[0].message, "bad thing")
    assert.equal(parsed.sessions[0].started, 0)
    assert.equal(parsed.sessions[0].viewerPid, 0)
  })

  it("orders sessions started together by local port", () => {
    const parsed = Model.parseList("state\tok\nsession\t5904\ta.hive\t5900\t9\topen\t1\t\nsession\t5903\tb.hive\t5900\t9\topen\t2\t\n")
    assert.deepEqual(parsed.sessions.map((s) => s.port), [5903, 5904])
  })

  it("reads a missing tool, and falls back to an error with nothing usable", () => {
    assert.deepEqual(Model.parseList("state\tmissing\nmissing\tvncviewer\n"), { state: "missing", missing: "vncviewer", sessions: [] })
    assert.deepEqual(Model.parseList(""), { state: "error", missing: "", sessions: [] })
    assert.equal(Model.parseList("state\t\nmissing\t").state, "error")
  })
})

describe("actionError", () => {
  it("returns the message of the first error line, nothing on success", () => {
    assert.equal(Model.actionError("error\tno session on port 5909\n"), "no session on port 5909")
    assert.equal(Model.actionError("noise\nerror\ta\tb\n"), "a b")
    assert.equal(Model.actionError("error\t\n"), "remote.sh failed")
    assert.equal(Model.actionError(""), "")
    assert.equal(Model.actionError(undefined), "")
  })
})

describe("has", () => {
  it("sees own entries only, never what every object inherits", () => {
    assert.equal(Model.has({ a: 0 }, "a"), true)
    assert.equal(Model.has({}, "constructor"), false)
    assert.equal(Model.has({}, "toString"), false)
    assert.equal(Model.has(null, "a"), false)
  })
})

describe("checkFor", () => {
  it("returns the check of a target, null for one never checked", () => {
    assert.deepEqual(Model.checkFor(checks, "oak.home"), { state: "online", ms: 4 })
    assert.equal(Model.checkFor(checks, "new.home"), null)
    assert.equal(Model.checkFor(checks, "toString"), null)
    assert.equal(Model.checkFor(null, "oak.home"), null)
  })
})

describe("parseHosts", () => {
  it("reads each host once with where it was found first", () => {
    const parsed = Model.parseHosts("host\tdesk.home\tconfig\nhost\tdesk.home\tknown_hosts\nhost\tnas.hive\tknown_hosts\nhost\tpi\tsomething\n")
    assert.deepEqual(parsed, [
      { name: "desk.home", source: "config" },
      { name: "nas.hive", source: "known_hosts" },
      { name: "pi", source: "known_hosts" },
    ])
  })

  it("keeps aliases named like what every object inherits", () => {
    assert.deepEqual(Model.parseHosts("host\tconstructor\tconfig\nhost\ttoString\tconfig\nhost\tconstructor\tknown_hosts\n").map((h) => h.name), ["constructor", "toString"])
  })

  it("skips names remote.sh would refuse and lines it does not know", () => {
    assert.deepEqual(Model.parseHosts("host\t-oProxyCommand=x\tconfig\nhost\tbad name\tconfig\nhost\tshort\nnoise\n"), [])
    assert.deepEqual(Model.parseHosts(""), [])
    assert.deepEqual(Model.parseHosts(undefined), [])
  })
})

describe("isOk", () => {
  it("requires the ok state", () => {
    assert.equal(Model.isOk(listed), true)
    assert.equal(Model.isOk(Model.parseList("state\tmissing\n")), false)
    assert.equal(Model.isOk(null), false)
  })
})

describe("openCount", () => {
  it("counts the sessions whose viewer is up, not the ones still opening", () => {
    assert.equal(Model.openCount(sessions), 1)
    assert.equal(Model.openCount([]), 0)
  })
})

describe("activeSessions", () => {
  it("keeps the sessions that are open or opening", () => {
    assert.deepEqual(sessions.map((s) => s.port), [5901, 5902])
    assert.deepEqual(Model.activeSessions(null), [])
  })
})

describe("failedSessions", () => {
  it("keeps only the failed ones", () => {
    assert.deepEqual(Model.failedSessions(listed).map((s) => s.port), [5903])
    assert.deepEqual(Model.failedSessions(Model.parseList("")), [])
  })
})

describe("sessionFor", () => {
  it("matches a machine by target and VNC port", () => {
    assert.equal(Model.sessionFor(sessions, byHost["hgomes.hive"]).port, 5901)
    assert.equal(Model.sessionFor(sessions, byHost["oak.home"]).port, 5902)
    assert.equal(Model.sessionFor(sessions, Model.parseMachine("oak.home")), null)
    assert.equal(Model.sessionFor(sessions, null), null)
  })
})

describe("machineState", () => {
  it("puts sessions before checks", () => {
    assert.equal(Model.machineState(byHost["hgomes.hive"], checks, sessions, {}, false), "open")
    assert.equal(Model.machineState(byHost["oak.home"], checks, sessions, {}, true), "connecting")
    assert.equal(Model.machineState(byHost["rasp4.hive"], checks, sessions, { "rasp4.hive:5900": 1 }, true), "connecting")
  })

  it("reports the running check, then what it found", () => {
    assert.equal(Model.machineState(byHost["rasp4.hive"], checks, sessions, {}, true), "checking")
    assert.equal(Model.machineState(byHost["rasp4.hive"], checks, sessions, {}, false), "online")
    assert.equal(Model.machineState(byHost["s1.home"], checks, sessions, null, false), "offline")
    assert.equal(Model.machineState(byHost["s1.home"], null, [], null, false), "unknown")
    assert.equal(Model.machineState(Model.parseMachine("new.hive"), checks, [], {}, false), "unknown")
    assert.equal(Model.machineState(Model.parseMachine("jump.hive"), { "jump.hive": { state: "proxied", ms: null } }, [], {}, false), "proxied")
    assert.equal(Model.machineState(Model.parseMachine("toString"), {}, [], {}, false), "unknown")
  })
})

describe("onlineCount", () => {
  it("counts the machines the check found online", () => {
    assert.equal(Model.onlineCount(machines, checks), 5)
    assert.equal(Model.onlineCount(machines, null), 0)
    assert.equal(Model.onlineCount([], checks), 0)
  })
})

describe("sortValue", () => {
  it("sorts text case-insensitively, ports as numbers and ping by time", () => {
    assert.equal(Model.sortValue(Model.parseMachine("Me@Big.Hive"), "user", checks), "me")
    assert.equal(Model.sortValue(byHost["oak.home"], "port", checks), 5910)
    assert.equal(Model.sortValue(byHost["oak.home"], "ping", checks), 4)
    assert.equal(Model.sortValue(byHost["s1.home"], "ping", checks), Infinity)
    assert.equal(Model.sortValue(byHost["oak.home"], "ping", null), Infinity)
    assert.equal(Model.sortValue(byHost["oak.home"], "ping", { "oak.home": { state: "online", ms: null } }), Infinity)
  })
})

describe("sortMachines", () => {
  it("sorts by name by default without touching the list it was given", () => {
    const before = machines.map((m) => m.host)
    assert.deepEqual(Model.sortMachines(machines, null, checks).map((m) => m.host), ["hgomes.hive", "mafalda.home", "oak.home", "pie2.hive", "rasp4.hive", "s1.home", "s4.hive"])
    assert.deepEqual(machines.map((m) => m.host), before)
  })

  it("turns around, and breaks ties by name", () => {
    assert.deepEqual(Model.sortMachines(machines, { key: "host", dir: -1 }, checks).map((m) => m.host)[0], "s4.hive")
    assert.deepEqual(Model.sortMachines(machines, { key: "group", dir: 1 }, checks).map((m) => m.host), ["hgomes.hive", "pie2.hive", "rasp4.hive", "s4.hive", "mafalda.home", "oak.home", "s1.home"])
    assert.deepEqual(Model.sortMachines(machines, { key: "port", dir: -1 }, checks).map((m) => m.host)[0], "oak.home")
    const sameHost = Model.parseMachines("a.hive:5902, a.hive:5901")
    assert.deepEqual(Model.sortMachines(sameHost, { key: "host", dir: 1 }, {}).map((m) => m.port), [5901, 5902])
  })

  it("keeps machines without a time last whichever way ping sorts", () => {
    assert.deepEqual(Model.sortMachines(machines, { key: "ping", dir: 1 }, checks).map((m) => m.host), ["oak.home", "mafalda.home", "rasp4.hive", "hgomes.hive", "s4.hive", "pie2.hive", "s1.home"])
    assert.deepEqual(Model.sortMachines(machines, { key: "ping", dir: -1 }, checks).map((m) => m.host), ["s4.hive", "hgomes.hive", "rasp4.hive", "mafalda.home", "oak.home", "pie2.hive", "s1.home"])
  })
})

describe("nextSort", () => {
  it("reverses the column already sorted and starts a new one ascending", () => {
    assert.deepEqual(Model.nextSort({ key: "host", dir: 1 }, "host"), { key: "host", dir: -1 })
    assert.deepEqual(Model.nextSort({ key: "host", dir: -1 }, "host"), { key: "host", dir: 1 })
    assert.deepEqual(Model.nextSort({ key: "host", dir: -1 }, "ping"), { key: "ping", dir: 1 })
    assert.deepEqual(Model.nextSort(null, "user"), { key: "user", dir: 1 })
  })
})

describe("elapsedText", () => {
  it("writes mm:ss under an hour and h:mm:ss after, never negative", () => {
    assert.equal(Model.elapsedText(0, 192000), "03:12")
    assert.equal(Model.elapsedText(0, 3723000), "1:02:03")
    assert.equal(Model.elapsedText(0, 999), "00:00")
    assert.equal(Model.elapsedText(5000, 0), "00:00")
  })
})

describe("hostOf", () => {
  it("drops the user", () => {
    assert.equal(Model.hostOf("joamag@hgomes.hive"), "hgomes.hive")
    assert.equal(Model.hostOf("oak.home"), "oak.home")
    assert.equal(Model.hostOf(undefined), "")
  })
})

describe("tunnelText", () => {
  it("shows where the viewer connects and where the tunnel lands", () => {
    assert.equal(Model.tunnelText(sessions[0]), "localhost:5901 → hgomes.hive:5900")
  })
})

describe("statusText", () => {
  it("writes each state for the Ping column", () => {
    assert.equal(Model.statusText("open", null, sessions[0], 1764409808000 + 192000), "03:12")
    assert.equal(Model.statusText("open", null, null, 0), "open")
    assert.equal(Model.statusText("connecting"), "connecting")
    assert.equal(Model.statusText("checking"), "checking")
    assert.equal(Model.statusText("online", checks["oak.home"]), "4 ms")
    assert.equal(Model.statusText("online", { state: "online", ms: null }), "online")
    assert.equal(Model.statusText("online", null), "online")
    assert.equal(Model.statusText("offline"), "offline")
    assert.equal(Model.statusText("proxied"), "via proxy")
    assert.equal(Model.statusText("unknown"), "–")
  })
})

describe("stateTitle", () => {
  it("names the missing tool or the failing state", () => {
    assert.equal(Model.stateTitle(Model.parseList("state\tmissing\nmissing\tvncviewer\n")), "TigerVNC is not installed")
    assert.equal(Model.stateTitle(Model.parseList("state\tmissing\nmissing\tssh\n")), "OpenSSH is not installed")
    assert.equal(Model.stateTitle(Model.parseList("")), "Remote desktops error")
    assert.equal(Model.stateTitle(null), "Checking sessions")
  })
})

describe("stateDetail", () => {
  it("says what to install, or nothing to add", () => {
    assert.match(Model.stateDetail(Model.parseList("state\tmissing\nmissing\tvncviewer\n")), /tigervnc/)
    assert.match(Model.stateDetail(Model.parseList("state\tmissing\nmissing\tssh\n")), /openssh/)
    assert.equal(Model.stateDetail(Model.parseList("")), "remote.sh returned no data.")
    assert.equal(Model.stateDetail(null), "")
  })
})

describe("heroStatus", () => {
  it("summarises sessions, the check and the machines", () => {
    assert.equal(Model.heroStatus(sessions, machines, checks, false), "1 OPEN · 5 ONLINE · 7 MACHINES")
    assert.equal(Model.heroStatus(sessions.slice(1), machines, checks, false), "5 ONLINE · 7 MACHINES")
    assert.equal(Model.heroStatus([], machines, null, false), "7 MACHINES")
    assert.equal(Model.heroStatus(sessions, machines, checks, true), "CHECKING 7 MACHINES")
    assert.equal(Model.heroStatus([], machines.slice(0, 1), null, true), "CHECKING 1 MACHINE")
    assert.equal(Model.heroStatus([], machines.slice(0, 1), {}, false), "0 ONLINE · 1 MACHINE")
    assert.equal(Model.heroStatus([], [], null, false), "NO MACHINES")
    assert.equal(Model.heroStatus(sessions, [], {}, false), "1 OPEN · 0 ONLINE · 0 MACHINES")
  })
})

describe("barText", () => {
  it("adds the open count only when there is one and the bar is horizontal", () => {
    assert.equal(Model.barText(0, false), Model.ICON)
    assert.equal(Model.barText(2, false), Model.ICON + " 2")
    assert.equal(Model.barText(2, true), Model.ICON)
  })
})

describe("tooltip", () => {
  it("describes open sessions and the last check", () => {
    assert.equal(Model.tooltip(0, machines, null), "Remote desktops · 7 machines")
    assert.equal(Model.tooltip(0, machines.slice(0, 1), null), "Remote desktops · 1 machine")
    assert.equal(Model.tooltip(2, machines, checks), "Remote desktops · 2 open · 5 of 7 online")
  })
})

describe("shellQuote", () => {
  it("quotes anything for bash, single quotes included", () => {
    assert.equal(Model.shellQuote("/a b/remote.sh"), "'/a b/remote.sh'")
    assert.equal(Model.shellQuote("it's"), "'it'\\''s'")
    assert.equal(Model.shellQuote(5900), "'5900'")
  })
})

describe("sessionCommand", () => {
  it("quotes the script and the target", () => {
    assert.equal(Model.sessionCommand("/opt/my plugins/remote.sh", byHost["hgomes.hive"]), "'/opt/my plugins/remote.sh' session 'joamag@hgomes.hive' 5900")
    assert.equal(Model.sessionCommand("/r.sh", byHost["oak.home"]), "'/r.sh' session 'oak.home' 5910")
  })

  it("builds nothing for a machine remote.sh would refuse", () => {
    assert.equal(Model.sessionCommand("/r.sh", null), "")
    assert.equal(Model.sessionCommand("/r.sh", { target: "x; rm -rf ~", port: 5900 }), "")
    assert.equal(Model.sessionCommand("/r.sh", { target: "a.hive", port: 70000 }), "")
  })
})

describe("focusCommand", () => {
  it("focuses the viewer's window by pid, nothing without one", () => {
    assert.equal(Model.focusCommand(sessions[0]), "hyprctl dispatch focuswindow pid:4242")
    assert.equal(Model.focusCommand(sessions[1]), "")
    assert.equal(Model.focusCommand(null), "")
  })
})

describe("shouldWelcome", () => {
  it("welcomes only with no machine set up and no session open", () => {
    assert.equal(Model.shouldWelcome([], []), true)
    assert.equal(Model.shouldWelcome(machines, []), false)
    assert.equal(Model.shouldWelcome([], sessions), false)
  })
})

describe("suggestionRows", () => {
  it("marks the hosts the machines setting already has, by name", () => {
    const hosts = Model.parseHosts("host\thgomes.hive\tknown_hosts\nhost\tnew.home\tconfig\n")
    assert.deepEqual(Model.suggestionRows(hosts, machines), [
      { name: "hgomes.hive", source: "known_hosts", added: true },
      { name: "new.home", source: "config", added: false },
    ])
    assert.deepEqual(Model.suggestionRows(hosts, []).map((r) => r.added), [false, false])
    assert.deepEqual(Model.suggestionRows([], machines), [])
  })
})

describe("sourceText", () => {
  it("names the file a host was found in", () => {
    assert.equal(Model.sourceText("config"), "ssh config")
    assert.equal(Model.sourceText("known_hosts"), "known hosts")
  })
})

describe("withEntry", () => {
  it("returns a copy with the key set or removed", () => {
    const map = { a: 1, b: 2 }
    assert.deepEqual(Model.withEntry(map, "c", 3), { a: 1, b: 2, c: 3 })
    assert.deepEqual(Model.withEntry(map, "a", undefined), { b: 2 })
    assert.deepEqual(Model.withEntry(map, "a", 0), { a: 0, b: 2 })
    assert.deepEqual(map, { a: 1, b: 2 })
    assert.deepEqual(Model.withEntry(null, "a", 1), { a: 1 })
  })
})

describe("settlePending", () => {
  const now = 1764410020000

  it("opens the ones whose viewer is up and ends the failed ones", () => {
    // Each asked for within the second its session started.
    const pending = { "joamag@hgomes.hive:5900": 1764409808400, "oak.home:5910": 1764410000000, "s1.home:5900": 1764410010900 }
    assert.deepEqual(Model.settlePending(pending, listed, now), {
      pending: { "oak.home:5910": 1764410000000 },
      opened: ["joamag@hgomes.hive:5900"],
      failed: ["s1.home:5900"],
      expired: [],
    })
  })

  it("keeps a retry waiting when the only session listed for it is an older failure", () => {
    const pending = { "s1.home:5900": 1764410012000 }
    assert.deepEqual(Model.settlePending(pending, listed, now), { pending, opened: [], failed: [], expired: [] })
  })

  it("waits for a session that has not shown up yet, then gives up on it", () => {
    const pending = { "pie2.hive:5900": now - 1000, "s4.hive:5900": now - Model.PENDING_TIMEOUT_MS - 1 }
    assert.deepEqual(Model.settlePending(pending, listed, now), { pending: { "pie2.hive:5900": now - 1000 }, opened: [], failed: [], expired: ["s4.hive:5900"] })
    // A listing that failed tells nothing: the sessions count as not there yet.
    assert.deepEqual(Model.settlePending({ "pie2.hive:5900": now }, Model.parseList(""), now).pending, { "pie2.hive:5900": now })
  })
})

describe("cursorKeys", () => {
  it("names every row the cursor walks, in its order, by what it is", () => {
    const suggestions = Model.suggestionRows(Model.parseHosts("host\tnew.home\tconfig\n"), machines)
    assert.deepEqual(Model.cursorKeys(sessions, suggestions, machines.slice(0, 2)), [
      "session:5901:1764409808000",
      "session:5902:1764410000000",
      "host:new.home",
      "machine:joamag@hgomes.hive:5900",
      "machine:pie2.hive:5900",
    ])
    assert.deepEqual(Model.cursorKeys([], [], []), [])
  })
})

describe("connectedText", () => {
  it("names the machine and what closes the tunnel", () => {
    assert.equal(Model.connectedText(sessions[0]), "Connected to hgomes.hive · closing the viewer closes the tunnel")
  })
})

describe("failedText", () => {
  it("adds what ssh said when it said something", () => {
    assert.equal(Model.failedText(listed.sessions[2]), "Could not connect to s1.home: ssh: connect to host s1.home port 22: No route to host")
    assert.equal(Model.failedText({ target: "a.hive", message: "" }), "Could not connect to a.hive")
  })
})

describe("notStartedText", () => {
  it("names the host of the machine key", () => {
    assert.equal(Model.notStartedText("joamag@hgomes.hive:5900"), "Could not start a session to hgomes.hive")
    assert.equal(Model.notStartedText("odd"), "Could not start a session to odd")
  })
})

describe("unreachableText", () => {
  it("says the machine did not answer", () => {
    assert.equal(Model.unreachableText(byHost["s1.home"]), "s1.home did not answer over SSH: check that it is on and on the network")
  })
})

describe("closedText", () => {
  it("names the machine", () => {
    assert.equal(Model.closedText(sessions[0]), "Closed hgomes.hive and its tunnel")
  })
})

describe("savedText", () => {
  it("names the entry as the setting spells it", () => {
    assert.equal(Model.savedText(Model.parseMachine("me@new.home:5911")), "Connected to new.home and saved me@new.home:5911 to your machines")
  })
})

describe("addedText", () => {
  it("names the entry as the setting spells it", () => {
    assert.equal(Model.addedText(Model.parseMachine("desk.home")), "Added desk.home to your machines")
  })
})

describe("remote.sh", () => {
  // Stand-ins for ssh and vncviewer. ssh -G answers with FAKE_SSH_CONFIG;
  // anything else is a tunnel: it logs its pid and arguments, then listens on
  // the local port of its -L forward until killed, or prints FAKE_SSH_ERROR
  // and exits 255 when that is set. vncviewer logs its arguments and the
  // session's state file once it reads open, then lives for
  // FAKE_VIEWER_SECONDS, past the second remote.sh waits before it counts
  // the viewer as up; FAKE_VIEWER_ERROR makes it say that and exit at once.
  function fakes(t) {
    const dir = tmpdir(t)
    const state = path.join(dir, "state")
    fakeCommand(dir, "ssh", `
if [[ $1 == -G ]]; then
  printf '%s\\n' "$FAKE_SSH_CONFIG"
  exit 0
fi
printf 'ssh %s %s\\n' "$$" "$*" >> "$FAKE_LOG"
if [[ -n $FAKE_SSH_ERROR ]]; then
  printf '\\n%s\\n\\n' "$FAKE_SSH_ERROR" >&2
  exit 255
fi
for arg; do
  case "$arg" in localhost:*:localhost:*) forward=\${arg#localhost:}; port=\${forward%%:*} ;; esac
done
exec "${process.execPath}" -e "require('net').createServer().listen(Number(process.argv[1]), '127.0.0.1')" "$port"`)
    fakeCommand(dir, "vncviewer", `
printf 'vncviewer %s %s\\n' "$$" "$*" >> "$FAKE_LOG"
if [[ -n $FAKE_VIEWER_ERROR ]]; then
  printf '%s\\n' "$FAKE_VIEWER_ERROR" >&2
  exit 1
fi
for (( i = 0; i < 40; i++ )); do
  grep -q $'\\topen\\t' "$OMARCHY_REMOTE_STATE"/59[0-9][0-9] 2>/dev/null && break
  sleep 0.05
done
cat "$OMARCHY_REMOTE_STATE"/59[0-9][0-9] >> "$FAKE_LOG"
exec sleep "\${FAKE_VIEWER_SECONDS:-1.3}"`)
    const env = { FAKE_LOG: path.join(dir, "log"), OMARCHY_REMOTE_STATE: state }
    const log = () => (fs.existsSync(env.FAKE_LOG) ? fs.readFileSync(env.FAKE_LOG, "utf8").trim().split("\n") : [])
    const files = () => (fs.existsSync(state) ? fs.readdirSync(state).sort() : [])
    return { dir, state, env, log, files }
  }

  // The pid a fake logged as it started.
  function pidOf(lines, name) {
    const line = lines.find((l) => l.startsWith(name + " "))
    return line ? Number(line.split(" ")[1]) : 0
  }

  function list(f, env = {}) {
    return Model.parseList(runScript("joamag.remote", "remote.sh", ["list"], { bin: f.dir, env: { ...f.env, ...env } }).stdout)
  }

  it("prints its usage and fails for an unknown action", () => {
    const result = runScript("joamag.remote", "remote.sh", ["teleport"])
    assert.equal(result.status, 1)
    assert.match(result.stderr, /^Usage: remote\.sh check/)
    assert.equal(result.stdout, "")
  })

  describe("hosts", () => {
    // A home of its own with the given ~/.ssh files.
    function home(t, files) {
      const dir = tmpdir(t)
      fs.mkdirSync(path.join(dir, ".ssh"))
      for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, ".ssh", name), text)
      return dir
    }

    it("suggests the config's Host names and the known hosts, the config's first", (t) => {
      const HOME = home(t, {
        config: [
          "Host *",
          "  IdentityAgent ~/.1password/agent.sock",
          "Host desk nas.hive !bad.hive *.lan",
          "  HostName 10.0.0.2",
          "host lower.home",
          "# Host commented.home",
          "Match host other.home",
          "",
        ].join("\n"),
        known_hosts: [
          "nas.hive ssh-ed25519 AAAA",
          "oak.home,192.168.1.20 ssh-ed25519 AAAA",
          "|1|aGFzaGVk|aGFzaA== ssh-ed25519 AAAA",
          "@cert-authority *.hive ssh-ed25519 AAAA",
          "[gitlab.stage.hive.pt]:2222 ssh-ed25519 AAAA",
          "[2001:db8::1]:2222 ssh-ed25519 AAAA",
          "github.com ssh-ed25519 AAAA",
          "GitHub.com ssh-rsa AAAA",
          "ssh.bitbucket.org ssh-rsa AAAA",
          "localhost ssh-ed25519 AAAA",
          "-oProxyCommand=x ssh-ed25519 AAAA",
          "",
        ].join("\n"),
      })
      const result = runScript("joamag.remote", "remote.sh", ["hosts"], { env: { HOME } })
      assert.equal(result.status, 0)
      assert.equal(result.stdout, [
        "host\tdesk\tconfig",
        "host\tlower.home\tconfig",
        "host\tnas.hive\tconfig",
        "host\toak.home\tknown_hosts",
        "",
      ].join("\n"))
    })

    it("never expands a pattern against the files where it runs", (t) => {
      // It runs from the repository's root, where README.md and LICENSE
      // would pass for host names if "Host *" were expanded.
      const HOME = home(t, { config: "Host *\n" })
      assert.equal(runScript("joamag.remote", "remote.sh", ["hosts"], { env: { HOME } }).stdout, "")
    })

    it("suggests at most fifty, and nothing without SSH files", (t) => {
      const many = Array.from({ length: 60 }, (_, i) => `host${String(i).padStart(2, "0")}.lan ssh-ed25519 AAAA`).join("\n") + "\n"
      const HOME = home(t, { known_hosts: many })
      const lines = runScript("joamag.remote", "remote.sh", ["hosts"], { env: { HOME } }).stdout.trim().split("\n")
      assert.equal(lines.length, 50)
      assert.equal(lines[49], "host\thost49.lan\tknown_hosts")
      assert.equal(runScript("joamag.remote", "remote.sh", ["hosts"], { env: { HOME: tmpdir(t) } }).stdout, "")
    })
  })

  describe("check", () => {
    it("times a machine whose SSH port answers, where ssh -G says it is", async (t) => {
      const f = fakes(t)
      const port = await listenTcp(t)
      const result = runScript("joamag.remote", "remote.sh", ["check", "joamag@hgomes.hive"], { bin: f.dir, env: { ...f.env, FAKE_SSH_CONFIG: `user joamag\nhostname 127.0.0.1\nport ${port}` } })
      assert.equal(result.status, 0)
      const parsed = Model.parseCheck(result.stdout)
      assert.equal(parsed["joamag@hgomes.hive"].state, "online")
      assert.ok(parsed["joamag@hgomes.hive"].ms >= 0 && parsed["joamag@hgomes.hive"].ms < 2000)
    })

    it("reports a machine whose SSH port refuses as offline", async (t) => {
      const f = fakes(t)
      const port = await closedPort()
      const result = runScript("joamag.remote", "remote.sh", ["check", "s1.home"], { bin: f.dir, env: { ...f.env, FAKE_SSH_CONFIG: `hostname 127.0.0.1\nport ${port}` } })
      assert.equal(result.stdout, "machine\ts1.home\toffline\t\n")
    })

    it("checks every machine at once and skips targets that are not [user@]host", async (t) => {
      const f = fakes(t)
      const port = await listenTcp(t)
      const result = runScript("joamag.remote", "remote.sh", ["check", "a.hive", `-oProxyCommand=touch ${path.join(f.dir, "x")}`, "b.home", "x;id"], { bin: f.dir, env: { ...f.env, FAKE_SSH_CONFIG: `hostname 127.0.0.1\nport ${port}` } })
      assert.deepEqual(Object.keys(Model.parseCheck(result.stdout)).sort(), ["a.hive", "b.home"])
      assert.equal(result.stdout.split("\n").filter(Boolean).length, 2)
      assert.equal(fs.existsSync(path.join(f.dir, "x")), false)
    })

    it("reports a machine ssh reaches through a proxy without probing it", async (t) => {
      const f = fakes(t)
      const port = await closedPort()
      const run = (config) => runScript("joamag.remote", "remote.sh", ["check", "jump.hive"], { bin: f.dir, env: { ...f.env, FAKE_SSH_CONFIG: `hostname 127.0.0.1\nport ${port}\n${config}` } }).stdout
      assert.equal(run("proxyjump bastion.hive"), "machine\tjump.hive\tproxied\t\n")
      assert.equal(run("proxycommand nc %h %p"), "machine\tjump.hive\tproxied\t\n")
      assert.equal(run("proxyjump none"), "machine\tjump.hive\toffline\t\n")
    })

    it("prints nothing without machines", () => {
      assert.equal(runScript("joamag.remote", "remote.sh", ["check"]).stdout, "")
    })
  })

  describe("list", () => {
    it("reports which tool is missing before anything else", (t) => {
      const f = fakes(t)
      fs.rmSync(path.join(f.dir, "vncviewer"))
      assert.equal(runScript("joamag.remote", "remote.sh", ["list"], { path: f.dir, env: f.env }).stdout, "state\tmissing\nmissing\tvncviewer\n")
      assert.equal(runScript("joamag.remote", "remote.sh", ["list"], { path: tmpdir(t), env: f.env }).stdout, "state\tmissing\nmissing\tssh\n")
    })

    it("lists no sessions before the first one", (t) => {
      const f = fakes(t)
      assert.equal(runScript("joamag.remote", "remote.sh", ["list"], { bin: f.dir, env: f.env }).stdout, "state\tok\n")
    })

    it("drops a session whose supervisor is gone, keeps a failed one, and ignores other files", (t) => {
      const f = fakes(t)
      fs.mkdirSync(f.state)
      // This test runner is alive but is no supervisor: its pid was reused.
      fs.writeFileSync(path.join(f.state, "5901"), `a.hive\t5900\t100\topen\t${process.pid}\t1\t\n`)
      fs.writeFileSync(path.join(f.state, "5901.log"), "old\n")
      fs.writeFileSync(path.join(f.state, "5902"), "b.hive\t5900\t100\tfailed\t1\t0\tssh: no route\n")
      fs.writeFileSync(path.join(f.state, "notes"), "a\tb\n")
      fs.writeFileSync(path.join(f.state, "5903"), "")
      const parsed = list(f)
      assert.deepEqual(parsed.sessions.map((s) => [s.port, s.phase, s.message]), [[5902, "failed", "ssh: no route"]])
      assert.deepEqual(f.files(), ["5902", "5903", "notes"])
    })
  })

  describe("session", () => {
    it("refuses a malformed target or port before running anything", (t) => {
      const f = fakes(t)
      const run = (args) => runScript("joamag.remote", "remote.sh", ["session", ...args], { bin: f.dir, env: f.env }).stdout
      assert.equal(run(["-oProxyCommand=id", "5900"]), "error\ttarget must be [user@]host\n")
      assert.equal(run(["a.hive", "0"]), "error\tport must be 1 to 65535\n")
      assert.equal(run(["a.hive", "5900;id"]), "error\tport must be 1 to 65535\n")
      assert.equal(run([]), "error\ttarget must be [user@]host\n")
      assert.deepEqual(f.log(), [])
      assert.deepEqual(f.files(), [])
    })

    it("refuses to run without the viewer", (t) => {
      const f = fakes(t)
      fs.rmSync(path.join(f.dir, "vncviewer"))
      const result = runScript("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { path: `${f.dir}:/usr/bin/nonexistent`, env: f.env })
      assert.equal(result.stdout, "error\tvncviewer not found\n")
    })

    it("refuses a state directory that is not this user's own", (t) => {
      const f = fakes(t)
      const elsewhere = tmpdir(t)
      fs.symlinkSync(elsewhere, f.state)
      const result = runScript("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { bin: f.dir, env: f.env })
      assert.equal(result.stdout, `error\tcannot use ${f.state}\n`)
      assert.deepEqual(fs.readdirSync(elsewhere), [])
    })

    it("opens the tunnel, runs the viewer on it and closes both when the viewer exits", async (t) => {
      const f = fakes(t)
      const result = runScript("joamag.remote", "remote.sh", ["session", "joamag@hgomes.hive", "05900"], { bin: f.dir, env: f.env })
      assert.equal(result.status, 0)
      assert.equal(result.stdout, "")
      const lines = f.log()
      const ssh = lines.find((l) => l.startsWith("ssh "))
      const port = Number(/-L localhost:(\d+):localhost:5900 -- joamag@hgomes\.hive$/.exec(ssh)[1])
      assert.ok(port >= 5901 && port <= 5999)
      assert.match(ssh, /-N -n -S none -o ExitOnForwardFailure=yes -o ForkAfterAuthentication=no -o BatchMode=yes /)
      const viewer = lines.find((l) => l.startsWith("vncviewer "))
      assert.ok(viewer.endsWith(` localhost::${port}`))
      // The state the viewer saw as it started: open, with its own pid.
      const state = lines[lines.indexOf(viewer) + 1].split("\t")
      assert.deepEqual([state[0], state[1], state[3], state[5]], ["joamag@hgomes.hive", "5900", "open", String(pidOf(lines, "vncviewer"))])
      assert.match(state[2], /^\d{10}$/)
      assert.equal(await gone(pidOf(lines, "ssh")), true)
      assert.deepEqual(f.files(), [])
      assert.equal(fs.statSync(f.state).mode & 0o777, 0o700)
    })

    it("takes the next local port when one is held by another session", (t) => {
      const f = fakes(t)
      fs.mkdirSync(f.state, { mode: 0o700 })
      fs.writeFileSync(path.join(f.state, "5901"), "b.hive\t5900\t1\topen\t1\t1\t\n")
      runScript("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { bin: f.dir, env: f.env })
      const viewer = f.log().find((l) => l.startsWith("vncviewer "))
      assert.ok(!viewer.endsWith(" localhost::5901"), viewer)
      assert.deepEqual(f.files(), ["5901"])
    })

    it("keeps what ssh last said when the tunnel fails, until it is dismissed", (t) => {
      const f = fakes(t)
      const env = { ...f.env, FAKE_SSH_ERROR: "ssh: Could not resolve hostname nowhere.hive: Name or service not known" }
      const result = runScript("joamag.remote", "remote.sh", ["session", "nowhere.hive", "5900"], { bin: f.dir, env })
      assert.equal(result.stdout, "")
      assert.equal(f.log().some((l) => l.startsWith("vncviewer ")), false)
      const failed = Model.failedSessions(list(f))
      assert.equal(failed.length, 1)
      assert.equal(failed[0].target, "nowhere.hive")
      assert.equal(failed[0].message, "ssh: Could not resolve hostname nowhere.hive: Name or service not known")
      assert.deepEqual(f.files(), [String(failed[0].port)])
      const dismissed = runScript("joamag.remote", "remote.sh", ["dismiss", String(failed[0].port)], { bin: f.dir, env: f.env })
      assert.equal(dismissed.stdout, "")
      assert.deepEqual(f.files(), [])
    })

    it("fails the session, tunnel closed, when the viewer exits as it starts", async (t) => {
      const f = fakes(t)
      runScript("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { bin: f.dir, env: { ...f.env, FAKE_VIEWER_ERROR: "vncviewer: unable to open display" } })
      const failed = Model.failedSessions(list(f))
      assert.equal(failed.length, 1)
      assert.equal(failed[0].message, "vncviewer: unable to open display")
      assert.equal(await gone(pidOf(f.log(), "ssh")), true)
    })

    it("says ssh closed when it failed without a word", (t) => {
      const f = fakes(t)
      fakeCommand(f.dir, "ssh", "exit 255")
      runScript("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { bin: f.dir, env: f.env })
      assert.equal(Model.failedSessions(list(f))[0].message, "ssh closed before the tunnel was ready")
    })
  })

  describe("close", () => {
    it("stops a running session: its viewer, its tunnel and its file", async (t) => {
      const f = fakes(t)
      const running = runScriptAsync("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { bin: f.dir, env: { ...f.env, FAKE_VIEWER_SECONDS: "30" } })
      let session = null
      for (let i = 0; i < 100 && !session; i++) {
        await new Promise((done) => setTimeout(done, 100))
        session = Model.activeSessions(list(f)).find((s) => s.phase === "open") || null
      }
      assert.ok(session, "the session never opened")
      const lines = f.log()
      assert.equal(session.viewerPid, pidOf(lines, "vncviewer"))
      const closed = runScript("joamag.remote", "remote.sh", ["close", String(session.port)], { bin: f.dir, env: f.env })
      assert.equal(closed.stdout, "")
      const finished = await running
      assert.equal(finished.status, 0)
      assert.equal(await gone(pidOf(lines, "ssh")), true)
      assert.equal(await gone(pidOf(lines, "vncviewer")), true)
      assert.deepEqual(f.files(), [])
    })

    it("leaves a newer session on the same port alone when told another one's start", async (t) => {
      const f = fakes(t)
      const running = runScriptAsync("joamag.remote", "remote.sh", ["session", "a.hive", "5900"], { bin: f.dir, env: { ...f.env, FAKE_VIEWER_SECONDS: "30" } })
      let session = null
      for (let i = 0; i < 100 && !session; i++) {
        await new Promise((done) => setTimeout(done, 100))
        session = Model.activeSessions(list(f)).find((s) => s.phase === "open") || null
      }
      assert.ok(session, "the session never opened")
      const started = String(session.started / 1000)
      const stale = runScript("joamag.remote", "remote.sh", ["close", String(session.port), String(Number(started) - 60)], { bin: f.dir, env: f.env })
      assert.equal(stale.stdout, `error\tthe session on port ${session.port} already ended\n`)
      assert.equal(Model.activeSessions(list(f)).length, 1)
      const closed = runScript("joamag.remote", "remote.sh", ["close", String(session.port), started], { bin: f.dir, env: f.env })
      assert.equal(closed.stdout, "")
      assert.equal((await running).status, 0)
      assert.deepEqual(f.files(), [])
    })

    it("refuses to dismiss a session that is still running", (t) => {
      const f = fakes(t)
      fs.mkdirSync(f.state)
      fs.writeFileSync(path.join(f.state, "5901"), "a.hive\t5900\t1\topen\t1\t1\t\n")
      const result = runScript("joamag.remote", "remote.sh", ["dismiss", "5901"], { bin: f.dir, env: f.env })
      assert.equal(result.stdout, "error\tthe session on port 5901 is still running\n")
      assert.deepEqual(f.files(), ["5901"])
    })

    it("forgets a session whose supervisor is gone without signalling anything else", (t) => {
      const f = fakes(t)
      fs.mkdirSync(f.state)
      fs.writeFileSync(path.join(f.state, "5901"), `a.hive\t5900\t1\topen\t${process.pid}\t1\t\n`)
      const result = runScript("joamag.remote", "remote.sh", ["close", "5901"], { bin: f.dir, env: f.env })
      assert.equal(result.stdout, "")
      assert.deepEqual(f.files(), [])
    })

    it("reports a port without a session and refuses one that is not a number", (t) => {
      const f = fakes(t)
      const run = (action, port) => runScript("joamag.remote", "remote.sh", [action, port], { bin: f.dir, env: f.env }).stdout
      assert.equal(run("close", "5909"), "error\tno session on port 5909\n")
      assert.equal(run("close", "../5901"), "error\tlocal port required\n")
      assert.equal(run("dismiss", "*"), "error\tlocal port required\n")
      assert.equal(run("dismiss", "5909"), "")
    })
  })
})
