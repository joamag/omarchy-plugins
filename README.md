# joamag's Omarchy plugins

[![Main Workflow](https://github.com/joamag/omarchy-plugins/actions/workflows/main.yml/badge.svg)](https://github.com/joamag/omarchy-plugins/actions/workflows/main.yml)

A collection of plugins for the [Omarchy](https://omarchy.org) shell (Omarchy 4.x, `omarchy-shell` on Quickshell). Each plugin lives in its own folder under `plugins/` and follows the standard `manifest.json` contract, so any folder can be dropped into `~/.config/omarchy/plugins/<id>/` or published as its own git repository for `omarchy plugin add`.

## Plugins

| Plugin | Kind | What it does |
|---|---|---|
| [`joamag.sysmon`](plugins/joamag.sysmon/) | bar-widget | CPU / memory / temperature / GPU / disk in the bar, popup with live meters and top processes |
| [`joamag.docker`](plugins/joamag.docker/) | bar-widget | Running container count in the bar, popup to start / stop / restart containers or open lazydocker |
| [`joamag.stocks`](plugins/joamag.stocks/) | bar-widget | S&P 500, NASDAQ, Dow and a stock watchlist in the bar, popup with range charts and sparklines |
| [`joamag.github`](plugins/joamag.github/) | bar-widget | Review requests, your PRs with CI state, assigned issues and unread notifications via the gh CLI |
| [`joamag.isabella`](plugins/joamag.isabella/) | bar-widget | Today's Isabella house checklist: pending and done counts, tick / cancel / delay from the popup |
| [`joamag.disks`](plugins/joamag.disks/) | bar-widget | Usage per mount with meters, removable media mount / unmount / eject, trash and package cache cleanup |
| [`joamag.suspend`](plugins/joamag.suspend/) | service | Suspends the machine after a period of idle, honouring Stay Awake, idle and sleep inhibitors and the suspend toggle |
| [`joamag.screenoff`](plugins/joamag.screenoff/) | service | Turns the displays off after a period of idle while Stay Awake is on, or right away from a System menu row; any input turns them back on |
| [`joamag.rgb`](plugins/joamag.rgb/) | bar-widget | Case, graphics card and other OpenRGB lighting: on / off, brightness and colour per device, put back when the shell starts |
| [`joamag.files`](plugins/joamag.files/) | bar-widget | File navigator with tabs, list / grid / columns views, previews of pictures, PDFs and videos, archives as folders, copy and move with progress, Trash, drives, bookmarks and git changes; pops out into a window |
| [`joamag.remote`](plugins/joamag.remote/) | bar-widget | Open sessions in the bar, popup with every machine and whether it answers; a click opens TigerVNC through an SSH tunnel that closes with the viewer |
| [`joamag.emoji`](plugins/joamag.emoji/) | bar-widget | Popup to find an emoji by name, alias or a word for the occasion and browse by category in your skin tone, the recently used first; a click copies it |

## Development

Plugins are symlinked into the shell's plugin directory so edits happen in this repo:

```bash
bin/dev-link                      # validate + symlink every plugin, rescan the shell
bin/dev-link joamag.sysmon        # just one
omarchy plugin enable joamag.sysmon --section right
bin/reload                        # after editing QML: restarts the shell (rescanning alone keeps the old compiled code)
bin/reload --rescan               # manifest-only changes, no restart
bin/dev-unlink                    # remove the symlinks again
```

Checks:

```bash
bin/validate-all   # omarchy plugin validate + repo conventions (id namespace, README)
bin/lint           # qmllint syntax pass over every QML file
bin/test           # unit tests with coverage (Node's built-in runner, no npm dependencies)
bin/package        # one installable tarball per plugin under dist/, validated after unpacking
```

`bin/lint` also runs ShellCheck over every script when it is installed. The same four commands run on every push in the [Main Workflow](.github/workflows/main.yml): validate against the upstream Omarchy validator, lint, tests on Node 22 / 24 / 26 with junit results as artifacts, then packaging with the tarballs uploaded as the `plugins` artifact.

Tests live in `test/`, one file per plugin (`test/<name>.test.js`) plus `test/helpers.js` and API fixtures under `test/fixtures/`. Each file walks the plugin's `Model.js` functions in declaration order, then drives the plugin's shell script end to end against fakes on `PATH` (`gh`, `docker`, `curl`) or an in-process HTTP server, so no network or credentials are needed. Coverage is measured over the `Model.js` libraries and the to-do widget's `mcp.js` server and gated at 90% lines and functions; the QML panels only run inside omarchy-shell and are covered by `bin/lint` plus a manual pass. The Files widget's tests also need `bsdtar` (libarchive-tools), `file` and Python 3 on `PATH`; its D-Bus test runs only with `dbus-run-session`, `gdbus` and PyGObject (python3-gi) installed, and is skipped otherwise.

Editing `~/.config/omarchy/shell.json` by hand needs `omarchy-shell shell reloadConfig` before widgets see the new settings. Shell log for debugging plugin load errors: `qs log -p /usr/share/omarchy/shell`. Each plugin answers `omarchy-shell <id> version` so you can confirm which build the shell is running.

## Conventions

- Plugin ids use the `joamag.*` namespace and the folder name equals the id.
- Every plugin has a `README.md` describing interactions, settings and IPC.
- Bar-widget plugins extend `qs.Ui` `Panel` and follow the first-party popup pattern (`KeyboardPanel` + `PanelKeyCatcher`), so keyboard navigation, tooltips and theming match the built-in widgets.
- Helper scripts ship inside the plugin folder and are resolved from the QML file location, never from `$OMARCHY_PATH`.
- Plugins never need root, and keep their settings in `~/.config/omarchy/shell.json` through the shell's own settings API. Anything else they write is what the user asked for (the Files widget copying, moving or trashing files) or an opt-in integration that takes itself out again: the Files widget's **Use as the default file manager** adds a desktop entry, a D-Bus service and two Hyprland bindings and sets the folder default in `mimeapps.list`, and turning it off removes them, puts back a service file or folder default the user had, and leaves the bindings file as it was; its file chooser and launcher settings work the same way.
- Custom properties on `Item`-derived components avoid the built-in anchor line names (`baseline`, `left`, `top`, ...); those are FINAL and make the whole widget fail to load with "Cannot override FINAL property".

## Publishing a plugin

`omarchy plugin add <git-url>` expects `manifest.json` at the repository root, so a plugin is published by splitting its folder into a standalone repo:

```bash
git subtree split --prefix=plugins/joamag.sysmon -b publish/joamag.sysmon
git push git@github.com:joamag/omarchy-sysmon.git publish/joamag.sysmon:main
```
