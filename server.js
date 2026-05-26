const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3456;

// Initialize database
const db = new Database(path.join(__dirname, 'todos.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS todos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    due_date TEXT,
    priority TEXT DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high', 'urgent')),
    completed INTEGER DEFAULT 0,
    notified INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    completed_at TEXT
  )
`);

// Migration: add status column
try {
  db.exec(`ALTER TABLE todos ADD COLUMN status TEXT DEFAULT 'todo' CHECK(status IN ('todo', 'in_progress', 'done'))`);
  db.exec(`UPDATE todos SET status = 'done' WHERE completed = 1`);
} catch (e) {
  // Column already exists
}

// Migration: add archived column for soft-delete
try {
  db.exec(`ALTER TABLE todos ADD COLUMN archived INTEGER DEFAULT 0`);
  db.exec(`ALTER TABLE todos ADD COLUMN archived_at TEXT`);
} catch (e) {
  // Columns already exist
}

// Migration: add tags support
db.exec(`
  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#8e8e93'
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS todo_tags (
    todo_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY (todo_id, tag_id),
    FOREIGN KEY (todo_id) REFERENCES todos(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  )
`);

// Seed default tags if empty
const tagCount = db.prepare('SELECT COUNT(*) as c FROM tags').get().c;
if (tagCount === 0) {
  const insertTag = db.prepare('INSERT INTO tags (name, color) VALUES (?, ?)');
  const defaultTags = [
    ['Marketing', '#ff9f0a'],
    ['Product', '#0a84ff'],
    ['Dev', '#30d158'],
    ['Ops', '#af52de'],
    ['Design', '#ff375f'],
    ['Data', '#5ac8fa'],
    ['Legal', '#8e8e93'],
  ];
  for (const [name, color] of defaultTags) {
    insertTag.run(name, color);
  }
}

// Migration: add sort_order column for kanban reordering
try {
  db.exec(`ALTER TABLE todos ADD COLUMN sort_order INTEGER DEFAULT 0`);
  // Initialize sort_order for existing rows based on current order
  db.exec(`
    UPDATE todos SET sort_order = (
      SELECT COUNT(*) FROM todos t2 WHERE t2.id < todos.id AND t2.status = todos.status
    )
  `);
} catch (e) {
  // Column already exists
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Helper: attach tags to todo objects
function attachTags(todos) {
  const stmt = db.prepare(`
    SELECT t.id, t.name, t.color FROM tags t
    JOIN todo_tags tt ON tt.tag_id = t.id
    WHERE tt.todo_id = ?
  `);
  for (const todo of Array.isArray(todos) ? todos : [todos]) {
    todo.tags = stmt.all(todo.id);
  }
  return todos;
}

function attachTagsSingle(todo) {
  if (!todo) return todo;
  attachTags([todo]);
  return todo;
}

// Get all todos
app.get('/api/todos', (req, res) => {
  const view = req.query.view;
  let todos;
  if (view === 'kanban') {
    todos = db.prepare(`
      SELECT * FROM todos WHERE archived = 0 ORDER BY sort_order ASC, id ASC
    `).all();
  } else {
    todos = db.prepare(`
      SELECT * FROM todos WHERE archived = 0 ORDER BY completed ASC,
      CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
      due_date ASC NULLS LAST
    `).all();
  }
  attachTags(todos);
  res.json(todos);
});

// Reorder cards within a column (saves sort_order for all cards in that column)
// Must be before :id routes so Express doesn't match "reorder" as an id
app.patch('/api/todos/reorder', (req, res) => {
  const { cardIds } = req.body;
  if (!Array.isArray(cardIds)) {
    return res.status(400).json({ error: 'cardIds array required' });
  }
  const update = db.prepare('UPDATE todos SET sort_order = ? WHERE id = ?');
  const reorder = db.transaction((ids) => {
    ids.forEach((id, index) => {
      update.run(index, id);
    });
  });
  reorder(cardIds);
  res.json({ success: true });
});

// Get todos due soon (for notifications) — must be before :id routes
app.get('/api/todos/due-soon', (req, res) => {
  const todos = db.prepare(`
    SELECT * FROM todos
    WHERE completed = 0 AND archived = 0 AND due_date IS NOT NULL AND notified = 0
    AND datetime(due_date) <= datetime('now', '+1 hour')
    AND datetime(due_date) >= datetime('now', '-5 minutes')
  `).all();
  res.json(todos);
});

// Create todo
app.post('/api/todos', (req, res) => {
  const { title, description, due_date, priority, status, tag_ids } = req.body;
  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Title is required' });
  }
  const todoStatus = status || 'todo';
  const completed = todoStatus === 'done' ? 1 : 0;
  const completedAt = todoStatus === 'done' ? new Date().toISOString() : null;

  // Push existing tasks in the same status down to make room at the top
  db.prepare('UPDATE todos SET sort_order = sort_order + 1 WHERE status = ? AND archived = 0').run(todoStatus);

  const result = db.prepare(
    'INSERT INTO todos (title, description, due_date, priority, status, completed, completed_at, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0)'
  ).run(title.trim(), description || '', due_date || null, priority || 'medium', todoStatus, completed, completedAt);

  // Attach tags
  if (Array.isArray(tag_ids) && tag_ids.length > 0) {
    const insertTag = db.prepare('INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)');
    for (const tagId of tag_ids) {
      insertTag.run(result.lastInsertRowid, tagId);
    }
  }

  const todo = db.prepare('SELECT * FROM todos WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(attachTagsSingle(todo));
});

// Update todo
app.put('/api/todos/:id', (req, res) => {
  const { title, description, due_date, priority, completed, status, tag_ids } = req.body;
  const existing = db.prepare('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  let newStatus = status ?? existing.status ?? 'todo';
  let newCompleted = existing.completed;
  let completedAt = existing.completed_at;

  // Sync status and completed
  if (status !== undefined) {
    newCompleted = status === 'done' ? 1 : 0;
    completedAt = status === 'done' && !existing.completed ? new Date().toISOString() : (status === 'done' ? existing.completed_at : null);
  } else if (completed !== undefined) {
    newCompleted = completed ? 1 : 0;
    newStatus = completed ? 'done' : (existing.status === 'done' ? 'todo' : existing.status);
    completedAt = completed && !existing.completed ? new Date().toISOString() : (completed ? existing.completed_at : null);
  }

  db.prepare(`
    UPDATE todos SET title = ?, description = ?, due_date = ?, priority = ?, completed = ?, completed_at = ?, status = ?
    WHERE id = ?
  `).run(
    title ?? existing.title,
    description ?? existing.description,
    due_date !== undefined ? due_date : existing.due_date,
    priority ?? existing.priority,
    newCompleted,
    completedAt,
    newStatus,
    req.params.id
  );

  // Update tags if provided
  if (Array.isArray(tag_ids)) {
    db.prepare('DELETE FROM todo_tags WHERE todo_id = ?').run(req.params.id);
    const insertTag = db.prepare('INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)');
    for (const tagId of tag_ids) {
      insertTag.run(req.params.id, tagId);
    }
  }

  const todo = db.prepare('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  res.json(attachTagsSingle(todo));
});

// Update status (lightweight, for drag-and-drop)
app.patch('/api/todos/:id/status', (req, res) => {
  const { status } = req.body;
  if (!['todo', 'in_progress', 'done'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  const existing = db.prepare('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  const completed = status === 'done' ? 1 : 0;
  const completedAt = status === 'done' ? (existing.completed_at || new Date().toISOString()) : null;

  db.prepare('UPDATE todos SET status = ?, completed = ?, completed_at = ? WHERE id = ?')
    .run(status, completed, completedAt, req.params.id);

  const todo = db.prepare('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  res.json(todo);
});


// Archive todo (soft delete)
app.delete('/api/todos/:id', (req, res) => {
  db.prepare('UPDATE todos SET archived = 1, archived_at = ? WHERE id = ?')
    .run(new Date().toISOString(), req.params.id);
  res.status(204).end();
});

// Get archived todos
app.get('/api/archive', (req, res) => {
  const todos = db.prepare(`
    SELECT * FROM todos WHERE archived = 1 ORDER BY archived_at DESC
  `).all();
  res.json(todos);
});

// Restore from archive
app.post('/api/todos/:id/restore', (req, res) => {
  db.prepare('UPDATE todos SET archived = 0, archived_at = NULL WHERE id = ?')
    .run(req.params.id);
  const todo = db.prepare('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  res.json(todo);
});

// Permanently delete
app.delete('/api/todos/:id/permanent', (req, res) => {
  db.prepare('DELETE FROM todos WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

// Mark as notified
app.post('/api/todos/:id/notified', (req, res) => {
  db.prepare('UPDATE todos SET notified = 1 WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

// ==================== TAGS ====================

// Get all tags
app.get('/api/tags', (req, res) => {
  const tags = db.prepare('SELECT * FROM tags ORDER BY name').all();
  res.json(tags);
});

// Create tag
app.post('/api/tags', (req, res) => {
  const { name, color } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Name required' });
  try {
    const result = db.prepare('INSERT INTO tags (name, color) VALUES (?, ?)').run(name.trim(), color || '#8e8e93');
    const tag = db.prepare('SELECT * FROM tags WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(tag);
  } catch (e) {
    res.status(409).json({ error: 'Tag already exists' });
  }
});

// Delete tag
app.delete('/api/tags/:id', (req, res) => {
  db.prepare('DELETE FROM tags WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

app.listen(PORT, () => {
  console.log(`Todo app running at http://localhost:${PORT}`);
});
