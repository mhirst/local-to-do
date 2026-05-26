const API = '/api/todos';
let currentFilter = 'all';
let currentView = 'kanban';
let editingId = null;
let draggedCardId = null;
let allTags = [];

// ==================== UNDO SYSTEM ====================

const undoStack = [];
const MAX_UNDO = 20;
let undoToast = null;
let undoToastTimer = null;

function pushUndo(action) {
  undoStack.push(action);
  if (undoStack.length > MAX_UNDO) undoStack.shift();
}

async function performUndo() {
  if (undoStack.length === 0) return;
  const action = undoStack.pop();
  await action.undo();
  loadTodos();
  hideUndoToast();
}

function showUndoToast(label) {
  if (!undoToast) {
    undoToast = document.createElement('div');
    undoToast.className = 'undo-toast';
    undoToast.innerHTML = `
      <span class="undo-toast-label"></span>
      <button class="undo-toast-btn">Undo</button>
      <button class="undo-toast-dismiss">&times;</button>
    `;
    document.body.appendChild(undoToast);
    undoToast.querySelector('.undo-toast-btn').addEventListener('click', performUndo);
    undoToast.querySelector('.undo-toast-dismiss').addEventListener('click', hideUndoToast);
  }
  undoToast.querySelector('.undo-toast-label').textContent = label;
  undoToast.classList.remove('hiding');
  undoToast.classList.add('visible');

  clearTimeout(undoToastTimer);
  undoToastTimer = setTimeout(hideUndoToast, 5000);
}

function hideUndoToast() {
  if (!undoToast) return;
  clearTimeout(undoToastTimer);
  undoToast.classList.add('hiding');
  undoToast.addEventListener('animationend', function handler() {
    undoToast.classList.remove('visible', 'hiding');
    undoToast.removeEventListener('animationend', handler);
  });
}

// DOM elements
const form = document.getElementById('todo-form');
const titleInput = document.getElementById('title');
const descInput = document.getElementById('description');
const dueDateInput = document.getElementById('due-date');
const priorityInput = document.getElementById('priority');
const todoList = document.getElementById('todo-list');
const emptyState = document.getElementById('empty-state');
const editModal = document.getElementById('edit-modal');
const editForm = document.getElementById('edit-form');
const notifBanner = document.getElementById('notification-banner');
const pasteSection = document.getElementById('paste-section');
const pasteInput = document.getElementById('paste-input');
const kanbanBoard = document.getElementById('kanban-board');
const appContainer = document.getElementById('app');
const listControls = document.getElementById('list-controls');
const kanbanControls = document.getElementById('kanban-controls');
const newTaskModal = document.getElementById('new-task-modal');

// Load tags then todos on start
loadTags().then(() => loadTodos());

async function loadTags() {
  const res = await fetch('/api/tags');
  allTags = await res.json();
}

function renderTagChipsInline(tags) {
  if (!tags || tags.length === 0) return '';
  return tags.map(t =>
    `<span class="tag-chip" style="background:${t.color}20;color:${t.color}">${escapeHtml(t.name)}</span>`
  ).join('');
}

function openNewTaskModal() {
  form.reset();
  dueDateInput.value = '';
  priorityInput.value = 'medium';
  const formTrigger = document.getElementById('due-date-trigger');
  if (window.dtUpdateTrigger) window.dtUpdateTrigger(formTrigger, '');
  newTaskModal.style.display = 'flex';
  setTimeout(() => titleInput.focus(), 50);
}

function closeNewTaskModal() {
  animateModalClose(newTaskModal);
}

document.getElementById('new-task-btn').addEventListener('click', openNewTaskModal);
document.getElementById('cancel-new-task').addEventListener('click', closeNewTaskModal);
newTaskModal.addEventListener('click', (e) => {
  if (e.target === newTaskModal) closeNewTaskModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && newTaskModal.style.display !== 'none') {
    closeNewTaskModal();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) {
    e.preventDefault();
    performUndo();
    return;
  }
  const tag = e.target.tagName;
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
  if (e.key === 'n' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    openNewTaskModal();
  }
});

setupNotifications();
setupFilters();
setupPaste();
setupViewToggle();
setupTheme();
setupTitle();
setupArchive();

// Check for due items every 30 seconds
setInterval(checkDueSoon, 30000);

// ==================== DATA ====================

async function loadTodos() {
  const res = await fetch(API + '?view=kanban');
  const todos = await res.json();
  renderTodos(todos);
}

function renderTodos(todos) {
  if (currentView === 'kanban') {
    renderKanban(todos);
    return;
  }

  const filtered = todos.filter(t => {
    if (currentFilter === 'active') return !t.completed;
    if (currentFilter === 'completed') return t.completed;
    return true;
  });

  if (filtered.length === 0) {
    todoList.innerHTML = '';
    emptyState.style.display = 'block';
    return;
  }

  emptyState.style.display = 'none';
  todoList.innerHTML = filtered.map(todo => renderTodoItem(todo)).join('');

  // Attach event listeners
  todoList.querySelectorAll('.todo-checkbox').forEach(cb => {
    cb.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleComplete(cb.dataset.id, cb.dataset.completed === '0', cb);
    });
  });
  todoList.querySelectorAll('.todo-item').forEach(item => {
    item.addEventListener('click', () => openEditModal(item.dataset.id));
    item.style.cursor = 'pointer';
  });

  // List drag-and-drop
  todoList.querySelectorAll('.todo-item').forEach(item => {
    const handle = item.querySelector('.drag-handle');
    // Only start drag from the handle
    handle.addEventListener('mousedown', () => item.setAttribute('draggable', 'true'));
    item.addEventListener('dragend', () => item.setAttribute('draggable', 'false'));
    item.addEventListener('dragstart', handleListDragStart);
    item.addEventListener('dragend', handleListDragEnd);
  });
  todoList.addEventListener('dragover', handleListDragOver);
  todoList.addEventListener('drop', handleListDrop);

}

