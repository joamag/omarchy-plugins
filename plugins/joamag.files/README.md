# joamag.files

A file navigator in the Omarchy bar, in the spirit of GNOME Files: a popup under its bar button that pops out into its own window, with tabs. It complements Nautilus rather than replacing it, so anything it does not cover is one click (or `N`) away, opened at the folder on screen; it can also be the [default file manager](#default-file-manager) the rest of the desktop opens folders in.

## Layout

- **Header**: back, forward, up, a Go to button (in the popup), the path bar, the filter, the List / Grid / Columns switch, the hidden files toggle (the eye: dot files and folders shown or not, remembered across restarts), the preview pane, pop out or dock, and a ⋮ menu (new folder or file, paste, select all, hidden files, places, type to jump, sort, bookmark, Nautilus, Settings).
- **Places** beside the folder, in the popup and the window: the standard folders, the bookmarks shared with Nautilus, drives with their free space and eject or mount, Recent and the Trash. Drag its edge to size it (double click it for the default width). Show places and Hide places in the ⋮ menu show or hide it in both, remembered across restarts; the popup is wider by the sidebar, so the folder keeps its room.
- **Tabs** under the header, each with its place glyph, its name and its number for the `1`-`9` keys; `+` opens a new one at the same folder.
- **The folder** as a list (name, type, size, date, sortable by clicking a column), a grid with the pictures themselves for images, the first page of PDFs and thumbnails for videos, audio, documents and fonts, or columns from the root of the path down to the folder on screen, followed by the folder under the cursor or the file's preview. Opening or closing a column slides the strip over quickly, and only that column is added or taken away; folders seen lately show at once while they are read again. Each column keeps the folder it leads through in sight. Drag a column's divider to size every column (double click it to fit the longest names); columns scrolled off to one side come back with Shift+wheel, a sideways swipe, or the ‹ › at that edge. Recent, Trash and search results also say where each item lives.
- **Preview pane** (`i`): the selected file up close, as large as the pane allows: pictures; PDF pages, with ‹ › (or `<` `>`) to turn them and the page count; a frame of a video, an album cover, the first page of an office document or a font sample from the thumbnailers the system registers (the ones Nautilus uses); or the first lines of a text file (a binary file says so instead of showing noise). Under it the kind, size, date and folder, and Open / Open with, Open / In new tab, or Restore / Delete. Drag its edge to make it wider or narrower (double click it for the default width); the popup and the window each keep their own width.
- **Large preview** (Space): the item under the cursor over the whole view, the way Quick Look shows it. Pictures fill it, PDFs turn their pages (`<` `>`), text and code scroll with line numbers (the first 256 kB), video and music start playing as soon as they show (`p` or a click pauses and plays; they stop when the preview moves on or closes), folders and archives list what they hold, documents and fonts show their thumbnail, and anything else its details. `j` `k` or the arrows step to the previous and next item with the cursor following, Enter opens it, `o` picks the app, and Space or Esc closes it. Playing needs Qt Multimedia (`qt6-multimedia`); without it video and music show their still.
- **Git**: in a git repository every changed item carries a letter after its name, in each view, and its name takes that colour: M modified, A added, R renamed, U untracked, and C, in red, for a conflict. A folder holding changes shows a dot. The footer shows the branch, how far it is ahead of or behind its upstream, and the number of changes (with how many are marked, past the 5,000 it lists), and all of it follows what changes on disk, and staging or commits made elsewhere within 5 seconds.
- **Footer**: a progress line with Cancel while a long copy or move runs, the full path of the item under the cursor (or of the folder on screen) on a line of its own, the item count and the selection on the left, the branch and the changes in a git repository, the clipboard, hidden files and free space on the right, the action buttons, and a line of key hints.
- **Window**: the same view in a regular window that Hyprland moves, resizes and tiles.

The popup and the window share the tabs; they are saved on the widget's `shell.json` entry and come back after a restart. The window is never open together with the popup: popping out closes the popup, docking (or a left click on the bar button) closes the window.

Things move the way Hyprland's windows do, on the same easeOutQuint curve and only as long as they need to: a folder's files slide in from the side it comes from while the column heads stay put, the large preview grows out of the item under the cursor and shrinks back into it, views and tabs crossfade, files that come or go fade while the rest settle into place, menus, Ctrl+P and notes pop in, the cards that ask something (a name, a conflict, a confirmation) and the key sheet fade in growing and fade out shrinking, and pictures fade in as they are read. With Hyprland's animations off (`omarchy toggle animations`), nothing moves.

## Interactions

- Left click on the bar: open the popup, or dock the window back into it. Right click: pop out into a window or dock. Middle click: open the folder on screen in Nautilus.
- Click selects, Ctrl+click adds to the selection, Shift+click selects a range, double click opens. Right click on an item or on empty space opens a menu; every view keeps some blank space below its last item, so the folder's own menu is a right click away even in a full folder. The highlight under the pointer hides while you use the keys, until the mouse moves again.
- Dragging from blank space draws a rectangle that selects what it crosses: off a name in the list or a column (the size and date columns, below the rows), off the tiles in the grid. Ctrl+drag adds to the selection; dragging a name or a tile still moves the files.
- The mouse's back and forward buttons go back and forward, as the ‹ and › buttons do.
- The pointer shows what is under it: the sideways arrows on the edges of the sidebar and the preview and on the column dividers, a hand over buttons and places, a text cursor in fields.
- A middle click or Ctrl+double click on a folder (or an archive) opens it in a new tab. In the sidebar, the path bar, the Go to card and the columns' parent folders, Ctrl+click and middle click open a new tab.
- Ctrl+P jumps to a folder: the other open tabs, the folders opened here (the last 50, remembered across restarts), the folders used lately in any app, the bookmarks, the standard folders and the mounted drives, narrowed as you type by letters in order the way an editor's quick open matches (`dl` finds Downloads). A typed `/` or `~` path is offered last. Enter or a click opens the folder in the tab (a folder open in another tab switches to it), Ctrl+Enter, Ctrl+click or a middle click opens it in a new tab.
- The wheel scrolls in whole rows with no glide: the system's wheel step per notch (three rows by default), one row of tiles in the grid, one column sideways in the columns view; a touchpad's movement adds up to whole rows. Pressing and dragging never scrolls the list, it moves files.
- `f`, then the start of a name, finds it the way typing does in Explorer: the cursor goes to the first name after it that starts with those letters, the same letter again goes on to the next, and a small box shows what was typed. It stops a second after the last letter, with Esc, or with Enter, which opens what was found.
- Type to jump, ticked in the ⋮ menu (remembered across restarts), does without the `f`: a letter or a digit typed over the folder, or any character past ASCII, which no shortcut takes, starts finding at once. The keys that are letters or digits then take Alt (Alt+j moves, Alt+l opens, Alt+1 goes to the first tab), while Space, Enter, `/`, `?`, the arrows and the Ctrl keys stay as they are; the hint line, the `?` sheet and the menus show the keys that way while it is on. The large preview, the menus and the cards that ask something keep their plain letters.
- Copy path in the menu of a file or folder copies the full path of the item, or of every selected one, a line each, to paste into a terminal, an editor or a chat.
- Click a path segment to go there, or the empty end of the path bar to type a path (`~/Downloads`, `/etc`, `file:///…`, or a name relative to the folder on screen).
- Type in the filter to narrow the folder on screen as you type; Enter searches every folder below it by name (hidden files too while they are shown), ↓ goes to the results, Esc clears. A search lists the first 200 matches and walks for up to 15 seconds, so a name deep below a big folder is found sooner from a closer one; the status line says when the 200 are reached.
- Drag files onto a folder, a tab, a sidebar place or a path segment to move them there (hold Ctrl to copy), or out to another app. Files dropped from another app are copied in.
- Copy and cut put files on the clipboard in every form apps look for, all at once: the file managers' own (`x-special/gnome-copied-files`, which also says copy or cut), the `text/uri-list` browsers and most apps read, and the paths as plain text. A picture goes as a file, not as its pixels, since Nautilus would paste those as a new "Pasted image". So files copied here paste in Nautilus, Thunar or Dolphin (a cut moves them), attach in a browser or a chat app, and paste as paths in a terminal. Files copied or cut in a file manager, or copied as a file list by any app, paste here. Opening the widget picks up what is on the clipboard, so the count in the status line and the dimmed cut files stay right. Members of an archive are not files until they are taken out, so copying them empties the shared clipboard and only this widget pastes them.
- Paste where a name is already taken asks first: skip, keep both (the new one becomes `name (copy).ext`) or replace (the old one goes to the Trash), for that file or for the rest too. Pasting next to the original makes a copy without asking.
- Move to Trash shows a note with Undo (or Ctrl+Z); in the Trash, Enter restores an item to where it was (under a "(copy)" name if that name was taken again meanwhile). Delete for good and Empty Trash ask first.
- Opening a drive that is not mounted mounts it; the eject button in the sidebar unmounts and ejects it, and any tab on it goes home.

## Archives

Zip files and everything else `bsdtar` reads (tar, tar.gz / xz / zst / bz2, 7z, rar, iso, cpio) open like folders:

- **Browse inside**: Enter, `l` or a double click opens an archive as a read-only folder in the tab; the path bar runs through it (`Downloads › photos.zip › 2024`), `h` climbs out. Files inside preview like any other (they are taken out into the cache as they are looked at) and open in their app; an archive inside an archive opens as a folder too. Renaming, the Trash and pasting are off inside, and dragging out is not offered: copy instead.
- **Copy out**: `y` (or Copy out) inside the archive, then `p` in any folder: the files are extracted aside and moved into place through the usual paste, so a name that is taken is asked about.
- **Extract**: Extract here (`E`, or from the menus) unpacks into a new folder beside the archive, named after its single top folder or after the archive, under a free name. Extract to… asks for the folder (made if missing; files already in it are kept), for the whole archive or for what is selected inside it. Both show the progress line with Cancel: a cancelled extraction takes away the folder it made, while one into a folder that was there already leaves what it extracted so far.
- **In the preview pane**: an archive under the cursor lists what it holds, with the file and folder counts and the unpacked size.
- **Compress**: `Z` or Compress to .zip… packs the selection into a new archive beside it; the name is asked for (`Archive.zip` or the item's name), and its suffix picks the format: `.zip`, `.7z`, `.tar`, `.tar.gz`, `.tar.xz`, `.tar.zst` or `.tar.bz2`.

## Keys

The panel keys of the other widgets and the Nautilus shortcuts both work; `?` shows them all. With Type to jump on, the letter and digit keys below take Alt (Alt+j, Alt+E, Alt+1), and typing a name is what `f` does.

| Keys | Does |
|---|---|
| `j` `k` `↓` `↑` | Move (in the grid, the arrows move by rows); a single selected file, a clicked one, moves along, several stay |
| `J` `K`, Shift+`↓` `↑` | Extend the selection |
| `l`, Enter | Open (`l` only enters folders) |
| `h`, Backspace, Alt+`↑` | Up a folder |
| Alt+`←` Alt+`→` | Back, forward |
| Space | Large preview (inside it: `j` `k` step, `p` plays, Enter opens, Space or Esc closes) |
| Ctrl+Space, Ctrl+A | Select, select all |
| `y` `x` `p`, Ctrl+C X V | Copy, cut, paste |
| `r`, F2 | Rename (Enter keeps it, Esc cancels) |
| `a`, Ctrl+Shift+N, `n` | New folder, new file |
| `d`, Delete | Move to Trash (delete for good inside the Trash) |
| Ctrl+Z | Undo the last move to the Trash |
| Shift+Delete | Delete for good |
| `o` | Open with |
| `E` | Extract the archive under the cursor here (inside an archive: all of it) |
| `Z` | Compress the selection |
| `<` `>` | Previous, next page of the PDF in the preview pane or the large preview |
| `/`, Ctrl+F | Filter; Enter searches below |
| `f` | Find a name by typing its start (Enter opens it, Esc stops) |
| `g` | Go to: `h` home, `k` desktop, `D` documents, `d` downloads, `m` music, `p` pictures, `v` videos, `r` recent, `t` trash, `/` system, digits for bookmarks and drives |
| `e`, Ctrl+L | Type a path |
| Ctrl+P | Jump to a recent folder (`↑` `↓` or Ctrl+N Ctrl+P choose, Ctrl+Enter opens in a new tab) |
| `t` `q`, Ctrl+T Ctrl+W | New tab, close tab |
| `[` `]`, Ctrl+Tab, Ctrl+PageUp PageDown | Previous, next tab |
| `1`-`9` | Go to a tab |
| `v`, Ctrl+1 2 3 | List, grid, columns |
| `.`, Ctrl+H | Hidden files |
| `i` | Preview pane |
| `s` | Sort by the next column (click a column header to flip its direction) |
| Ctrl+D | Bookmark the folder (shared with Nautilus) |
| `w` | Pop out or dock |
| `N` | Open in Nautilus |
| Esc | Close a menu, then clear the clipboard, the selection and the filter, then close |
| Tab | Next widget's popup |

## Settings

Inline on the widget entry in `~/.config/omarchy/shell.json`; the widget writes them itself as you switch. The three integrations are turned on and off from **Settings** at the end of the ⋮ menu (and of the right click menu on blank space), ticked while on; Omarchy has no settings window for a widget's options, and `omarchy bar set joamag.files KEY true --json` works too. Settings is left out while an app's dialog is on screen.

| Key | Default | Meaning |
|---|---|---|
| `showHidden` | `false` | Show dot files |
| `showPreview` | `false` | Show the preview pane |
| `showPlaces` | `true` | Show the places sidebar in the popup and the window |
| `typeToJump` | `false` | Type a name to jump to it, with Alt for the letter keys |
| `sortKey` | `"name"` | `name`, `modified`, `size` or `type`; folders always come first |
| `sortDescending` | `false` | Reverse the order |
| `columnWidth` | `190` | Width of each column in the columns view, 120 to 480, set by dragging a divider |
| `sidebarWidth` | `210` | Width of the places sidebar, 150 to 360, set by dragging its edge |
| `previewWidth` | `240` | Width of the preview pane in the popup, 180 to 560, set by dragging its edge |
| `windowPreviewWidth` | `290` | Width of the preview pane in the window, 180 to 560, set by dragging its edge |
| `defaultFileManager` | `false` | Open folders from other apps, Show in folder and Super+Shift+F in the widget (see [Default file manager](#default-file-manager)) |
| `fileChooser` | `false` | Show apps' Open and Save dialogs in the widget (see [File chooser](#file-chooser)) |
| `launcherEntry` | `false` | List Files in the app launcher; picking it opens the window |
| `tabs` | `[]` | The open tabs as `{ "path": …, "view": "list" \| "grid" \| "columns" }`; empty opens home |
| `activeTab` | `0` | The tab on screen |
| `recentFolders` | `[]` | The folders opened here, newest first, for Ctrl+P |

## Default file manager

Turn on **Use as the default file manager** in the ⋮ menu's Settings and the widget takes over from Nautilus (or Omarchy's Files):

- Folders other apps open (`xdg-open`, a download's "Open folder", `xdg-open .` in a terminal) show in the widget. A remote location (`sftp://`, `smb://`) still goes to the previous file manager.
- "Show in folder" in a browser or another app opens the folder with the file picked. Apps ask for it over D-Bus (`org.freedesktop.FileManager1`), and a small service, `filemanager1.py`, answers for the widget. While Nautilus has a window open it keeps that name, and the widget takes over once Nautilus closes; it never takes the name away.
- Super+Shift+F opens or closes the popup, and Super+Alt+Shift+F shows the focused terminal's folder.

A folder from another app shows in the popup, or in the window when the widget is popped out, brought to the front on its workspace. When the widget is not running (not in the bar, or the shell is restarting), the previous file manager opens it.

Switching it on adds a hidden app, `~/.local/share/applications/joamag-files.desktop`, and makes it the folder default with `xdg-mime`, remembering the previous one. It also adds the D-Bus service file in `~/.local/share/dbus-1/services/` (setting aside one you already had there) and a marked block of two `o.rebind` lines at the end of `~/.config/hypr/bindings.lua`. Switching it off takes all of that out again: the folder default goes back to the system's, or to the one you had picked, a D-Bus service file you had comes back, and your bindings file is left as it was. The setting is applied again at every start, so a `shell.json` edited by hand is followed too, and the block stays where it is among other widgets' blocks. Turn it off before removing the widget.

## File chooser

Turn on **Show apps' Open and Save dialogs in Files** in the ⋮ menu's Settings and the dialogs apps ask the desktop portal for (Chrome's Save as and upload buttons, Firefox, Flatpak apps) show in the widget's window instead of the GTK dialog: the sidebar, tabs, list, grid or columns, preview and Ctrl+P, floated over the app with a band at the bottom. The band has a row of the places saved in lately, the name to save as (its stem picked, ready to type over), the app's file types, Cancel and the app's own word for going ahead (Save, Open, Upload).

- Saving: type a name and press Enter, or Ctrl+S, or pick a place in the row first. Enter on a file takes its name. A name already there asks to go back, keep both (the new file gets a "(copy)" name) or replace it.
- Opening: Enter or a double click on a file opens it; Ctrl+Space, Ctrl+click and Shift pick several when the app takes several. Files the chosen type leaves out are faded.
- Picking a folder: go into it and press Ctrl+S, or select it.
- Tab goes to the name, Esc cancels, and closing the window cancels too.

While a dialog is on, it borrows the widget's view: the popup stays shut and a popped out window turns into the dialog, which the folder icon, the file manager keys and the launcher entry show again on the workspace on screen, even once its window was lost; the folders and tabs you had come back when it ends. When the widget is not running, the request goes on to the GTK dialog, so apps always get one; so does a request with choices of the app's own (the encoding to open a file in), which the widget has no controls for. A dialog on screen when the shell restarts comes back once the widget is up again.

Switching it on adds a small service, `filechooser.py`, as `org.freedesktop.impl.portal.desktop.joamag.files` (its D-Bus service file in `~/.local/share/dbus-1/services/` and a portal file in `~/.local/share/xdg-desktop-portal/portals/`), prefers it for file chooser dialogs in `~/.config/xdg-desktop-portal/hyprland-portals.conf` (setting aside a file chooser you had picked there, or making that file from the preferences the portal went by when you had none: your `portals.conf`, or the system's), restarts the desktop portal so it reads that, and adds a marked block at the end of `~/.config/hypr/hyprland.lua` with the rule that floats the dialog. Switching it off takes all of that out again and puts back what you had; a file it made that you changed since stays, without its line. Turn it off before removing the widget.

## IPC

```
omarchy-shell joamag.files toggle
omarchy-shell joamag.files go ~/Downloads
omarchy-shell joamag.files reveal ~/Downloads/report.pdf
omarchy-shell joamag.files summon
omarchy-shell joamag.files popOut
omarchy-shell joamag.files dock
omarchy-shell joamag.files window
omarchy-shell joamag.files version
```

`reveal` opens the folder holding an item with the cursor on it. `summon` is what Super+Shift+F runs as the default file manager: it opens or closes the popup, or brings the popped out window to the front. `window` is what the launcher entry runs: it pops the window out, or brings it to the front. `filechooser.py` uses `choose ID REQUEST` and `chooserClose ID` to hand dialogs to the widget.

## Data source

Qt's folder model (`Qt.labs.folderlistmodel`) lists the folder on screen and follows changes on disk while the widget shows, but for a folder on or right beside a FUSE or network mount (from `findmnt`): it reads every entry while holding a lock the next folder change waits on, so one mount that stopped answering would freeze the whole shell. `files.sh` lists those instead, giving each such mount 2 seconds to answer and showing one that does not as a folder it cannot read, and lists them again every 5 seconds while they are on screen. Everything else goes through `files.sh`: the standard folders (`xdg-user-dir`), the GTK bookmarks file Nautilus uses, drives from `lsblk` and `df`, Recent from `recently-used.xbel`, the Trash from `~/.local/share/Trash` (items trashed on other drives stay in that drive's own trash), search with `find`, the branch and changes of a git repository from `git status` (which never runs the hooks, filters or fsmonitor a repository's own config names, never takes its lock, and gives up after 5 seconds), files open in the app GIO picks for them (`gio open`, the default Open with marks), "Open with" from `gio mime`, and thumbnails from the `.thumbnailer` files the system registers, made once per version of a file and kept in `~/.cache/joamag-files/thumbnails` (pictures unused for three months are dropped). PDF pages are drawn by Qt's PDF reader, each read at just the size it is shown, worked out from the page sizes `pdfinfo` gives; where either is not installed (`qt6-webengine` ships the reader, and `poppler`, which the Papers viewer needs, ships `pdfinfo`) the PDF thumbnailer draws the first page. Archives are listed, extracted and made with `bsdtar` (libarchive, which pacman itself depends on); members looked at inside an archive are kept in `~/.cache/joamag-files/archives` for a week. The clipboard is set by `clipboard.py`, a small standard-library Python helper that speaks Wayland's data-control protocol to offer several formats at once and serves pastes in the background until something else is copied; without Python it falls back to `wl-copy` with the file managers' form only, and reading goes through `wl-paste`. Without wl-clipboard the widget keeps its own clipboard. Copies run `cp -a` and moves `mv`, with the progress measured as the copy lands; Cancel stops the item in flight, and a cancelled copy removes what it wrote. The Trash, restore, mount and eject go through `gio`. As the default file manager, the folder default is set with `xdg-mime`, and `filemanager1.py` (Python with PyGObject, which Omarchy installs) answers `org.freedesktop.FileManager1` on the session bus; as the file chooser, `filechooser.py` answers the desktop portal's `org.freedesktop.impl.portal.FileChooser` the same way. Nothing needs root.

Network shares, editing inside archives and file properties stay with Nautilus.
