# PM Tasks — Personal To-Do App

## Overview
A local-only to-do app built for product management work. Features a clean Apple-inspired UI with list and kanban views, desktop push notifications for due dates, bulk task import from macOS Notes, and dark mode. Single-user, no auth required.

## Architecture
- **Node.js + Express** web server on port **3456**
- **SQLite** (`todos.db`) via `better-sqlite3` — WAL mode enabled
- **Vanilla HTML/CSS/JS** frontend — no frameworks
- **Web Notifications API** for desktop push notifications
- **macOS LaunchAgent** (`com.pmtasks.server.plist`) — auto-starts on login, auto-restarts on crash

## Key Files
- `server.js` — Express REST API (CRUD, status updates, notification tracking)
- `public/index.html` — Single-page app with list view, kanban board, modals
- `public/app.js` — All frontend logic (views, drag-and-drop, notifications, paste parser, dark mode)
- `public/style.css` — Apple-inspired design with CSS custom properties, light/dark themes
- `todos.db` — SQLite database (auto-created on first run)
- `package.json` — Dependencies: express@5.2.1, better-sqlite3@12.8.0

## API Endpoints
- `GET /api/todos` — All todos, sorted by completion → priority → due date
- `POST /api/todos` — Create todo (title required; optional: description, due_date, priority, status)
- `PUT /api/todos/:id` — Update todo (syncs status ↔ completed automatically)
- `PATCH /api/todos/:id/status` — Lightweight status change for drag-and-drop (todo/in_progress/done)
- `DELETE /api/todos/:id` — Delete todo
- `POST /api/todos/:id/notified` — Mark todo as notified (prevents duplicate notifications)
- `GET /api/todos/due-soon` — Todos due within 1 hour (server-side, but client prefers its own check)

## Database Schema
```sql
todos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  description   TEXT DEFAULT '',
  due_date      TEXT,              -- ISO 8601 from datetime-local input
  priority      TEXT DEFAULT 'medium',  -- low | medium | high | urgent
  completed     INTEGER DEFAULT 0,
  notified      INTEGER DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now','localtime')),
  completed_at  TEXT,
  status        TEXT DEFAULT 'todo'     -- todo | in_progress | done
)
```

## Features

### Views
- **List view** — filterable by All / Active / Completed
- **Kanban board** — three columns (To Do, In Progress, Done) with drag-and-drop

### Paste from macOS Notes
- Click "Paste List" to open bulk import textarea
- One task per line; optional `| priority` suffix (e.g., `Review PRD | high`)
- Auto-strips macOS Notes formatting: bullets (-, •, *), numbered lists, checkboxes, brackets

### Notifications
- Browser Notification API with permission banner on first visit
- Client-side polling every 30 seconds (avoids UTC/local timezone mismatch with SQLite)
- Notifies for tasks due within 60 minutes or up to 5 minutes overdue
- `requireInteraction: true` — notifications persist until dismissed
- Each todo marked as notified after firing to prevent duplicates

### Dark Mode
- Toggle button (sun/moon icon) in header
- Follows macOS system preference by default (`prefers-color-scheme`)
- Manual override saved to localStorage
- Full dark theme with adjusted shadows, badges, and modals

## Development
```bash
cd "AI Test/todo-app"
npm install
node server.js
# Open http://localhost:3456
```

## Important Notes
- Runs as a macOS LaunchAgent — starts on login, auto-restarts if crashed
- Logs: `pm-tasks.log` and `pm-tasks-error.log` in the app directory
- Due dates are stored as local time (from `datetime-local` input), not UTC
- The `status` and `completed` fields are kept in sync by the server on every write
- No authentication — designed for single-user local use only