function renderTodoItem(todo) {
  const dueInfo = formatDueDate(todo.due_date, todo.completed);
  const statusLabel = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };
  const status = todo.status || (todo.completed ? 'done' : 'todo');
  return `
    <div class="todo-item ${todo.completed ? 'completed' : ''}" data-id="${todo.id}">
      <div class="drag-handle" title="Drag to reorder">⠿</div>
      <div class="todo-checkbox ${todo.completed ? 'checked' : ''}"
           data-id="${todo.id}" data-completed="${todo.completed}"></div>
      <div class="todo-body">
        <div class="todo-title">${escapeHtml(todo.title)}</div>
        ${todo.description ? `<div class="todo-description">${escapeHtml(todo.description)}</div>` : ''}
        <div class="todo-meta">
          <span class="todo-badge badge-${todo.priority}">${todo.priority}</span>
          ${renderTagChipsInline(todo.tags)}
          <span class="todo-status-badge status-${status}">${statusLabel[status]}</span>
          ${dueInfo ? `<span class="todo-due ${dueInfo.className}">${dueInfo.text}</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

function formatDueDate(dueDate, completed) {
  if (!dueDate) return null;
  const due = new Date(dueDate);
  const now = new Date();
  const diffMs = due - now;
  const diffHours = diffMs / (1000 * 60 * 60);

  const options = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  const formatted = due.toLocaleDateString('en-US', options);

  if (completed) return { text: `Due ${formatted}`, className: '' };
  if (diffMs < 0) return { text: `Overdue — ${formatted}`, className: 'overdue' };
  if (diffHours < 24) return { text: `Due soon — ${formatted}`, className: 'due-soon' };
  return { text: `Due ${formatted}`, className: '' };
}

// ==================== CRUD ====================

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    title: titleInput.value,
    description: descInput.value,
    due_date: dueDateInput.value || null,
    priority: priorityInput.value
  };
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const created = await res.json();
  pushUndo({
    label: `Created "${body.title}"`,
    undo: () => fetch(`${API}/${created.id}`, { method: 'DELETE' })
  });
  form.reset();
  dueDateInput.value = '';
  priorityInput.value = 'medium';
  const formTrigger = document.getElementById('due-date-trigger');
  if (window.dtUpdateTrigger) window.dtUpdateTrigger(formTrigger, '');
  closeNewTaskModal();
  loadTodos();
});

async function toggleComplete(id, complete, originEl) {
  if (complete && originEl) {
    const rect = originEl.getBoundingClientRect();
    launchConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const item = originEl.closest('.todo-item');
    if (item) item.classList.add('completing');
  }
  await fetch(`${API}/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ completed: complete })
  });
  pushUndo({
    label: complete ? 'Task completed' : 'Task uncompleted',
    undo: () => fetch(`${API}/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: !complete })
    })
  });
  loadTodos();
}

async function deleteTodo(id) {
  const res = await fetch(API);
  const todos = await res.json();
  const todo = todos.find(t => t.id === Number(id));
  await fetch(`${API}/${id}`, { method: 'DELETE' });
  if (todo) {
    pushUndo({
      label: `Deleted "${todo.title}"`,
      undo: async () => {
        const r = await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: todo.title,
            description: todo.description,
            due_date: todo.due_date,
            priority: todo.priority,
            status: todo.status
          })
        });
      }
    });
  }
  loadTodos();
}

// ==================== EDIT MODAL ====================

async function openEditModal(id) {
  const res = await fetch(API);
  const todos = await res.json();
  const todo = todos.find(t => t.id === Number(id));
  if (!todo) return;

  editingId = id;
  document.getElementById('edit-id').value = id;
  document.getElementById('edit-title').value = todo.title;
  document.getElementById('edit-description').value = todo.description || '';
  document.getElementById('edit-due-date').value = todo.due_date || '';
  if (window.dtUpdateTrigger && window.dtEditTrigger) {
    window.dtUpdateTrigger(window.dtEditTrigger, todo.due_date || '');
  }
  document.getElementById('edit-priority').value = todo.priority;
  document.getElementById('edit-status').value = todo.status || (todo.completed ? 'done' : 'todo');

  // Render tag picker
  const selectedIds = (todo.tags || []).map(t => t.id);
  renderTagPicker(selectedIds);

  editModal.style.display = 'flex';
}

const TAG_COLORS = ['#ff9f0a','#0a84ff','#30d158','#af52de','#ff375f','#5ac8fa','#8e8e93','#ff6961','#77dd77','#fdfd96','#84b6f4','#fdcae1'];

function renderTagPicker(selectedIds) {
  const tagPicker = document.getElementById('edit-tags');
  tagPicker.innerHTML = allTags.map(tag => `
    <button type="button" class="tag-option ${selectedIds.includes(tag.id) ? 'selected' : ''}"
            data-tag-id="${tag.id}"
            style="${selectedIds.includes(tag.id) ? `background:${tag.color};border-color:${tag.color}` : ''}">
      <span class="tag-dot" style="background:${tag.color}"></span>
      ${escapeHtml(tag.name)}
    </button>
  `).join('') + `<button type="button" class="tag-option tag-add-btn" id="add-tag-btn">+ New Tag</button>`;

  tagPicker.querySelectorAll('.tag-option[data-tag-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.classList.toggle('selected');
      const tag = allTags.find(t => t.id === Number(btn.dataset.tagId));
      if (btn.classList.contains('selected')) {
        btn.style.background = tag.color;
        btn.style.borderColor = tag.color;
      } else {
        btn.style.background = '';
        btn.style.borderColor = '';
      }
    });
  });

  document.getElementById('add-tag-btn').addEventListener('click', () => {
    showNewTagInput(tagPicker, selectedIds);
  });
}

