import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Model.js" as Model

// A smiley in the bar; the popup finds emojis by name, alias, tag or a word
// for the occasion, shows the one Enter copies large on a card, and keeps
// every emoji in one grid, the recently used first, with the categories
// along the bottom, which follow the scroll and, while searching, narrow the
// matches to one group. A click or Enter copies the emoji and closes the
// popup. Left click opens, middle click reads the emoji data again.
Panel {
  id: root
  moduleName: "joamag.emoji"
  ipcTarget: "joamag.emoji"
  // manageIpc: false so this panel owns the single IpcHandler the target
  // permits and can add refresh/version to open/close/toggle.
  manageIpc: false

  // The emojis, read as the popup first opens.
  property var snapshot: null
  // The search index built from the snapshot's emojis, null until it is ok.
  property var index: null
  // Reading them is taking long, as the first time, when they download.
  property bool slow: false
  property string query: ""
  // The group the bottom bar narrowed a search to, "" for every group.
  property string scope: ""
  // The emoji the keyboard cursor is on, by its position in the grid, and
  // the one under the pointer (-1 for none), which the card shows instead.
  property int cursor: 0
  property int hovered: -1
  // The section at the top of the grid, which the bottom bar marks.
  property string topSection: ""
  // A touchpad's movement short of a whole row of the grid.
  property real wheelCarry: 0
  property string toastText: ""
  property bool toastError: false
  // The emoji a copy is running for.
  property var copying: null
  // The bar shows a check for a moment after a copy.
  property bool flashing: false
  // What emoji.sh last applied of the Super + Ctrl + E setting: on, off, or
  // nothing yet this start.
  property string keysApplied: ""
  // The bar hands the widget its settings once it is built, after
  // Component.onCompleted: read before that, every setting is off.
  property bool settingsIn: false

  readonly property string scriptPath: Model.localPath(Qt.resolvedUrl("emoji.sh"))
  readonly property int tone: Math.max(0, Math.min(5, Math.round(Number(setting("skinTone", 0)) || 0)))
  readonly property bool takesKeys: setting("superCtrlE", false) === true
  readonly property var recent: Model.parseRecent(setting("recent", []), index)

  readonly property bool loaded: snapshot !== null
  readonly property bool loading: indexProc.running
  readonly property bool ok: Model.isOk(snapshot) && index !== null
  // The popup shows as it will be while they are read, which is a moment.
  readonly property bool ready: ok || (!loaded && !slow)
  readonly property bool searching: query.trim() !== ""
  readonly property var result: ok && searching ? Model.search(index, query, recent) : null
  readonly property var sections: ok ? (searching ? Model.searchSections(result, index, scope) : Model.browseSections(index, recent)) : []
  readonly property int columns: 8
  readonly property var layout: Model.layoutRows(sections, columns)
  readonly property int shown: hovered >= 0 && hovered < layout.items.length ? hovered : (cursor < layout.items.length ? cursor : -1)
  readonly property var shownEmoji: shown >= 0 ? index.emojis[layout.items[shown]] : null
  readonly property color foreground: bar ? bar.foreground : Color.foreground
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  // Inside the popup, which is only built once it opens: null before that.
  readonly property Item searchField: panel.loadedContent ? panel.loadedContent.searchField : null
  readonly property Item grid: panel.loadedContent ? panel.loadedContent.grid : null

  readonly property real gridHeight: Style.space(300)

  function refresh() {
    if (!indexProc.running) indexProc.running = true
  }

  function applyIndex(raw) {
    var next = Model.parseIndex(raw)
    index = Model.isOk(next) ? Model.buildIndex(next.emojis) : null
    snapshot = next
    if (opened) startOver()
  }

  function showToast(text, error) {
    toastText = text
    toastError = error === true
    toastTimer.restart()
  }

  // Why the emoji at grid position `position` matched the search, if it did.
  function whyAt(position) {
    if (!result || position < 0) return null
    var i = layout.items[position]
    for (var k = 0; k < result.list.length; k++) if (result.list[k].i === i) return result.list[k].why
    return null
  }

  function setQuery(text) {
    query = text
    scope = ""
    startOver()
  }

  // The cursor back on the first emoji and the grid at its top, after the
  // emojis on it changed.
  function startOver() {
    cursor = 0
    hovered = -1
    if (grid) grid.positionViewAtBeginning()
    topSection = sections.length > 0 ? sections[0].key : ""
  }

  function moveCursor(dx, dy) {
    cursor = Model.moveCursor(layout, cursor, dx, dy)
    hovered = -1
    if (cursor < layout.rowOf.length) grid.positionViewAtIndex(layout.rowOf[cursor], ListView.Contain)
  }

  // A category of the bottom bar: while searching, the matches of that
  // group alone, or all of them again; otherwise the grid scrolls to it.
  function pickCategory(key) {
    if (searching) {
      scope = scope === key ? "" : key
      startOver()
      return
    }
    var row = layout.headerRow[key]
    if (row === undefined) return
    grid.positionViewAtIndex(row, ListView.Beginning)
    cursor = layout.sectionStart[key]
    hovered = -1
    topSection = key
  }

  // The bottom bar follows the section at the top of the grid.
  function followScroll() {
    if (searching) return
    var row = grid.indexAt(Style.space(4), grid.contentY + Style.space(2))
    if (row >= 0) topSection = Model.sectionAt(layout, row)
  }

  // The wheel moves the grid a row a notch and leaves a row on its top
  // edge; a row more than half scrolled out counts as passed.
  function scrollRows(delta) {
    var step = Model.wheelRows(wheelCarry, delta, 1)
    wheelCarry = step.carry
    if (step.rows === 0) return
    var top = grid.indexAt(Style.space(4), grid.contentY + Style.space(2))
    var item = top >= 0 ? grid.itemAtIndex(top) : null
    var row = Model.steppedRow(layout, top, item ? grid.contentY - item.y : 0, item ? item.height : 0, -step.rows)
    if (row >= 0) grid.positionViewAtIndex(row, ListView.Beginning)
  }

  function copyShown() {
    if (shown >= 0) copyEmoji(layout.items[shown])
  }

  // Puts the emoji, in the chosen skin tone, on the clipboard; once it is
  // there, it goes first in the recently used and the popup closes.
  function copyEmoji(i) {
    if (!ok || copyProc.running) return
    copying = index.emojis[i]
    copyProc.command = [scriptPath, "copy", Model.display(copying, tone)]
    copyProc.running = true
  }

  function copied(error) {
    var emoji = copying
    copying = null
    if (error !== "") {
      showToast(error, true)
      if (!opened) open()
      return
    }
    persistSettings({ recent: Model.addRecent(recent, emoji.e, Model.RECENT_MAX) })
    flashing = true
    flashTimer.restart()
    close()
  }

  function cycleTone() {
    persistSettings({ skinTone: (tone + 1) % Model.TONE_HANDS.length })
  }

  // Persist inline settings on this widget's shell.json entry, the way the
  // clock stores its format, so they survive a shell restart. The recently
  // used live there too.
  function persistSettings(changes) {
    var entry = { id: root.moduleName }
    for (var k in root.settings) if (k !== "id") entry[k] = root.settings[k]
    for (var key in changes) entry[key] = changes[key]
    root.settings = entry
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function")
      root.bar.shell.updateEntryInline(root.moduleName, entry)
  }

  // Super + Ctrl + E comes here while the setting is on and goes back to
  // Omarchy's picker when it is off. One run of emoji.sh at a time; the
  // last word wins.
  function syncKeys() {
    if (!settingsIn || keysProc.running) return
    var state = takesKeys ? "on" : "off"
    if (keysApplied === state) return
    keysApplied = state
    keysProc.command = [scriptPath, "keys", state]
    keysProc.running = true
  }

  // Once the settings are in, the keys as they say.
  function settingsArrived() {
    settingsIn = true
    syncKeys()
  }

  IpcHandler {
    target: "joamag.emoji"

    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.toggle() }
    function refresh(): void { root.refresh() }
    function version(): string { return "0.1.0" }
  }

  onOpenedChanged: {
    if (opened) {
      if (!ok) refresh()
      // A keys update that failed is tried again here, not in a loop.
      syncKeys()
      if (searchField && searchField.text !== "") searchField.text = ""
      else setQuery("")
    }
  }

  onTakesKeysChanged: syncKeys()

  // The first settings from the bar: the keys follow once every setting
  // read from them has.
  onSettingsChanged: if (!settingsIn) Qt.callLater(root.settingsArrived)

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Process {
    id: indexProc
    command: [root.scriptPath, "index"]
    stdout: StdioCollector { waitForEnd: true; onStreamFinished: root.applyIndex(text) }
  }

  Process {
    id: copyProc
    stdout: StdioCollector { id: copyOut; waitForEnd: true }
    onExited: function(exitCode, exitStatus) { root.copied(Model.actionError(copyOut.text, exitCode, exitStatus)) }
  }

  Process {
    id: keysProc
    stdout: StdioCollector { id: keysOut; waitForEnd: true }
    onExited: function(exitCode, exitStatus) {
      var error = Model.actionError(keysOut.text, exitCode, exitStatus)
      if (error !== "") {
        root.showToast(error, true)
        // Not applied: a setting changed meanwhile goes at once, the same
        // one is tried again the next time the popup opens.
        var failed = root.keysApplied
        root.keysApplied = ""
        if ((root.takesKeys ? "on" : "off") !== failed) root.syncKeys()
        return
      }
      // The setting changed again while this ran.
      root.syncKeys()
    }
  }

  Timer {
    interval: 400
    running: root.loading && !root.loaded
    onTriggered: root.slow = true
  }

  Timer {
    id: toastTimer
    interval: 4500
    onTriggered: root.toastText = ""
  }

  Timer {
    id: flashTimer
    interval: 1200
    onTriggered: root.flashing = false
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.flashing ? Model.COPIED_ICON : Model.ICON
    dimmed: root.loaded && !root.ok
    fontSize: Style.font.body
    horizontalMargin: 6
    fixedWidth: Style.bar.iconSlot
    tooltipText: root.opened ? "" : Model.tooltip(root.takesKeys)

    onPressed: function(b) {
      if (b === Qt.MiddleButton) root.refresh()
      else root.toggle()
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: root.ready && root.searchField ? root.searchField : panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(368))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    // Built the first time the popup opens rather than at shell start, on
    // every monitor's bar, and kept after that so reopening is instant.
    content: PanelKeyCatcher {
      id: keyCatcher
      property alias searchField: searchField
      property alias grid: grid
      anchors.fill: parent
      implicitHeight: column.implicitHeight
      blocked: searchField.activeFocus
      onMoveRequested: function(dx, dy) { root.moveCursor(dx, dy) }
      onActivateRequested: root.copyShown()
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      // Typing goes to the search field, wherever the focus was.
      onTextKey: function(text) {
        if (!root.ready) {
          if (text === "r") root.refresh()
          return
        }
        searchField.text += text
        searchField.forceActiveFocus()
      }

      Column {
        id: column
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: Style.space(10)

        // ---------- Unavailable: downloading, a missing tool or a failure ----------
        Column {
          visible: !root.ready
          width: parent.width
          spacing: Style.space(10)

          Text {
            textFormat: Text.PlainText
            text: Model.stateTitle(root.snapshot, root.loading)
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
            font.bold: true
            wrapMode: Text.WordWrap
            width: parent.width
          }

          Text {
            textFormat: Text.PlainText
            text: Model.stateDetail(root.snapshot, root.loading)
            color: root.foreground
            opacity: 0.7
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
          }

          Button {
            visible: root.loaded && !root.loading
            width: parent.width
            height: Style.spacing.controlHeight + Style.space(6)
            iconText: "󰑐"
            iconSize: Style.font.title
            text: "Try again"
            fontSize: Style.font.bodySmall
            foreground: root.foreground
            fontFamily: root.fontFamily
            bordered: true
            onClicked: root.refresh()
          }
        }

        // ---------- Search ----------
        TextField {
          id: searchField
          visible: root.ready
          width: parent.width
          placeholderText: "Search by name, alias or meaning"
          foreground: root.foreground
          font.family: root.fontFamily
          onTextChanged: if (text !== root.query) root.setQuery(text)

          Keys.onPressed: function(event) {
            if (event.key === Qt.Key_Escape) {
              if (searchField.text !== "") searchField.text = ""
              else root.close()
              event.accepted = true
            } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
              root.copyShown()
              event.accepted = true
            } else if (event.key === Qt.Key_Down || event.key === Qt.Key_Up) {
              root.moveCursor(0, event.key === Qt.Key_Down ? 1 : -1)
              event.accepted = true
            } else if (event.key === Qt.Key_Left || event.key === Qt.Key_Right) {
              root.moveCursor(event.key === Qt.Key_Right ? 1 : -1, 0)
              event.accepted = true
            } else if (event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab) {
              root.switchPanel(event.key === Qt.Key_Backtab || (event.modifiers & Qt.ShiftModifier) ? -1 : 1)
              event.accepted = true
            }
          }
        }

        // ---------- Card: what Enter copies ----------
        CursorSurface {
          id: card
          visible: root.ready && (root.shownEmoji !== null || !root.ok)
          width: parent.width
          current: true
          foreground: root.foreground
          implicitHeight: cardRow.implicitHeight + Style.spacing.lg

          readonly property var detail: root.shownEmoji ? Model.cardDetail(root.shownEmoji, root.whyAt(root.shown)) : ({ tier: "", text: "" })

          Row {
            id: cardRow
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            anchors.leftMargin: Style.space(8)
            anchors.rightMargin: Style.space(8)
            spacing: Style.space(10)

            Text {
              textFormat: Text.PlainText
              text: Model.display(root.shownEmoji, root.tone)
              font.family: root.fontFamily
              font.pixelSize: Style.font.displayLarge
              width: Style.space(40)
              horizontalAlignment: Text.AlignHCenter
              anchors.verticalCenter: parent.verticalCenter
            }

            Column {
              width: parent.width - Style.space(40) - copyHint.width - parent.spacing * 2
              spacing: Style.space(2)
              anchors.verticalCenter: parent.verticalCenter

              Text {
                textFormat: Text.PlainText
                text: root.shownEmoji ? Model.cardLabel(root.searching, root.shown, Model.sectionAt(root.layout, root.layout.rowOf[root.shown])) : ""
                color: root.foreground
                opacity: 0.55
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
                font.bold: true
                font.letterSpacing: 1.2
              }

              Text {
                textFormat: Text.PlainText
                text: root.shownEmoji ? root.shownEmoji.n : ""
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.body
                font.bold: true
                elide: Text.ElideRight
                width: parent.width
              }

              Row {
                spacing: Style.space(6)
                width: parent.width

                // The field the emoji matched in, framed.
                Rectangle {
                  visible: card.detail.tier !== ""
                  width: tierLabel.implicitWidth + Style.space(8)
                  height: tierLabel.implicitHeight + Style.space(2)
                  color: "transparent"
                  border.width: 1
                  border.color: tierLabel.color
                  anchors.verticalCenter: parent.verticalCenter

                  Text {
                    id: tierLabel
                    anchors.centerIn: parent
                    textFormat: Text.PlainText
                    text: card.detail.tier
                    color: card.detail.tier === "RELATED" || card.detail.tier === "CLOSE TO" ? root.foreground : Color.accent
                    opacity: card.detail.tier === "RELATED" || card.detail.tier === "CLOSE TO" ? 0.7 : 1.0
                    font.family: root.fontFamily
                    font.pixelSize: Style.font.caption
                    font.bold: true
                  }
                }

                Text {
                  textFormat: Text.PlainText
                  text: card.detail.text
                  color: root.foreground
                  opacity: 0.6
                  font.family: root.fontFamily
                  font.pixelSize: Style.font.caption
                  elide: Text.ElideRight
                  width: parent.width - (card.detail.tier !== "" ? tierLabel.implicitWidth + Style.space(8) + parent.spacing : 0)
                  anchors.verticalCenter: parent.verticalCenter
                }
              }
            }

            Text {
              id: copyHint
              textFormat: Text.PlainText
              text: "↵ copy"
              color: root.foreground
              opacity: 0.55
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
              anchors.verticalCenter: parent.verticalCenter
            }
          }

          MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: root.copyShown()
          }
        }

        // ---------- Grid: every emoji, or the matches ----------
        Item {
          visible: root.ready
          width: parent.width
          height: root.gridHeight

          ListView {
            id: grid
            anchors.fill: parent
            clip: true
            interactive: false
            boundsBehavior: Flickable.StopAtBounds
            model: root.layout.rows
            onContentYChanged: root.followScroll()

            delegate: GridRow {
              required property var modelData
              required property int index
              width: grid.width
              row: modelData
            }
          }

          // Discrete wheel scrolling: a notch moves the grid one row, a
          // section's header counting as one, and lands on a row edge, with
          // no glide; a touchpad's small deltas add up to whole rows. It
          // lies over the grid and takes only the wheel, so clicks and
          // hovers reach the emojis. The grid does not flick.
          MouseArea {
            anchors.fill: grid
            acceptedButtons: Qt.NoButton
            onWheel: function(wheel) {
              var dy = wheel.angleDelta.y || wheel.pixelDelta.y
              wheel.accepted = dy !== 0
              if (dy !== 0) root.scrollRows(dy)
            }
          }

          Text {
            visible: root.searching && root.layout.items.length === 0
            textFormat: Text.PlainText
            text: Model.emptyText(root.query)
            color: root.foreground
            opacity: 0.6
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
            wrapMode: Text.WordWrap
            width: parent.width
            anchors.top: parent.top
            anchors.topMargin: Style.space(30)
          }
        }

        // ---------- Bottom bar: the categories and the skin tone ----------
        Item {
          visible: root.ready
          width: parent.width
          height: Style.spacing.controlHeight + Style.space(6)

          PanelSeparator {
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.top: parent.top
            foreground: root.foreground
          }

          Row {
            id: categoryRow
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            readonly property real cellWidth: width / (Model.CATEGORIES.length + 1)

            Repeater {
              model: Model.CATEGORIES

              CategoryButton {
                required property var modelData
                width: categoryRow.cellWidth
                category: modelData
              }
            }

            Button {
              width: categoryRow.cellWidth
              height: Style.spacing.controlHeight
              text: Model.TONE_HANDS[root.tone]
              tooltipText: Model.toneTooltip(root.tone)
              fontSize: Style.font.title
              foreground: root.foreground
              fontFamily: root.fontFamily
              onClicked: root.cycleTone()
            }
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

  // A row of the grid: a section's header with its count, or up to
  // `columns` emojis.
  component GridRow: Item {
    id: grow
    required property var row

    height: row.kind === "header" ? Style.space(24) : width / root.columns

    Item {
      visible: grow.row.kind === "header"
      anchors.fill: parent

      PanelSectionHeader {
        text: grow.row.title.toUpperCase()
        foreground: root.foreground
        fontFamily: root.fontFamily
        anchors.left: parent.left
        anchors.verticalCenter: parent.verticalCenter
      }

      Text {
        textFormat: Text.PlainText
        text: String(grow.row.count)
        color: root.foreground
        opacity: 0.55
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        font.bold: true
        anchors.right: parent.right
        anchors.rightMargin: Style.space(6)
        anchors.verticalCenter: parent.verticalCenter
      }
    }

    Row {
      visible: grow.row.kind === "cells"
      anchors.fill: parent

      Repeater {
        model: grow.row.items

        EmojiCell {
          required property var modelData
          required property int index
          width: grow.width / root.columns
          height: grow.height
          emojiIndex: modelData
          position: grow.row.start + index
        }
      }
    }
  }

  // One emoji of the grid. The pointer shows it on the card, a click copies
  // it; the top hit of a search is framed until the cursor leaves it.
  component EmojiCell: CursorSurface {
    id: cell
    required property int emojiIndex
    required property int position

    hasCursor: root.hovered === position
    current: root.cursor === position
    bordered: root.searching && position === 0 && root.cursor !== 0
    foreground: root.foreground

    Text {
      textFormat: Text.PlainText
      text: root.index ? Model.display(root.index.emojis[cell.emojiIndex], root.tone) : ""
      font.family: root.fontFamily
      font.pixelSize: Style.font.display
      anchors.centerIn: parent
    }

    MouseArea {
      id: cellMouse
      anchors.fill: parent
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onContainsMouseChanged: {
        if (containsMouse) root.hovered = cell.position
        else if (root.hovered === cell.position) root.hovered = -1
      }
      onClicked: {
        root.cursor = cell.position
        root.copyEmoji(cell.emojiIndex)
      }
    }
  }

  // A category of the bottom bar: its icon, and while searching how many
  // matches it holds. It marks the section on top of the grid, or the group
  // a search is narrowed to; a category with nothing in it is dimmed.
  component CategoryButton: Item {
    id: cat
    required property var category

    readonly property int matches: root.result && Model.has(root.result.counts, category.key) ? root.result.counts[category.key] : 0
    readonly property bool active: root.searching ? root.scope === category.key : root.topSection === category.key
    readonly property bool empty: root.searching ? matches === 0 : root.layout.headerRow[category.key] === undefined

    height: Style.spacing.controlHeight
    opacity: empty ? 0.35 : 1.0

    Button {
      anchors.fill: parent
      iconText: cat.category.icon
      iconSize: Style.font.title
      tooltipText: cat.category.label + (cat.matches > 0 ? " · " + cat.matches : "")
      selected: cat.active
      enabled: !cat.empty
      foreground: root.foreground
      fontFamily: root.fontFamily
      onClicked: root.pickCategory(cat.category.key)
    }

    Text {
      visible: cat.matches > 0
      textFormat: Text.PlainText
      text: String(cat.matches)
      color: Color.accent
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption - 1
      font.bold: true
      anchors.top: parent.top
      anchors.right: parent.right
      anchors.rightMargin: Style.space(2)
    }
  }
}
