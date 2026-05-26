# TaskBlast

A local-only to-do app with a clean Apple-inspired UI. Kanban board and list views, drag-and-drop, tags, dark mode, desktop notifications, bulk paste import, and undo support.

![Node.js](https://img.shields.io/badge/Node.js-18%2B-green) ![SQLite](https://img.shields.io/badge/SQLite-via%20better--sqlite3-blue) ![No frameworks](https://img.shields.io/badge/Frontend-Vanilla%20JS-yellow)

## Features

- **Kanban board** with drag-and-drop between To Do / In Progress / Done columns
- **List view** with All / Active / Completed filters
- **New task modal** triggered by the "+ New" button or pressing `N`
- **Undo** with Ctrl/Cmd+Z (create, complete, delete, edit, move)
- **Tags** with color picker
- **Due date notifications** via the browser Notification API
- **Bulk paste import** from macOS Notes (strips formatting automatically)
- **Dark mode** that follows your system preference (with manual override)
- **Archive** for soft-deleted tasks with restore support
- **Confetti** when you complete a task

## Setup

### Prerequisites

- [Node.js](https://nodejs.org/) v18 or later

### Install and run

```bash
git clone https://github.com/mhirst/local-to-do.git
cd local-to-do
npm install
node server.js
```

Open [http://localhost:3456](http://localhost:3456) in your browser.

The SQLite database (`todos.db`) is created automatically on first run.

### Run on startup (macOS)

To auto-start the app when you log in, create a LaunchAgent:

```bash
cat > ~/Library/LaunchAgents/com.pmtasks.server.plist << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.pmtasks.server</string>
    <key>ProgramArguments</key>
    <array>
        <string>/usr/local/bin/node</string>
        <string>/PATH/TO/local-to-do/server.js</string>
    </array>
    <key>WorkingDirectory</key>
    <string>/PATH/TO/local-to-do</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>/PATH/TO/local-to-do/pm-tasks.log</string>
    <key>StandardErrorPath</key>
    <string>/PATH/TO/local-to-do/pm-tasks-error.log</string>
</dict>
</plist>
EOF
```

Replace `/PATH/TO/local-to-do` with the actual path, and `/usr/local/bin/node` with the output of `which node`. Then load it:

```bash
launchctl load ~/Library/LaunchAgents/com.pmtasks.server.plist
```

### Keyboard shortcuts

| Key | Action |
|-----|--------|
| `N` | Open new task modal |
| `Esc` | Close modals / cancel drag |
| `Ctrl/Cmd+Z` | Undo last action |

## Tech stack

- **Backend:** Node.js + Express 5, SQLite via better-sqlite3 (WAL mode)
- **Frontend:** Vanilla HTML/CSS/JS (no build step, no frameworks)
- **Notifications:** Web Notifications API with client-side polling

## License

MIT