function showNewTagInput(tagPicker, selectedIds) {
  const addBtn = document.getElementById('add-tag-btn');
  if (document.getElementById('new-tag-form')) return;

  // Pick a color not yet used
  const usedColors = allTags.map(t => t.color);
  let nextColor = TAG_COLORS.find(c => !usedColors.includes(c)) || TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)];

  const wrapper = document.createElement('div');
  wrapper.id = 'new-tag-form';
  wrapper.style.width = '100%';

  // Color swatches
  const swatchRow = document.createElement('div');
  swatchRow.className = 'tag-color-options';
  swatchRow.innerHTML = TAG_COLORS.map(c =>
    `<button type="button" class="tag-color-swatch ${c === nextColor ? 'selected' : ''}" data-color="${c}" style="background:${c}"></button>`
  ).join('');
  wrapper.appendChild(swatchRow);

  // Name input + action buttons row
  const formRow = document.createElement('div');
  formRow.className = 'new-tag-form';
  formRow.innerHTML = `
    <span class="tag-color-preview" style="width:12px;height:12px;border-radius:50%;background:${nextColor};flex-shrink:0"></span>
    <input type="text" class="tag-name-input" placeholder="Tag name..." maxlength="30">
    <div class="tag-form-actions">
      <button type="button" class="tag-save-btn" title="Add tag">&#10003;</button>
      <button type="button" class="tag-cancel-btn" title="Cancel">&#10005;</button>
    </div>
  `;
  wrapper.appendChild(formRow);

  addBtn.style.display = 'none';
  tagPicker.appendChild(wrapper);

  let selectedColor = nextColor;
  const nameInput = formRow.querySelector('.tag-name-input');
  const preview = formRow.querySelector('.tag-color-preview');
  nameInput.focus();

  // Color swatch selection
  swatchRow.querySelectorAll('.tag-color-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      swatchRow.querySelector('.selected')?.classList.remove('selected');
      sw.classList.add('selected');
      selectedColor = sw.dataset.color;
      preview.style.background = selectedColor;
    });
  });

  async function saveTag() {
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }

    const res = await fetch('/api/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, color: selectedColor })
    });

    if (res.ok) {
      const newTag = await res.json();
      await loadTags();
      const currentSelected = [...document.querySelectorAll('#edit-tags .tag-option.selected')]
        .map(b => Number(b.dataset.tagId));
      currentSelected.push(newTag.id);
      renderTagPicker(currentSelected);
    } else {
      nameInput.style.borderColor = '#ff453a';
      nameInput.placeholder = 'Already exists';
      nameInput.value = '';
    }
  }

  formRow.querySelector('.tag-save-btn').addEventListener('click', saveTag);
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveTag(); }
    if (e.key === 'Escape') cancelNewTag();
  });

  function cancelNewTag() {
    wrapper.remove();
    addBtn.style.display = '';
  }
  formRow.querySelector('.tag-cancel-btn').addEventListener('click', cancelNewTag);
}

document.getElementById('cancel-edit').addEventListener('click', () => {
  animateModalClose(editModal);
});

document.getElementById('delete-from-modal').addEventListener('click', async () => {
  if (editingId) {
    await deleteTodo(editingId);
    animateModalClose(editModal);
  }
});

editModal.addEventListener('click', (e) => {
  if (e.target === editModal) animateModalClose(editModal);
});

editForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const selectedTagIds = [...document.querySelectorAll('#edit-tags .tag-option.selected')]
    .map(btn => Number(btn.dataset.tagId));

  // Snapshot previous state for undo
  const prevRes = await fetch(API);
  const prevTodos = await prevRes.json();
  const prevTodo = prevTodos.find(t => t.id === Number(editingId));
  const prevTagIds = prevTodo ? (prevTodo.tags || []).map(t => t.id) : [];

  const newData = {
    title: document.getElementById('edit-title').value,
    description: document.getElementById('edit-description').value,
    due_date: document.getElementById('edit-due-date').value || null,
    priority: document.getElementById('edit-priority').value,
    status: document.getElementById('edit-status').value,
    tag_ids: selectedTagIds
  };

  const savedId = editingId;
  await fetch(`${API}/${editingId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(newData)
  });

  if (prevTodo) {
    pushUndo({
      label: `Edited "${prevTodo.title}"`,
      undo: () => fetch(`${API}/${savedId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: prevTodo.title,
          description: prevTodo.description,
          due_date: prevTodo.due_date,
          priority: prevTodo.priority,
          status: prevTodo.status,
          tag_ids: prevTagIds
        })
      })
    });
  }

  animateModalClose(editModal);
  loadTodos();
});

// ==================== VIEW TOGGLE ====================

function setupViewToggle() {
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelector('.view-btn.active').classList.remove('active');
      btn.classList.add('active');
      currentView = btn.dataset.view;

      if (currentView === 'kanban') {
        todoList.style.display = 'none';
        emptyState.style.display = 'none';
        kanbanBoard.style.display = 'flex';
        listControls.style.display = 'none';
        kanbanControls.style.display = 'flex';
        appContainer.classList.add('kanban-active');
      } else {
        todoList.style.display = 'flex';
        kanbanBoard.style.display = 'none';
        listControls.style.display = 'flex';
        kanbanControls.style.display = 'none';
        appContainer.classList.remove('kanban-active');
      }
      loadTodos();
    });
  });
}

// ==================== FILTERS ====================

