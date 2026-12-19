import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Model.js" as Model

// Monitor icon plus the number of open viewers in the bar; the popup lists
// the open sessions, every machine with how it answered the check made as the
// popup opened, and a quick connect field. A click on a machine opens an SSH
// tunnel and TigerVNC on it, and closing the viewer closes the tunnel. While
// no machine is set up, the popup opens on a welcome panel offering the hosts
// already reached over SSH. Left click opens, middle click checks the
// machines again.
Panel {
  id: root
  moduleName: "joamag.remote"
  ipcTarget: "joamag.remote"
  // manageIpc: false so this panel owns the single IpcHandler the target
  // permits and can add refresh/version to open/close/toggle.
  manageIpc: false

  property var snapshot: null
  // { target: { state, ms } } from the last check, null before the first.
  property var checks: null
  property bool checking: false
  // Machine key -> when its session was asked for, until its viewer opens or
  // it fails.
  property var pending: ({})
  // Machine key -> the quick connect entry saved once its viewer opens.
  property var saves: ({})
  property var sort: ({ key: "host", dir: 1 })
  // Ticks while sessions are on screen so their elapsed times move.
  property real now: Date.now()
  property bool cursorActive: false
  property int cursorIndex: 0
  // The row the cursor is on, so it stays there when rows come, go or move.
  property string cursorKey: ""
  // A check asked for while one runs, started once it is done.
  property bool checkAgain: false
  property string toastText: ""
  property bool toastError: false
  // The session a close is running against, for the note once it is done.
  property var closing: null
  // Set as the popup opens with nothing set up, and kept until it closes,
  // so several suggested hosts can be added one after the other.
  property bool welcoming: false
  property var hosts: []
  property bool hostsLoaded: false

  readonly property string scriptPath: String(Qt.resolvedUrl("remote.sh")).replace(/^file:\/\//, "")
  readonly property string machinesText: String(setting("machines", "") || "")
  readonly property var machines: Model.parseMachines(machinesText)

  readonly property bool loaded: snapshot !== null
  readonly property bool ok: Model.isOk(snapshot)
  readonly property var sessions: Model.activeSessions(snapshot)
  readonly property int openCount: Model.openCount(sessions)
  readonly property var rows: Model.sortMachines(machines, sort, checks)
  readonly property var suggestions: welcoming ? Model.suggestionRows(hosts, machines) : []
  readonly property bool hasPending: Object.keys(pending).length > 0
  readonly property bool vertical: bar ? bar.vertical : false
  readonly property color foreground: bar ? bar.foreground : Color.foreground
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  // Inside the popup, which is only built once it opens: null before that.
  readonly property Item keyCatcher: panel.loadedContent
  readonly property Item quickField: panel.loadedContent ? panel.loadedContent.quickField : null

  readonly property string barText: Model.barText(openCount, vertical)
  readonly property real openPanelIndicatorWidth: openCount > 0 && !vertical ? button.labelWidth : 0

  // Fixed columns of the machines table; the machine's name takes the rest.
  readonly property real stripeWidth: Style.space(3)
  readonly property var columnWidths: ({
    group: Style.space(56),
    user: Style.space(128),
    port: Style.space(44),
    ping: Style.space(72)
  })

  // The suggestions and the machines scroll past this height, following
  // the keyboard cursor.
  readonly property real listMaxHeight: Style.space(300)

  // Keyboard cursor walks the open sessions first, then the suggested hosts
  // on the welcome panel, then the machines.
  readonly property var cursorKeys: Model.cursorKeys(sessions, suggestions, rows)
  readonly property int cursorCount: cursorKeys.length

  onCursorKeysChanged: followCursor()

  function refresh() {
    if (!listProc.running) listProc.running = true
  }

  function check() {
    if (checkProc.running) {
      checkAgain = true
      return
    }
    var targets = Model.checkTargets(machines)
    if (targets.length === 0) {
      checks = ({})
      return
    }
    checking = true
    checkProc.command = [scriptPath, "check"].concat(targets)
    checkProc.running = true
  }

  function loadHosts() {
    if (!hostsProc.running) hostsProc.running = true
  }

  function applyHosts(raw) {
    hosts = Model.parseHosts(raw)
    hostsLoaded = true
  }

  // A suggested host goes into the machines setting as it is, VNC port 5900,
  // and is checked with the rest.
  function addSuggestion(row) {
    if (!row || row.added) return
    var machine = Model.parseMachine(row.name)
    if (!machine) return
    persistSettings({ machines: Model.addMachine(machinesText, machine) })
    showToast(Model.addedText(machine), false)
    Qt.callLater(check)
  }

  function applyCheck(raw) {
    checks = Model.parseCheck(raw)
    checking = false
  }

  function applyList(raw) {
    var next = Model.parseList(raw)
    snapshot = next

    var settled = Model.settlePending(pending, next, Date.now())
    pending = settled.pending
    for (var i = 0; i < settled.opened.length; i++) {
      var key = settled.opened[i]
      var session = Model.sessionFor(next.sessions, { key: key })
      if (saves[key] !== undefined) saveMachine(key)
      else if (session) showToast(Model.connectedText(session), false)
    }
    for (var j = 0; j < settled.expired.length; j++) {
      saves = Model.withEntry(saves, settled.expired[j], undefined)
      showToast(Model.notStartedText(settled.expired[j]), true)
    }

    // A failure is shown while the popup is open and then forgotten; one
    // that happens with the popup closed waits for it to open, and the next
    // waits for the one on screen to be read. A retry still on its way keeps
    // the entry it saves.
    var failed = Model.failedSessions(next)
    if (opened && failed.length > 0 && !dismissProc.running && !(toastError && toastTimer.running)) {
      if (pending[failed[0].key] === undefined) saves = Model.withEntry(saves, failed[0].key, undefined)
      showToast(Model.failedText(failed[0]), true)
      dismissProc.command = [scriptPath, "dismiss", String(failed[0].port)]
      dismissProc.running = true
    }
  }

  function showToast(text, error) {
    toastText = text
    toastError = error === true
    toastTimer.restart()
  }

  // Opens a session to the machine, or brings its viewer to the front when
  // one is already open. A machine the last check found offline is not tried.
  function connect(machine) {
    if (!machine || !root.bar) return
    var session = Model.sessionFor(sessions, machine)
    if (session) {
      focusSession(session)
      return
    }
    if (pending[machine.key] !== undefined) return
    var found = Model.checkFor(checks, machine.target)
    if (found && found.state === "offline") {
      showToast(Model.unreachableText(machine), true)
      return
    }
    var command = Model.sessionCommand(scriptPath, machine)
    if (command === "") return
    pending = Model.withEntry(pending, machine.key, Date.now())
    root.bar.run(command)
    refresh()
  }

  function focusSession(session) {
    var command = Model.focusCommand(session)
    if (command !== "" && root.bar) root.bar.run(command)
  }

  function closeSession(session) {
    if (!session || actionProc.running) return
    closing = session
    actionProc.command = [scriptPath, "close", String(session.port), String(Math.floor(session.started / 1000))]
    actionProc.running = true
  }

  // Quick connect: a machine already in the list connects as it is; a new
  // one is added to the machines setting once its viewer opens.
  function quickConnect() {
    var text = String(quickField.text || "").trim()
    if (text === "") return
    var machine = Model.parseMachine(text)
    if (!machine) {
      showToast(Model.INVALID_ENTRY_TEXT, true)
      return
    }
    quickField.text = ""
    var known = null
    for (var i = 0; i < machines.length; i++) if (machines[i].key === machine.key) known = machines[i]
    if (!known) saves = Model.withEntry(saves, machine.key, Model.formatMachine(machine))
    connect(known || machine)
  }

  function saveMachine(key) {
    var machine = Model.parseMachine(saves[key])
    saves = Model.withEntry(saves, key, undefined)
    if (!machine) return
    persistSettings({ machines: Model.addMachine(machinesText, machine) })
    showToast(Model.savedText(machine), false)
  }

  // Persist inline settings on this widget's shell.json entry, the way the
  // clock stores its format, so they survive a shell restart. The machines
  // live there too, which is why a quick connect and editing the file are
  // the same thing.
  function persistSettings(changes) {
    var entry = { id: root.moduleName }
    for (var k in root.settings) if (k !== "id") entry[k] = root.settings[k]
    for (var key in changes) entry[key] = changes[key]
    root.settings = entry
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function")
      root.bar.shell.updateEntryInline(root.moduleName, entry)
  }

  // Width of a machines table column in a row `total` wide; the machine's
  // name takes what the fixed columns and the gaps leave.
  function columnWidth(key, total) {
    if (key !== "host") return columnWidths[key]
    var gaps = Style.space(8) * Model.COLUMNS.length
    return Math.max(0, total - stripeWidth - gaps - columnWidths.group - columnWidths.user - columnWidths.port - columnWidths.ping)
  }

  function setSort(key) {
    sort = Model.nextSort(sort, key)
  }

  function startQuickConnect() {
    Qt.callLater(function() { quickField.forceActiveFocus() })
  }

  function stopQuickConnect() {
    quickField.text = ""
    Qt.callLater(function() { if (keyCatcher) keyCatcher.forceActiveFocus() })
  }

  function setCursor(index) {
    cursorActive = true
    cursorIndex = index
    cursorKey = cursorKeys[index] || ""
  }

  // The cursor stays on its row when rows come, go or move, and lets go when
  // its row is gone, so a key never acts on a row it was not on.
  function followCursor() {
    if (!cursorActive) return
    var index = cursorKeys.indexOf(cursorKey)
    if (index < 0) {
      cursorActive = false
      cursorIndex = 0
    } else {
      cursorIndex = index
    }
  }

  function moveCursor(delta) {
    if (!cursorActive) { setCursor(cursorIndex); return }
    var n = cursorCount
    if (n === 0) return
    setCursor(((cursorIndex + delta) % n + n) % n)
  }

  function activateCursor() {
    if (!cursorActive) return
    if (cursorIndex < sessions.length) {
      focusSession(sessions[cursorIndex])
      return
    }
    var suggestion = cursorIndex - sessions.length
    if (suggestion < suggestions.length) {
      addSuggestion(suggestions[suggestion])
      return
    }
    connect(rows[suggestion - suggestions.length])
  }

  function closeCursor() {
    if (cursorActive && cursorIndex < sessions.length) closeSession(sessions[cursorIndex])
  }

  IpcHandler {
    target: "joamag.remote"

    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.toggle() }
    function refresh(): void { root.refresh(); root.check() }
    function version(): string { return "0.1.0" }
  }

  onOpenedChanged: {
    if (opened) {
      now = Date.now()
      welcoming = Model.shouldWelcome(machines, sessions)
      if (welcoming) loadHosts()
      refresh()
      check()
      cursorActive = false
      cursorIndex = 0
    } else {
      welcoming = false
    }
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Process {
    id: listProc
    command: [root.scriptPath, "list"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: root.applyList(text) }
  }

  Process {
    id: hostsProc
    command: [root.scriptPath, "hosts"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: root.applyHosts(text) }
  }

  Process {
    id: checkProc
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: root.applyCheck(text) }
    onExited: {
      root.checking = false
      if (root.checkAgain) {
        root.checkAgain = false
        Qt.callLater(root.check)
      }
    }
  }

  Process {
    id: actionProc
    stdout: StdioCollector { id: actionOut; waitForEnd: true }
    onExited: {
      var error = Model.actionError(actionOut.text)
      if (error !== "") root.showToast(error, true)
      else if (root.closing) root.showToast(Model.closedText(root.closing), false)
      root.closing = null
      root.refresh()
    }
  }

  Process {
    id: dismissProc
    onExited: root.refresh()
  }

  // The bar count follows the viewers every few seconds; the popup, and a
  // connection on its way, follow them every second.
  Timer {
    interval: (root.opened || root.hasPending ? 1 : 5) * 1000
    running: true
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  Timer {
    interval: 1000
    running: root.opened && root.sessions.length > 0
    repeat: true
    onTriggered: root.now = Date.now()
  }

  Timer {
    id: toastTimer
    interval: 4500
    onTriggered: root.toastText = ""
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.barText
    dimmed: root.loaded && !root.ok
    fontSize: Style.font.body
    horizontalMargin: root.openCount > 0 && !root.vertical ? 8.75 : 6
    fixedWidth: root.openCount > 0 && !root.vertical ? -1 : Style.bar.iconSlot
    tooltipText: root.opened ? "" : Model.tooltip(root.openCount, root.machines, root.checks)

    onPressed: function(b) {
      if (b === Qt.MiddleButton) {
        root.refresh()
        root.check()
      } else root.toggle()
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(540))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    // Built the first time the popup opens rather than at shell start, on
    // every monitor's bar, and kept after that so reopening is instant.
    content: PanelKeyCatcher {
      id: keyCatcher
      property alias quickField: quickField
      anchors.fill: parent
      implicitHeight: column.implicitHeight
      blocked: quickField.activeFocus
      onMoveRequested: function(dx, dy) { root.moveCursor(dx !== 0 ? dx : dy) }
      onActivateRequested: root.activateCursor()
      onDeleteRequested: root.closeCursor()
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(text) {
        if (text === "r") root.check()
        else if (text === "a") root.startQuickConnect()
      }

      Column {
        id: column
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: Style.space(14)

        // ---------- Hero: monitor · title/status · open sessions ----------
        Item {
          width: parent.width
          implicitHeight: Math.max(heroIcon.implicitHeight, heroLabels.implicitHeight, heroValue.implicitHeight)

          Text {
            id: heroIcon
            textFormat: Text.PlainText
            text: Model.ICON
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.display
            anchors.left: parent.left
            anchors.verticalCenter: parent.verticalCenter
          }

          Column {
            id: heroLabels
            anchors.left: heroIcon.right
            anchors.leftMargin: Style.space(14)
            anchors.right: heroValue.left
            anchors.rightMargin: Style.space(10)
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(2)

            Text {
              text: "Remote desktops"
              color: root.foreground
              font.family: root.fontFamily
              font.pixelSize: Style.font.title
              font.bold: true
              elide: Text.ElideRight
              width: parent.width
            }

            Text {
              textFormat: Text.PlainText
              text: Model.heroStatus(root.sessions, root.machines, root.checks, root.checking)
              color: Qt.darker(root.foreground, 1.4)
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
              font.bold: true
              font.letterSpacing: 1.2
              elide: Text.ElideRight
              width: parent.width
            }
          }

          Text {
            id: heroValue
            textFormat: Text.PlainText
            text: root.ok ? String(root.openCount) : "—"
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.displayLarge
            font.bold: true
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
          }
        }

        // ---------- Unavailable: what is missing and how to get it ----------
        Column {
          visible: root.loaded && !root.ok
          width: parent.width
          spacing: Style.space(10)

          Text {
            textFormat: Text.PlainText
            text: Model.stateTitle(root.snapshot)
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
            font.bold: true
            wrapMode: Text.WordWrap
            width: parent.width
          }

          Text {
            textFormat: Text.PlainText
            text: Model.stateDetail(root.snapshot)
            visible: text !== ""
            color: root.foreground
            opacity: 0.7
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
          }
        }

        // ---------- Welcome: what this is, and hosts to start from ----------
        Column {
          visible: root.ok && root.welcoming
          width: parent.width
          spacing: Style.space(4)

          Text {
            textFormat: Text.PlainText
            text: Model.WELCOME_TITLE
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
            font.bold: true
            wrapMode: Text.WordWrap
            width: parent.width
          }

          Text {
            textFormat: Text.PlainText
            text: Model.WELCOME_TEXT
            color: root.foreground
            opacity: 0.7
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
          }

          Item { width: 1; height: Style.space(8) }

          PanelSectionHeader {
            text: "FOUND IN YOUR SSH FILES"
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          Text {
            visible: root.hostsLoaded && root.suggestions.length === 0
            text: "No hosts in ~/.ssh/config or ~/.ssh/known_hosts. Type one below to connect, and it is saved once its viewer opens."
            color: root.foreground
            opacity: 0.6
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
          }

          ListView {
            id: suggestionList
            width: parent.width
            height: Math.min(contentHeight, root.listMaxHeight)
            clip: true
            spacing: Style.space(4)
            boundsBehavior: Flickable.StopAtBounds
            model: root.suggestions
            // Follows the keyboard cursor so j / k never walk out of view.
            currentIndex: root.cursorActive && root.cursorIndex >= root.sessions.length && root.cursorIndex < root.sessions.length + root.suggestions.length ? root.cursorIndex - root.sessions.length : -1
            onCurrentIndexChanged: if (currentIndex >= 0 && currentIndex < count) positionViewAtIndex(currentIndex, ListView.Contain)

            delegate: SuggestionRow {
              required property var modelData
              required property int index
              width: suggestionList.width
              row: modelData
              rowIndex: root.sessions.length + index
            }
          }
        }

        // ---------- Open sessions ----------
        Column {
          visible: root.ok && !(root.welcoming && root.sessions.length === 0)
          width: parent.width
          spacing: Style.space(4)

          PanelSectionHeader {
            text: "OPEN SESSIONS"
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          Text {
            visible: root.sessions.length === 0
            text: "No viewer open. Click a machine below."
            color: root.foreground
            opacity: 0.6
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
          }

          Repeater {
            model: root.sessions

            SessionRow {
              required property var modelData
              required property int index
              width: parent.width
              session: modelData
              rowIndex: index
            }
          }
        }

        // ---------- Machines ----------
        Column {
          visible: root.ok && !(root.welcoming && root.machines.length === 0)
          width: parent.width
          spacing: Style.space(4)

          PanelSectionHeader {
            text: "MACHINES"
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          Text {
            visible: root.machines.length === 0
            text: "No machines yet. List them in this widget's machines setting, or connect to one below and it is saved there."
            color: root.foreground
            opacity: 0.6
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
          }

          // Column headers: a click sorts by that column, again to reverse.
          Row {
            visible: root.machines.length > 0
            width: parent.width
            spacing: Style.space(8)

            Item { width: root.stripeWidth; height: 1 }

            Repeater {
              model: Model.COLUMNS

              HeaderCell {
                required property var modelData
                column: modelData
                width: root.columnWidth(modelData.key, parent.width)
              }
            }
          }

          ListView {
            id: machineList
            width: parent.width
            height: Math.min(contentHeight, root.listMaxHeight)
            clip: true
            spacing: Style.space(4)
            boundsBehavior: Flickable.StopAtBounds
            model: root.rows
            // Follows the keyboard cursor so j / k never walk out of view.
            currentIndex: root.cursorActive && root.cursorIndex >= root.sessions.length + root.suggestions.length ? root.cursorIndex - root.sessions.length - root.suggestions.length : -1
            onCurrentIndexChanged: if (currentIndex >= 0 && currentIndex < count) positionViewAtIndex(currentIndex, ListView.Contain)

            delegate: MachineRow {
              required property var modelData
              required property int index
              width: machineList.width
              machine: modelData
              rowIndex: root.sessions.length + root.suggestions.length + index
            }
          }
        }

        // ---------- Quick connect + the last note ----------
        PanelSeparator { foreground: root.foreground }

        Row {
          id: quickRow
          visible: root.ok
          width: parent.width
          spacing: Style.space(6)

          TextField {
            id: quickField
            width: parent.width - quickButton.width - parent.spacing
            placeholderText: "Quick connect: user@host[:port]"
            foreground: root.foreground
            font.family: root.fontFamily

            Keys.onPressed: function(event) {
              if (event.key === Qt.Key_Escape) {
                root.stopQuickConnect()
                event.accepted = true
              } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
                root.quickConnect()
                event.accepted = true
              }
            }
          }

          Button {
            id: quickButton
            width: Style.space(110)
            height: quickField.height
            iconText: "󱘖"
            iconSize: Style.font.title
            text: "Connect"
            tooltipText: "Connect, and save the machine once its viewer opens"
            fontSize: Style.font.bodySmall
            foreground: root.foreground
            fontFamily: root.fontFamily
            bordered: true
            onClicked: root.quickConnect()
          }
        }

        Text {
          visible: root.toastText !== ""
          textFormat: Text.PlainText
          text: root.toastText
          color: root.toastError ? Color.urgent : root.foreground
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          wrapMode: Text.WordWrap
          width: parent.width
        }
      }
    }
  }

  // A column header: its label, and an arrow while the table sorts by it.
  component HeaderCell: Item {
    id: cell
    required property var column
    readonly property bool sorted: root.sort.key === column.key

    implicitHeight: headerLabel.implicitHeight + Style.space(4)

    Text {
      id: headerLabel
      textFormat: Text.PlainText
      text: cell.column.label.toUpperCase() + (cell.sorted ? (root.sort.dir < 0 ? " ↓" : " ↑") : "")
      color: root.foreground
      opacity: cell.sorted ? 0.9 : 0.55
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
      font.bold: true
      font.letterSpacing: 1.2
      horizontalAlignment: cell.column.key === "ping" ? Text.AlignRight : Text.AlignLeft
      elide: Text.ElideRight
      width: parent.width
      anchors.verticalCenter: parent.verticalCenter
    }

    MouseArea {
      anchors.fill: parent
      cursorShape: Qt.PointingHandCursor
      onClicked: root.setSort(cell.column.key)
    }
  }

  // One open viewer: its machine and tunnel, how long it has been open, and
  // Focus / Close. Click or Enter focuses, x or Delete closes.
  component SessionRow: CursorSurface {
    id: srow
    required property var session
    required property int rowIndex

    hasCursor: root.cursorActive && root.cursorIndex === rowIndex
    current: true
    foreground: root.foreground
    implicitHeight: sinner.implicitHeight + Style.spacing.xl

    Row {
      id: sinner
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      anchors.leftMargin: Style.space(6)
      anchors.rightMargin: Style.space(6)
      spacing: Style.space(8)

      Text {
        textFormat: Text.PlainText
        text: srow.session.phase === "open" ? Model.ICON : "󰑐"
        color: Color.accent
        font.family: root.fontFamily
        font.pixelSize: Style.font.title
        width: Style.space(22)
        horizontalAlignment: Text.AlignHCenter
        anchors.verticalCenter: parent.verticalCenter

        RotationAnimation on rotation {
          from: 0
          to: 360
          duration: 900
          loops: Animation.Infinite
          running: srow.session.phase !== "open"
          onRunningChanged: if (!running) rotation = 0
        }
      }

      Column {
        width: parent.width - Style.space(22) - sessionTime.width - focusButton.width - closeButton.width - parent.spacing * 4
        spacing: Style.space(1)
        anchors.verticalCenter: parent.verticalCenter

        Text {
          textFormat: Text.PlainText
          text: Model.hostOf(srow.session.target)
          color: root.foreground
          font.family: root.fontFamily
          font.pixelSize: Style.font.body
          font.bold: true
          elide: Text.ElideRight
          width: parent.width
        }

        Text {
          textFormat: Text.PlainText
          text: srow.session.phase === "open" ? Model.tunnelText(srow.session) : "opening the tunnel"
          color: root.foreground
          opacity: 0.55
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          elide: Text.ElideRight
          width: parent.width
        }
      }

      Text {
        id: sessionTime
        textFormat: Text.PlainText
        text: Model.elapsedText(srow.session.started, root.now)
        color: root.foreground
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        font.bold: true
        anchors.verticalCenter: parent.verticalCenter
      }

      Button {
        id: focusButton
        width: Style.space(76)
        height: Style.spacing.controlHeight
        anchors.verticalCenter: parent.verticalCenter
        enabled: srow.session.viewerPid > 0
        iconText: "󰊓"
        text: "Focus"
        tooltipText: "Bring the viewer to the front"
        fontSize: Style.font.caption
        foreground: root.foreground
        fontFamily: root.fontFamily
        bordered: true
        onClicked: root.focusSession(srow.session)
      }

      Button {
        id: closeButton
        width: Style.space(76)
        height: Style.spacing.controlHeight
        anchors.verticalCenter: parent.verticalCenter
        iconText: "󰅖"
        text: "Close"
        tooltipText: "Close the viewer and its tunnel"
        fontSize: Style.font.caption
        foreground: root.foreground
        fontFamily: root.fontFamily
        bordered: true
        onClicked: root.closeSession(srow.session)
      }
    }

    MouseArea {
      anchors.fill: parent
      z: -1
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onContainsMouseChanged: if (containsMouse) root.setCursor(srow.rowIndex)
      onClicked: root.focusSession(srow.session)
    }
  }

  // A host found in the SSH files: its name, where it was found, and Add, or
  // Added once the machines setting has it. Click or Enter adds it.
  component SuggestionRow: CursorSurface {
    id: hrow
    required property var row
    required property int rowIndex

    hasCursor: root.cursorActive && root.cursorIndex === rowIndex
    current: false
    foreground: root.foreground
    implicitHeight: hinner.implicitHeight + Style.spacing.lg

    Row {
      id: hinner
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      anchors.leftMargin: Style.space(6)
      anchors.rightMargin: Style.space(6)
      spacing: Style.space(8)

      Text {
        textFormat: Text.PlainText
        text: "󰒋"
        color: root.foreground
        opacity: 0.7
        font.family: root.fontFamily
        font.pixelSize: Style.font.title
        width: Style.space(22)
        horizontalAlignment: Text.AlignHCenter
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        textFormat: Text.PlainText
        text: hrow.row.name
        color: root.foreground
        font.family: root.fontFamily
        font.pixelSize: Style.font.bodySmall
        elide: Text.ElideRight
        width: parent.width - Style.space(22) - hsource.width - addButton.width - parent.spacing * 3
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        id: hsource
        textFormat: Text.PlainText
        text: Model.sourceText(hrow.row.source)
        color: root.foreground
        opacity: 0.55
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        width: Style.space(80)
        anchors.verticalCenter: parent.verticalCenter
      }

      Button {
        id: addButton
        width: Style.space(76)
        height: Style.spacing.controlHeight
        anchors.verticalCenter: parent.verticalCenter
        enabled: !hrow.row.added
        iconText: hrow.row.added ? "󰄬" : "󰐕"
        text: hrow.row.added ? "Added" : "Add"
        tooltipText: hrow.row.added ? "" : "Add to your machines, VNC port 5900"
        fontSize: Style.font.caption
        foreground: root.foreground
        fontFamily: root.fontFamily
        bordered: !hrow.row.added
        onClicked: root.addSuggestion(hrow.row)
      }
    }

    MouseArea {
      anchors.fill: parent
      z: -1
      hoverEnabled: true
      cursorShape: hrow.row.added ? Qt.ArrowCursor : Qt.PointingHandCursor
      onContainsMouseChanged: if (containsMouse) root.setCursor(hrow.rowIndex)
      onClicked: root.addSuggestion(hrow.row)
    }
  }

  // One machine: a stripe for its state, then the table's columns. Click or
  // Enter connects, or focuses its viewer when one is open.
  component MachineRow: CursorSurface {
    id: mrow
    required property var machine
    required property int rowIndex

    readonly property string machineState: Model.machineState(machine, root.checks, root.sessions, root.pending, root.checking)
    readonly property var session: Model.sessionFor(root.sessions, machine)
    readonly property var check: Model.checkFor(root.checks, machine.target)

    hasCursor: root.cursorActive && root.cursorIndex === rowIndex
    current: false
    foreground: root.foreground
    implicitHeight: minner.implicitHeight + Style.spacing.lg
    opacity: machineState === "offline" ? 0.6 : 1.0

    // Outside the columns' row, whose height it would otherwise follow and set.
    Rectangle {
      anchors.left: parent.left
      anchors.top: parent.top
      anchors.bottom: parent.bottom
      width: root.stripeWidth
      color: mrow.machineState === "open" ? Color.accent : (mrow.machineState === "online" ? root.foreground : Qt.rgba(root.foreground.r, root.foreground.g, root.foreground.b, 0.2))
    }

    Row {
      id: minner
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.leftMargin: root.stripeWidth + spacing
      anchors.verticalCenter: parent.verticalCenter
      spacing: Style.space(8)

      Text {
        textFormat: Text.PlainText
        text: mrow.machine.host
        color: root.foreground
        font.family: root.fontFamily
        font.pixelSize: Style.font.bodySmall
        elide: Text.ElideRight
        width: root.columnWidth("host", mrow.width)
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        textFormat: Text.PlainText
        text: mrow.machine.group !== "" ? mrow.machine.group : "–"
        color: root.foreground
        opacity: 0.7
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        elide: Text.ElideRight
        width: root.columnWidths.group
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        textFormat: Text.PlainText
        text: mrow.machine.user !== "" ? mrow.machine.user : "ssh config"
        color: root.foreground
        opacity: mrow.machine.user !== "" ? 0.7 : 0.45
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        elide: Text.ElideRight
        width: root.columnWidths.user
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        textFormat: Text.PlainText
        text: String(mrow.machine.port)
        color: root.foreground
        opacity: 0.7
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        width: root.columnWidths.port
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        textFormat: Text.PlainText
        text: Model.statusText(mrow.machineState, mrow.check, mrow.session, root.now)
        color: mrow.machineState === "open" ? Color.accent : (mrow.machineState === "offline" ? Color.urgent : root.foreground)
        opacity: mrow.machineState === "open" || mrow.machineState === "offline" ? 1.0 : 0.7
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        font.bold: mrow.machineState === "open"
        horizontalAlignment: Text.AlignRight
        elide: Text.ElideRight
        width: root.columnWidths.ping
        anchors.verticalCenter: parent.verticalCenter
      }
    }

    MouseArea {
      anchors.fill: parent
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onContainsMouseChanged: if (containsMouse) root.setCursor(mrow.rowIndex)
      onClicked: root.connect(mrow.machine)
    }
  }
}
