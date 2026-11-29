# joamag.remote

Remote desktops of your machines from the Omarchy bar: a monitor icon with the number of open viewers, and a popup with the open sessions, a table of your machines with how each one answered, and a quick connect field. A click on a machine opens an SSH tunnel to its VNC server on a free local port and TigerVNC on that port; closing the viewer closes the tunnel, so nothing is left running in the background.

## Interactions

- Left click on the bar icon: open the popup, which checks every machine as it opens. Arrow keys or `j`/`k` move over the open sessions and the machines, Enter activates, Esc closes, Tab switches to the neighbouring panel.
- Middle click on the bar icon: check the machines again.
- Session left click / Enter / **Focus**: bring its viewer to the front. `x`, Delete or **Close**: close the viewer and its tunnel.
- Machine left click / Enter: connect, or focus its viewer when one is open. A machine the check found offline is not tried; a note says it did not answer.
- Column header click: sort the machines by that column, again to reverse.
- `r`: check the machines again. `a`: type in the quick connect field, where Enter connects and Esc leaves.
- Quick connect: `host`, `user@host` or `user@host:port`. A machine not in the list yet is added to the `machines` setting once its viewer opens.
- With no machine set up and no session open, the popup opens on a welcome panel that lists the hosts found in `~/.ssh/config` and `~/.ssh/known_hosts`. Click, Enter or **Add** puts one in the `machines` setting with VNC port 5900; the panel stays until the popup closes, so several can be added in a row.

## States

| State | Bar | Popup |
|---|---|---|
| TigerVNC or OpenSSH missing | dimmed icon | What to install |
| No machine set up | icon | Welcome panel with the hosts from your SSH files, and quick connect |
| No session | icon | Sessions, machines and quick connect |
| Sessions open | icon + open count | The sessions on top, each with its tunnel and elapsed time |

A machine row shows `checking` while the popup checks, then the time its SSH port took to answer, `offline` when it did not within two seconds, `connecting` while its tunnel comes up, and the session's elapsed time while its viewer is open.

## Settings

Inline on the widget entry in `~/.config/omarchy/shell.json`:

| Key | Default | Meaning |
|---|---|---|
| `machines` | `""` | Comma separated `[user@]host[:port]`, the port being the VNC server's on that machine (5900 when left out). A machine without a user signs in as `~/.ssh/config` says. Grouped in the table by domain, `.hive` for `hgomes.hive`. |

For example:

```json
{
  "id": "joamag.remote",
  "machines": "joamag@hgomes.hive, pie2.hive, oak.home:5910"
}
```

## IPC

```
omarchy-shell joamag.remote toggle
omarchy-shell joamag.remote refresh
omarchy-shell joamag.remote version
```

## Data source

`remote.sh check` resolves each machine's host name and SSH port with `ssh -G`, as ssh itself would after `~/.ssh/config`, and times a plain TCP connection to it, all machines at once. It never signs in, so opening the popup asks nothing of the 1Password agent.

`remote.sh hosts` lists the Host names of `~/.ssh/config` and the names in `~/.ssh/known_hosts` for the welcome panel, leaving out patterns, hashed entries, entries on another port, addresses, localhost and code hosts such as github.com.

A connection runs `remote.sh session`, detached from the shell: it takes the first free local port from 5901, opens `ssh -N -L <port>:localhost:<vnc port>` in batch mode, waits for the forward to listen and runs `vncviewer localhost::<port>`. When the viewer exits, or `remote.sh close` stops it, the tunnel goes with it. Each session keeps a one-line state file in `$XDG_RUNTIME_DIR/joamag.remote`, which `remote.sh list` reads, so the popup finds its sessions again after a shell restart. When ssh fails before the tunnel is up, its last words are shown once in the popup.