function setupFilters() {
  document.querySelectorAll('.filter').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelector('.filter.active').classList.remove('active');
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      loadTodos();
    });
  });
}

// ==================== PASTE ====================

function setupPaste() {
  const togglePaste = () => {
    const isVisible = pasteSection.style.display !== 'none';
    pasteSection.style.display = isVisible ? 'none' : 'block';
    if (!isVisible) pasteInput.focus();
  };

  document.getElementById('paste-btn').addEventListener('click', togglePaste);
  document.getElementById('paste-btn-kanban').addEventListener('click', togglePaste);

  document.getElementById('cancel-paste').addEventListener('click', () => {
    pasteSection.style.display = 'none';
    pasteInput.value = '';
  });

  document.getElementById('import-paste').addEventListener('click', async () => {
    const text = pasteInput.value.trim();
    if (!text) return;

    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const validPriorities = ['low', 'medium', 'high', 'urgent'];

    for (const line of lines) {
      // Clean up macOS Notes / common list formatting
      let title = line
        .replace(/^[\s]*[-–—•*]\s*/, '')
        .replace(/^[\s]*\d+[.)]\s*/, '')
        .replace(/\[[ xX]?\]/g, '')
        .replace(/[☐☑☒✓✔︎✗✘⬜️✅]/gu, '')
        .replace(/[\[\]]/g, '')
        .trim();

      let priority = 'medium';

      const pipeIndex = title.lastIndexOf('|');
      if (pipeIndex !== -1) {
        const afterPipe = title.slice(pipeIndex + 1).trim().toLowerCase();
        if (validPriorities.includes(afterPipe)) {
          title = title.slice(0, pipeIndex).trim();
          priority = afterPipe;
        }
      }

      if (title) {
        await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, priority })
        });
      }
    }

    pasteInput.value = '';
    pasteSection.style.display = 'none';
    loadTodos();
  });
}

// ==================== KANBAN ====================

function renderKanban(todos) {
  const columns = { todo: [], in_progress: [], done: [] };

  todos.forEach(todo => {
    const status = todo.status || (todo.completed ? 'done' : 'todo');
    if (columns[status]) {
      columns[status].push(todo);
    } else {
      columns.todo.push(todo);
    }
  });

  // Update stats
  const total = todos.length;
  const done = columns.done.length;
  const statsEl = document.getElementById('kanban-stats');
  if (total > 0) {
    statsEl.textContent = `${done} of ${total} tasks complete`;
  } else {
    statsEl.textContent = '';
  }

  Object.keys(columns).forEach(status => {
    const container = kanbanBoard.querySelector(`.kanban-cards[data-status="${status}"]`);
    const countEl = document.getElementById(`count-${status}`);
    countEl.textContent = columns[status].length;

    if (columns[status].length === 0) {
      container.innerHTML = `<div class="kanban-empty">Drop tasks here</div>`;
    } else {
      container.innerHTML = columns[status].map(todo => renderKanbanCard(todo)).join('');
    }

    // Pointer-based drag + click (handled in onPointerUp)
    container.querySelectorAll('.kanban-card').forEach(card => {
      initKanbanDrag(card);
    });

  });

  emptyState.style.display = total === 0 ? 'block' : 'none';
  if (total > 0) kanbanBoard.style.display = 'flex';
}

function renderKanbanCard(todo) {
  const dueInfo = formatDueDate(todo.due_date, todo.completed);
  return `
    <div class="kanban-card" data-id="${todo.id}">
      <div class="todo-title">${escapeHtml(todo.title)}</div>
      ${todo.description ? `<div class="todo-description">${escapeHtml(todo.description)}</div>` : ''}
      <div class="todo-meta">
        <span class="todo-badge badge-${todo.priority}">${todo.priority}</span>
        ${renderTagChipsInline(todo.tags)}
        ${dueInfo ? `<span class="todo-due ${dueInfo.className}">${dueInfo.text}</span>` : ''}
      </div>
    </div>
  `;
}

// ==================== DRAG AND DROP (Pointer-based) ====================

let dragState = null; // { card, ghost, sourceContainer, startX, startY, hasMoved, placeholder }

// Safety cleanup — always removes leftover drag artifacts
function cleanupDrag() {
  if (!dragState) return;
  const { card, ghost, placeholder } = dragState;

  if (ghost) ghost.remove();
  if (placeholder) placeholder.remove();
  if (card) {
    card.classList.remove('dragging');
    card.style.display = '';
  }
  document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
  document.body.style.userSelect = '';
  document.body.style.cursor = '';
  document.removeEventListener('pointermove', onPointerMove);
  document.removeEventListener('pointerup', onPointerUp);
  document.removeEventListener('pointercancel', onPointerUp);
  dragState = null;
}

// Cancel drag on Escape or window blur
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dragState && dragState.hasMoved) {
    cleanupDrag();
    loadTodos();
  }
});
window.addEventListener('blur', () => {
  if (dragState && dragState.hasMoved) {
    cleanupDrag();
    loadTodos();
  }
});

function initKanbanDrag(card) {
  card.addEventListener('pointerdown', onPointerDown);
}

function onPointerDown(e) {
  // Only primary button (left click / touch)
  if (e.button !== 0) return;
  // If there's a stuck drag, clean it up first
  if (dragState) cleanupDrag();
  const card = e.currentTarget;

  const rect = card.getBoundingClientRect();
  dragState = {
    card,
    sourceContainer: card.closest('.kanban-cards'),
    startX: e.clientX,
    startY: e.clientY,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
    width: rect.width,
    hasMoved: false,
    ghost: null,
    placeholder: null,
  };

  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', onPointerUp);
}

function onPointerMove(e) {
  if (!dragState) return;

  const dx = e.clientX - dragState.startX;
  const dy = e.clientY - dragState.startY;

  // Require 5px movement to start drag (prevents accidental drags on click)
  if (!dragState.hasMoved) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    dragState.hasMoved = true;
    startDrag(e);
  }

  // Move the ghost
  dragState.ghost.style.left = (e.clientX - dragState.offsetX) + 'px';
  dragState.ghost.style.top = (e.clientY - dragState.offsetY) + 'px';

  // Find which column we're over
  const targetContainer = getContainerAtPoint(e.clientX, e.clientY);
  if (!targetContainer) return;

  // Highlight the target column
  document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
  targetContainer.classList.add('drag-over');

  // Position placeholder
  const afterEl = getDragAfterElement(targetContainer, e.clientY);
  if (afterEl) {
    targetContainer.insertBefore(dragState.placeholder, afterEl);
  } else {
    targetContainer.appendChild(dragState.placeholder);
  }
}

function startDrag(e) {
  const { card } = dragState;

  // Create floating ghost (visual copy of the card)
  const ghost = card.cloneNode(true);
  ghost.className = 'kanban-card drag-ghost';
  ghost.style.width = dragState.width + 'px';
  ghost.style.left = (e.clientX - dragState.offsetX) + 'px';
  ghost.style.top = (e.clientY - dragState.offsetY) + 'px';
  document.body.appendChild(ghost);
  dragState.ghost = ghost;

  // Create placeholder (the gap where the card will drop)
  const placeholder = document.createElement('div');
  placeholder.className = 'kanban-drop-placeholder';
  placeholder.style.height = card.offsetHeight + 'px';
  dragState.placeholder = placeholder;

  // Replace original card with placeholder
  card.parentNode.insertBefore(placeholder, card);
  card.classList.add('dragging');
  card.style.display = 'none';

  // Prevent text selection during drag
  document.body.style.userSelect = 'none';
  document.body.style.cursor = 'grabbing';
}

async function onPointerUp(e) {
  document.removeEventListener('pointermove', onPointerMove);
  document.removeEventListener('pointerup', onPointerUp);
  document.removeEventListener('pointercancel', onPointerUp);

  if (!dragState) return;

  const { card, hasMoved, ghost, placeholder, sourceContainer } = dragState;

  if (!hasMoved) {
    dragState = null;
    openEditModal(card.dataset.id);
    return;
  }

  let targetContainer, newStatus;
  try {
    // Find target container from placeholder position
    targetContainer = placeholder && placeholder.closest('.kanban-cards');
    newStatus = targetContainer ? targetContainer.dataset.status : null;

    // Animate ghost to placeholder position
    if (ghost && placeholder && placeholder.parentNode) {
      const placeholderRect = placeholder.getBoundingClientRect();
      ghost.style.transition = 'all 0.15s cubic-bezier(0.2, 0, 0, 1)';
      ghost.style.left = placeholderRect.left + 'px';
      ghost.style.top = placeholderRect.top + 'px';
      ghost.style.width = placeholderRect.width + 'px';
      ghost.style.transform = 'none';
      ghost.style.boxShadow = 'var(--shadow)';
    }

    await new Promise(r => setTimeout(r, 150));

    // Put the card where the placeholder is
    if (placeholder && placeholder.parentNode) {
      placeholder.parentNode.insertBefore(card, placeholder);
    }
  } finally {
    // Always clean up — even if something above failed
    if (card) {
      card.classList.remove('dragging');
      card.style.display = '';
    }
    if (ghost) ghost.remove();
    if (placeholder) placeholder.remove();
    document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    dragState = null;
  }

  // Remove empty state text if we dropped into an empty column
  if (targetContainer) {
    const empty = targetContainer.querySelector('.kanban-empty');
    if (empty) empty.remove();
  }

  // Save to server
  if (newStatus) {
    const todoId = card.dataset.id;
    const oldStatus = sourceContainer.dataset.status;

    fetch(`${API}/${todoId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });

    if (oldStatus !== newStatus) {
      const statusLabels = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };
      pushUndo({
        label: `Moved to ${statusLabels[newStatus]}`,
        undo: () => fetch(`${API}/${todoId}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: oldStatus })
        })
      });
    }

    const saves = [...document.querySelectorAll('.kanban-cards')].map(col => {
      const ids = [...col.querySelectorAll('.kanban-card')].map(c => Number(c.dataset.id));
      if (ids.length === 0) return null;
      return fetch(`${API}/reorder`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardIds: ids })
      });
    }).filter(Boolean);

    await Promise.all(saves);

    document.querySelectorAll('.kanban-cards').forEach(col => {
      const status = col.dataset.status;
      const count = col.querySelectorAll('.kanban-card').length;
      document.getElementById(`count-${status}`).textContent = count;

      if (count === 0 && !col.querySelector('.kanban-empty')) {
        col.innerHTML = '<div class="kanban-empty">Drop tasks here</div>';
      }
    });

    if (newStatus === 'done') {
      card.querySelector('.todo-title').style.textDecoration = 'line-through';
      card.classList.add('completing');
      const rect = card.getBoundingClientRect();
      launchConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2);
    } else {
      card.querySelector('.todo-title').style.textDecoration = '';
    }
  }
}

function getContainerAtPoint(x, y) {
  // Check each column's drop zone
  for (const container of document.querySelectorAll('.kanban-cards')) {
    const rect = container.getBoundingClientRect();
    // Generous hit area — use the full column, not just the cards area
    const column = container.closest('.kanban-column');
    const colRect = column.getBoundingClientRect();
    if (x >= colRect.left && x <= colRect.right && y >= colRect.top && y <= colRect.bottom) {
      return container;
    }
  }
  return null;
}

function getDragAfterElement(container, y) {
  const cards = [...container.querySelectorAll('.kanban-card:not(.dragging):not([style*="display: none"])')];
  return cards.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) {
      return { offset, element: child };
    }
    return closest;
  }, { offset: Number.NEGATIVE_INFINITY }).element;
}

// ==================== LIST DRAG AND DROP ====================

let listDraggedId = null;

function handleListDragStart(e) {
  listDraggedId = e.currentTarget.dataset.id;
  e.currentTarget.classList.add('list-dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', listDraggedId);
}

function handleListDragEnd(e) {
  e.currentTarget.classList.remove('list-dragging');
  document.querySelectorAll('.list-drop-indicator').forEach(el => el.remove());
  listDraggedId = null;
}

function handleListDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';

  // Remove old indicator
  document.querySelectorAll('.list-drop-indicator').forEach(el => el.remove());

  const afterEl = getListDragAfterElement(todoList, e.clientY);
  const indicator = document.createElement('div');
  indicator.className = 'list-drop-indicator';
  if (afterEl) {
    todoList.insertBefore(indicator, afterEl);
  } else {
    todoList.appendChild(indicator);
  }
}

async function handleListDrop(e) {
  e.preventDefault();
  document.querySelectorAll('.list-drop-indicator').forEach(el => el.remove());

  if (!listDraggedId) return;

  const draggedItem = todoList.querySelector(`.todo-item[data-id="${listDraggedId}"]`);
  if (!draggedItem) return;

  // Move DOM element to new position
  const afterEl = getListDragAfterElement(todoList, e.clientY);
  draggedItem.classList.remove('list-dragging');
  draggedItem.style.animation = 'dropIn 0.25s ease';
  if (afterEl) {
    todoList.insertBefore(draggedItem, afterEl);
  } else {
    todoList.appendChild(draggedItem);
  }

  // Save new order
  const cardIds = [...todoList.querySelectorAll('.todo-item')].map(el => Number(el.dataset.id));
  await fetch(`${API}/reorder`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardIds })
  });
}

function getListDragAfterElement(container, y) {
  const items = [...container.querySelectorAll('.todo-item:not(.list-dragging)')];
  return items.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) {
      return { offset, element: child };
    }
    return closest;
  }, { offset: Number.NEGATIVE_INFINITY }).element;
}

// ==================== NOTIFICATIONS ====================

function setupNotifications() {
  if (!('Notification' in window)) return;

  if (Notification.permission === 'default') {
    notifBanner.style.display = 'flex';
  }

  document.getElementById('enable-notifications').addEventListener('click', async () => {
    const result = await Notification.requestPermission();
    notifBanner.style.display = 'none';
    if (result === 'granted') {
      checkDueSoon();
    }
  });

  document.getElementById('dismiss-banner').addEventListener('click', () => {
    notifBanner.style.display = 'none';
  });

  if (Notification.permission === 'granted') {
    checkDueSoon();
  }
}

async function checkDueSoon() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    // Fetch all incomplete todos with due dates and check client-side
    // (avoids UTC vs local time mismatch with SQLite datetime('now'))
    const res = await fetch(API);
    const todos = await res.json();
    const now = new Date();

    for (const todo of todos) {
      if (todo.completed || !todo.due_date || todo.notified) continue;

      const due = new Date(todo.due_date);
      const diffMs = due - now;
      const diffMin = Math.round(diffMs / 60000);

      // Notify if due within 60 minutes or up to 5 minutes overdue
      if (diffMin > 60 || diffMin < -5) continue;

      let body;
      if (diffMin <= 0) {
        body = 'This task is now overdue!';
      } else if (diffMin < 60) {
        body = `Due in ${diffMin} minute${diffMin !== 1 ? 's' : ''}`;
      } else {
        body = 'Due in less than 1 hour';
      }

      new Notification(`Task: ${todo.title}`, {
        body,
        tag: `todo-${todo.id}`,
        requireInteraction: true
      });

      await fetch(`${API}/${todo.id}/notified`, { method: 'POST' });
    }
  } catch (e) {
    // silently fail notification checks
  }
}

// ==================== TITLE ====================

function setupTitle() {
  const titleEl = document.getElementById('app-title');
  const saved = localStorage.getItem('app-title');
  if (saved) {
    titleEl.textContent = saved;
    document.title = saved;
  }

  titleEl.addEventListener('blur', () => {
    const text = titleEl.textContent.trim() || 'My Tasks';
    titleEl.textContent = text;
    document.title = text;
    localStorage.setItem('app-title', text);
  });

  titleEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      titleEl.blur();
    }
  });
}

// ==================== THEME ====================

function setupTheme() {
  const toggle = document.getElementById('theme-toggle');
  const sunIcon = document.getElementById('theme-icon-sun');
  const moonIcon = document.getElementById('theme-icon-moon');

  // Load saved preference
  const saved = localStorage.getItem('theme');
  if (saved) {
    document.documentElement.setAttribute('data-theme', saved);
  }

  function updateIcon() {
    const current = document.documentElement.getAttribute('data-theme');
    const isDark = current === 'dark' ||
      (!current && window.matchMedia('(prefers-color-scheme: dark)').matches);
    sunIcon.style.display = isDark ? 'none' : 'block';
    moonIcon.style.display = isDark ? 'block' : 'none';
  }

  updateIcon();

  // Listen for OS theme changes
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateIcon);

  toggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    let next;
    if (!current) {
      // No manual override — toggle away from system default
      next = systemDark ? 'light' : 'dark';
    } else if (current === 'dark') {
      next = 'light';
    } else {
      next = 'dark';
    }

    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
    updateIcon();
  });
}

// ==================== UTILS ====================

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ==================== ARCHIVE ====================

function setupArchive() {
  const toggle = document.getElementById('archive-toggle');
  const panel = document.getElementById('archive-panel');
  const closeBtn = document.getElementById('close-archive');

  toggle.addEventListener('click', () => {
    const isOpen = panel.style.display !== 'none';
    if (isOpen) {
      closeArchive();
    } else {
      openArchive();
    }
  });

  closeBtn.addEventListener('click', closeArchive);

  // Close on click outside
  document.addEventListener('click', (e) => {
    if (panel.style.display !== 'none' &&
        !panel.contains(e.target) &&
        !e.target.closest('#archive-toggle')) {
      closeArchive();
    }
  });
}

function openArchive() {
  const panel = document.getElementById('archive-panel');
  const toggle = document.getElementById('archive-toggle');
  panel.style.display = 'flex';
  toggle.classList.add('active');
  loadArchive();
}

function closeArchive() {
  const panel = document.getElementById('archive-panel');
  const toggle = document.getElementById('archive-toggle');
  panel.style.display = 'none';
  toggle.classList.remove('active');
}

async function loadArchive() {
  const res = await fetch('/api/archive');
  const todos = await res.json();
  const list = document.getElementById('archive-list');
  const empty = document.getElementById('archive-empty');

  if (todos.length === 0) {
    list.innerHTML = '';
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';
  list.innerHTML = todos.map(todo => {
    const archivedDate = todo.archived_at
      ? new Date(todo.archived_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : '';
    const priorityLabel = todo.priority || 'medium';
    return `
      <div class="archive-item" data-id="${todo.id}">
        <div class="archive-item-title">${escapeHtml(todo.title)}</div>
        <div class="archive-item-meta">
          <span class="todo-badge badge-${priorityLabel}">${priorityLabel}</span>
          ${archivedDate ? `<span>Archived ${archivedDate}</span>` : ''}
        </div>
        <div class="archive-item-actions">
          <button class="btn-restore" onclick="restoreTask(${todo.id})">Restore</button>
          <button class="btn-permanent-delete" onclick="permanentDelete(${todo.id})">Delete Forever</button>
        </div>
      </div>
    `;
  }).join('');
}

async function restoreTask(id) {
  await fetch(`${API}/${id}/restore`, { method: 'POST' });
  loadArchive();
  loadTodos();
}

async function permanentDelete(id) {
  if (!confirm('Permanently delete this task? This cannot be undone.')) return;
  await fetch(`${API}/${id}/permanent`, { method: 'DELETE' });
  loadArchive();
}

// ==================== CUSTOM DATE/TIME PICKER ====================

(function() {
  const picker = document.getElementById('datetime-picker');
  const daysContainer = document.getElementById('dt-days');
  const monthLabel = document.getElementById('dt-month-label');
  const hourSelect = document.getElementById('dt-hour');
  const minuteSelect = document.getElementById('dt-minute');

  let pickerYear, pickerMonth, pickerSelectedDate;
  let activeInput = null;
  let activeTrigger = null;

  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  // Populate hour/minute selects
  for (let h = 0; h < 24; h++) {
    const opt = document.createElement('option');
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    const ampm = h < 12 ? 'AM' : 'PM';
    opt.value = h;
    opt.textContent = `${h12}:00 ${ampm}`.replace(':00', '').padStart(2) + ` ${ampm}`;
    opt.textContent = `${String(h12).padStart(2, ' ')} ${ampm}`;
    hourSelect.appendChild(opt);
  }
  for (let m = 0; m < 60; m += 5) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = String(m).padStart(2, '0');
    minuteSelect.appendChild(opt);
  }

  function openPicker(inputEl, triggerEl) {
    activeInput = inputEl;
    activeTrigger = triggerEl;

    const now = new Date();
    if (inputEl.value) {
      const d = new Date(inputEl.value);
      pickerYear = d.getFullYear();
      pickerMonth = d.getMonth();
      pickerSelectedDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      hourSelect.value = d.getHours();
      // Snap to nearest 5-min
      minuteSelect.value = Math.round(d.getMinutes() / 5) * 5 % 60;
    } else {
      pickerYear = now.getFullYear();
      pickerMonth = now.getMonth();
      pickerSelectedDate = null;
      hourSelect.value = 9;
      minuteSelect.value = 0;
    }

    renderCalendar();
    picker.style.display = 'flex';
  }

  function closePicker() {
    picker.style.display = 'none';
    activeInput = null;
    activeTrigger = null;
  }

  function renderCalendar() {
    monthLabel.textContent = `${MONTHS[pickerMonth]} ${pickerYear}`;

    const firstDay = new Date(pickerYear, pickerMonth, 1).getDay();
    const daysInMonth = new Date(pickerYear, pickerMonth + 1, 0).getDate();
    const daysInPrev = new Date(pickerYear, pickerMonth, 0).getDate();
    const today = new Date();

    let html = '';

    // Previous month trailing days
    for (let i = firstDay - 1; i >= 0; i--) {
      const d = daysInPrev - i;
      html += `<button type="button" class="dt-day other-month" data-year="${pickerMonth === 0 ? pickerYear - 1 : pickerYear}" data-month="${pickerMonth === 0 ? 11 : pickerMonth - 1}" data-day="${d}">${d}</button>`;
    }

    // Current month
    for (let d = 1; d <= daysInMonth; d++) {
      const isToday = today.getFullYear() === pickerYear && today.getMonth() === pickerMonth && today.getDate() === d;
      const isSelected = pickerSelectedDate &&
        pickerSelectedDate.getFullYear() === pickerYear &&
        pickerSelectedDate.getMonth() === pickerMonth &&
        pickerSelectedDate.getDate() === d;
      const classes = ['dt-day'];
      if (isToday) classes.push('today');
      if (isSelected) classes.push('selected');
      html += `<button type="button" class="${classes.join(' ')}" data-year="${pickerYear}" data-month="${pickerMonth}" data-day="${d}">${d}</button>`;
    }

    // Next month leading days
    const totalCells = firstDay + daysInMonth;
    const remaining = (7 - totalCells % 7) % 7;
    for (let d = 1; d <= remaining; d++) {
      html += `<button type="button" class="dt-day other-month" data-year="${pickerMonth === 11 ? pickerYear + 1 : pickerYear}" data-month="${pickerMonth === 11 ? 0 : pickerMonth + 1}" data-day="${d}">${d}</button>`;
    }

    daysContainer.innerHTML = html;

    // Day click handlers
    daysContainer.querySelectorAll('.dt-day').forEach(btn => {
      btn.addEventListener('click', () => {
        const y = Number(btn.dataset.year);
        const m = Number(btn.dataset.month);
        const d = Number(btn.dataset.day);
        pickerSelectedDate = new Date(y, m, d);
        pickerYear = y;
        pickerMonth = m;
        renderCalendar();
      });
    });
  }

  function applyValue() {
    if (!activeInput) return;
    if (!pickerSelectedDate) {
      activeInput.value = '';
      updateTriggerText(activeTrigger, '');
      closePicker();
      return;
    }
    const y = pickerSelectedDate.getFullYear();
    const m = String(pickerSelectedDate.getMonth() + 1).padStart(2, '0');
    const d = String(pickerSelectedDate.getDate()).padStart(2, '0');
    const h = String(hourSelect.value).padStart(2, '0');
    const min = String(minuteSelect.value).padStart(2, '0');
    activeInput.value = `${y}-${m}-${d}T${h}:${min}`;
    updateTriggerText(activeTrigger, activeInput.value);
    closePicker();
  }

  function updateTriggerText(triggerEl, value) {
    if (!triggerEl) return;
    const textSpan = triggerEl.querySelector('.dt-trigger-text');
    if (value) {
      const d = new Date(value);
      const formatted = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
        ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      textSpan.textContent = formatted;
      triggerEl.classList.add('has-value');
    } else {
      textSpan.textContent = triggerEl.classList.contains('dt-trigger-full') ? 'Set due date' : 'Due date';
      triggerEl.classList.remove('has-value');
    }
  }

  // Nav buttons
  document.getElementById('dt-prev-month').addEventListener('click', () => {
    pickerMonth--;
    if (pickerMonth < 0) { pickerMonth = 11; pickerYear--; }
    renderCalendar();
  });

  document.getElementById('dt-next-month').addEventListener('click', () => {
    pickerMonth++;
    if (pickerMonth > 11) { pickerMonth = 0; pickerYear++; }
    renderCalendar();
  });

  // Action buttons
  document.getElementById('dt-done').addEventListener('click', applyValue);

  document.getElementById('dt-clear').addEventListener('click', () => {
    pickerSelectedDate = null;
    if (activeInput) activeInput.value = '';
    if (activeTrigger) updateTriggerText(activeTrigger, '');
    closePicker();
  });

  document.getElementById('dt-today').addEventListener('click', () => {
    const now = new Date();
    pickerYear = now.getFullYear();
    pickerMonth = now.getMonth();
    pickerSelectedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    renderCalendar();
  });

  // Close on backdrop click
  picker.addEventListener('click', (e) => {
    if (e.target === picker) closePicker();
  });

  // Close on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && picker.style.display !== 'none') closePicker();
  });

  // Hook up form trigger
  const formTrigger = document.getElementById('due-date-trigger');
  const formInput = document.getElementById('due-date');
  formTrigger.addEventListener('click', () => openPicker(formInput, formTrigger));

  // Hook up edit modal trigger
  const editTrigger = document.getElementById('edit-due-date-trigger');
  const editInput = document.getElementById('edit-due-date');
  editTrigger.addEventListener('click', () => openPicker(editInput, editTrigger));

  // Expose updateTriggerText for use when opening edit modal
  window.dtUpdateTrigger = updateTriggerText;
  window.dtEditTrigger = editTrigger;
})();

// ==================== ANIMATIONS ====================

function animateModalClose(modal) {
  modal.classList.add('closing');
  modal.addEventListener('animationend', function handler() {
    modal.classList.remove('closing');
    modal.style.display = 'none';
    modal.removeEventListener('animationend', handler);
  });
}

function staggerCards(container, selector) {
  const cards = container.querySelectorAll(selector);
  cards.forEach((card, i) => {
    card.style.animationDelay = `${i * 0.05}s`;
    card.classList.add('stagger-in');
  });
}

// Confetti burst
function launchConfetti(originX, originY) {
  let canvas = document.getElementById('confetti-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'confetti-canvas';
    document.body.appendChild(canvas);
  }
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');

  const colors = ['#ff453a', '#ff9f0a', '#30d158', '#0a84ff', '#af52de', '#5ac8fa', '#ffcc02'];
  const particles = [];

  for (let i = 0; i < 60; i++) {
    const angle = (Math.random() * Math.PI * 2);
    const speed = 4 + Math.random() * 8;
    particles.push({
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      size: 3 + Math.random() * 5,
      rotation: Math.random() * 360,
      rotSpeed: (Math.random() - 0.5) * 15,
      life: 1,
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
    });
  }

  let frame;
  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;

    particles.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.25;
      p.vx *= 0.99;
      p.rotation += p.rotSpeed;
      p.life -= 0.015;
      if (p.life <= 0) return;
      alive = true;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation * Math.PI / 180);
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    if (alive) {
      frame = requestAnimationFrame(animate);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      cancelAnimationFrame(frame);
    }
  }
  animate();
}
