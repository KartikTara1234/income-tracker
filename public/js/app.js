// ================= APPLICATION STATE =================
const state = {
  todos: [],
  reelLogs: {}, // key: YYYY-MM-DD, value: { count, notes }
  stats: { totalReels: 0, totalRevenue: 0, monthlyStats: {} },
  currentYear: new Date().getFullYear(),
  currentMonth: new Date().getMonth(), // 0-indexed
  currentFilter: 'all',
  token: null,
  editingDate: null,
  dbType: 'mongodb' // 'mongodb' or 'memory'
};

// ================= DOM ELEMENTS =================
const el = {
  // App
  statusIndicator: document.querySelector('.status-indicator'),
  statusText: document.querySelector('.status-text'),
  
  // Auth
  authOverlay: document.getElementById('auth-overlay'),
  authContent: document.getElementById('auth-content'),
  authForm: document.getElementById('auth-form'),
  authPassword: document.getElementById('auth-password'),
  authError: document.getElementById('auth-error'),
  btnLockOut: document.getElementById('btn-lock-out'),
  
  // Todos
  todoForm: document.getElementById('todo-form'),
  todoInput: document.getElementById('todo-input'),
  todoDeadline: document.getElementById('todo-deadline'),
  todoList: document.getElementById('todo-list'),
  todoCount: document.getElementById('todo-count'),
  filterButtons: document.querySelectorAll('.filter-btn'),
  
  // Stats
  statMonthReels: document.getElementById('stat-month-reels'),
  statMonthRevenue: document.getElementById('stat-month-revenue'),
  statTotalReels: document.getElementById('stat-total-reels'),
  
  // Calendar
  calMonthYear: document.getElementById('cal-month-year'),
  calPrevBtn: document.getElementById('cal-prev-btn'),
  calNextBtn: document.getElementById('cal-next-btn'),
  calendarDays: document.getElementById('calendar-days'),
  
  // Modal
  reelModal: document.getElementById('reel-modal'),
  reelModalForm: document.getElementById('reel-modal-form'),
  modalDateTitle: document.getElementById('modal-date-title'),
  modalReelCount: document.getElementById('modal-reel-count'),
  modalReelNotes: document.getElementById('modal-reel-notes'),
  modalCalcRevenue: document.getElementById('modal-calc-revenue'),
  btnModalClear: document.getElementById('btn-modal-clear')
};

// Months translation helper
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

// ================= INITIALIZATION =================
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  checkSavedAuth();
  checkDatabaseStatus();
  fetchTodos();
});

// ================= EVENT LISTENERS =================
function setupEventListeners() {
  // Auth Form
  el.authForm.addEventListener('submit', handleAuthSubmit);
  el.btnLockOut.addEventListener('submit', lockIncomeDashboard); // just in case, but it's a button
  el.btnLockOut.addEventListener('click', lockIncomeDashboard);
  
  // Todo Form
  el.todoForm.addEventListener('submit', handleTodoSubmit);
  
  // Todo Filters
  el.filterButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      el.filterButtons.forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      state.currentFilter = e.target.dataset.filter;
      renderTodos();
    });
  });
  
  // Calendar Navigation
  el.calPrevBtn.addEventListener('click', () => changeMonth(-1));
  el.calNextBtn.addEventListener('click', () => changeMonth(1));
  
  // Modal Calculations & Handlers
  el.modalReelCount.addEventListener('input', updateModalRevenuePreview);
  el.reelModalForm.addEventListener('submit', handleModalSave);
  el.btnModalClear.addEventListener('click', handleModalClear);
}

// ================= API UTILITIES =================
async function apiRequest(endpoint, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  
  const config = {
    ...options,
    headers: { ...headers, ...options.headers }
  };
  
  try {
    const response = await fetch(endpoint, config);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `HTTP error! status: ${response.status}`);
    }
    if (endpoint !== '/api/status') {
      if (state.dbType === 'memory') {
        setConnectionStatus(false, 'Temporary In-Memory Mode (Data will be lost on restart)');
      } else {
        setConnectionStatus(true);
      }
    }
    return await response.json();
  } catch (err) {
    console.error(`API Request Error [${endpoint}]:`, err);
    // Connection status check
    if (err.message.includes('Failed to fetch') || err.message.includes('Load failed')) {
      setConnectionStatus(false);
    }
    throw err;
  }
}

function setConnectionStatus(isConnected, message) {
  if (isConnected) {
    el.statusIndicator.className = 'status-indicator online';
    el.statusText.textContent = message || 'Cloud Database Connected';
  } else {
    if (message && message.includes('In-Memory')) {
      el.statusIndicator.className = 'status-indicator fallback';
    } else {
      el.statusIndicator.className = 'status-indicator';
    }
    el.statusText.textContent = message || 'Offline (Local Cache Only)';
  }
}

async function checkDatabaseStatus() {
  try {
    const status = await apiRequest('/api/status');
    state.dbType = status.database;
    if (state.dbType === 'memory') {
      setConnectionStatus(false, 'Temporary In-Memory Mode (Data will be lost on restart)');
    } else {
      setConnectionStatus(true, 'Cloud Database Connected');
    }
  } catch (err) {
    console.error('Failed to check database status:', err);
    setConnectionStatus(false, 'Offline (Could not connect to server)');
  }
}

// ================= AUTHENTICATION =================
function checkSavedAuth() {
  const savedToken = sessionStorage.getItem('income_token');
  if (savedToken) {
    state.token = savedToken;
    unlockIncomeDashboard();
  }
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const password = el.authPassword.value;
  el.authError.textContent = '';
  
  try {
    const data = await apiRequest('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ password })
    });
    
    if (data.success && data.token) {
      state.token = data.token;
      sessionStorage.setItem('income_token', data.token);
      unlockIncomeDashboard();
      el.authPassword.value = '';
    }
  } catch (err) {
    el.authError.textContent = err.message || 'Verification failed. Try again.';
    el.authPassword.select();
  }
}

function unlockIncomeDashboard() {
  el.authOverlay.classList.add('hidden');
  el.authContent.classList.add('visible');
  
  // Fetch Secure Content
  fetchReelLogs();
}

function lockIncomeDashboard() {
  state.token = null;
  sessionStorage.removeItem('income_token');
  
  el.authOverlay.classList.remove('hidden');
  el.authContent.classList.remove('visible');
  
  // Clear sensitive data from local state
  state.reelLogs = {};
  state.stats = { totalReels: 0, totalRevenue: 0, monthlyStats: {} };
  
  renderCalendar();
  renderStats();
}

// ================= TODOS BUSINESS LOGIC =================
async function fetchTodos() {
  try {
    const todos = await apiRequest('/api/todos');
    state.todos = todos;
    renderTodos();
  } catch (err) {
    console.error('Failed to load todos:', err);
  }
}

async function handleTodoSubmit(e) {
  e.preventDefault();
  const text = el.todoInput.value.trim();
  const deadline = el.todoDeadline.value;
  
  if (!text) return;
  
  try {
    const newTodo = await apiRequest('/api/todos', {
      method: 'POST',
      body: JSON.stringify({
        text,
        deadline: deadline || null
      })
    });
    
    state.todos.unshift(newTodo); // Add to local state front
    renderTodos();
    
    // Reset inputs
    el.todoInput.value = '';
    el.todoDeadline.value = '';
  } catch (err) {
    alert('Failed to add task: ' + err.message);
  }
}

async function toggleTodoComplete(todoId, currentStatus) {
  try {
    const updatedTodo = await apiRequest(`/api/todos/${todoId}`, {
      method: 'PUT',
      body: JSON.stringify({ completed: !currentStatus })
    });
    
    // Update local state
    state.todos = state.todos.map(t => t._id === todoId ? updatedTodo : t);
    renderTodos();
  } catch (err) {
    alert('Failed to update task: ' + err.message);
  }
}

async function deleteTodo(todoId) {
  try {
    await apiRequest(`/api/todos/${todoId}`, { method: 'DELETE' });
    
    // Update local state
    state.todos = state.todos.filter(t => t._id !== todoId);
    renderTodos();
  } catch (err) {
    alert('Failed to delete task: ' + err.message);
  }
}

function renderTodos() {
  el.todoList.innerHTML = '';
  
  const now = new Date();
  
  const filtered = state.todos.filter(todo => {
    const isOverdue = todo.deadline && new Date(todo.deadline) < now && !todo.completed;
    
    if (state.currentFilter === 'pending') {
      return !todo.completed && !isOverdue;
    } else if (state.currentFilter === 'overdue') {
      return isOverdue;
    } else if (state.currentFilter === 'completed') {
      return todo.completed;
    }
    return true; // 'all'
  });
  
  // Update count badge (Total active pending tasks)
  const pendingCount = state.todos.filter(t => {
    const isOverdue = t.deadline && new Date(t.deadline) < now && !t.completed;
    return !t.completed || isOverdue;
  }).length;
  el.todoCount.textContent = `${pendingCount} Task${pendingCount !== 1 ? 's' : ''} Active`;
  
  if (filtered.length === 0) {
    el.todoList.innerHTML = `<li class="todo-empty-state">No tasks in this category.</li>`;
    return;
  }
  
  filtered.forEach(todo => {
    const li = document.createElement('li');
    const isOverdue = todo.deadline && new Date(todo.deadline) < now && !todo.completed;
    
    li.className = `todo-item ${todo.completed ? 'completed' : ''} ${isOverdue ? 'overdue' : ''}`;
    
    // Format deadline
    let deadlineHtml = '';
    if (todo.deadline) {
      const d = new Date(todo.deadline);
      const options = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
      const formattedDate = d.toLocaleDateString('en-US', options);
      
      if (todo.completed) {
        deadlineHtml = `<span class="todo-deadline-badge completed-meta">✓ Completed</span>`;
      } else if (isOverdue) {
        deadlineHtml = `<span class="todo-deadline-badge overdue">⚠ Overdue (${formattedDate})</span>`;
      } else {
        deadlineHtml = `<span class="todo-deadline-badge">🕒 Due ${formattedDate}</span>`;
      }
    }
    
    li.innerHTML = `
      <div class="todo-left">
        <div class="todo-checkbox" title="${todo.completed ? 'Mark pending' : 'Mark completed'}"></div>
        <div class="todo-content-block">
          <span class="todo-text">${escapeHTML(todo.text)}</span>
          ${deadlineHtml ? `<div class="todo-meta">${deadlineHtml}</div>` : ''}
        </div>
      </div>
      <button class="btn-delete" title="Delete Task">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
          <line x1="10" y1="11" x2="10" y2="17"/>
          <line x1="14" y1="11" x2="14" y2="17"/>
        </svg>
      </button>
    `;
    
    // Bind events
    li.querySelector('.todo-checkbox').addEventListener('click', () => toggleTodoComplete(todo._id, todo.completed));
    li.querySelector('.btn-delete').addEventListener('click', () => deleteTodo(todo._id));
    
    el.todoList.appendChild(li);
  });
}

// ================= REEL LOG & INCOME LOGIC =================
async function fetchReelLogs() {
  try {
    const logs = await apiRequest('/api/reels');
    
    // Convert array to key-value object
    const logsObj = {};
    logs.forEach(log => {
      logsObj[log.date] = { count: log.count, notes: log.notes };
    });
    state.reelLogs = logsObj;
    
    // Fetch stats
    const stats = await apiRequest('/api/reels/stats');
    state.stats = stats;
    
    renderCalendar();
    renderStats();
  } catch (err) {
    console.error('Failed to load reel logs:', err);
    if (err.message.includes('Authentication required') || err.message.includes('Invalid')) {
      lockIncomeDashboard();
    }
  }
}

function renderStats() {
  if (!state.token) {
    el.statMonthReels.textContent = '0';
    el.statMonthRevenue.textContent = '0';
    el.statTotalReels.textContent = '0';
    return;
  }
  
  // Calculate Current Month Stats
  const currentMonthKey = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}`;
  const monthData = state.stats.monthlyStats[currentMonthKey] || { count: 0, revenue: 0 };
  
  // Animate statistics counter (simple count-up interpolation)
  animateCounter(el.statMonthReels, monthData.count);
  animateCounter(el.statMonthRevenue, monthData.revenue);
  animateCounter(el.statTotalReels, state.stats.totalReels);
}

function animateCounter(element, targetValue) {
  const startValue = parseInt(element.textContent.replace(/,/g, '')) || 0;
  if (startValue === targetValue) {
    element.textContent = targetValue.toLocaleString('en-IN');
    return;
  }
  
  const duration = 400; // ms
  const startTime = performance.now();
  
  function update(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    
    // Ease out quad
    const easeProgress = progress * (2 - progress);
    const currentValue = Math.floor(startValue + (targetValue - startValue) * easeProgress);
    
    element.textContent = currentValue.toLocaleString('en-IN');
    
    if (progress < 1) {
      requestAnimationFrame(update);
    } else {
      element.textContent = targetValue.toLocaleString('en-IN');
    }
  }
  
  requestAnimationFrame(update);
}

// ================= CALENDAR ENGINE =================
function renderCalendar() {
  el.calMonthYear.textContent = `${MONTH_NAMES[state.currentMonth]} ${state.currentYear}`;
  el.calendarDays.innerHTML = '';
  
  const firstDayIndex = new Date(state.currentYear, state.currentMonth, 1).getDay();
  const totalDays = new Date(state.currentYear, state.currentMonth + 1, 0).getDate();
  
  // Render empty leading day slots
  for (let i = 0; i < firstDayIndex; i++) {
    const emptyCell = document.createElement('div');
    emptyCell.className = 'calendar-day empty';
    el.calendarDays.appendChild(emptyCell);
  }
  
  const today = new Date();
  
  // Render active month days
  for (let day = 1; day <= totalDays; day++) {
    const dayCell = document.createElement('div');
    const dateStr = `${state.currentYear}-${String(state.currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    
    dayCell.className = 'calendar-day';
    
    // Highlight today
    if (today.getFullYear() === state.currentYear && 
        today.getMonth() === state.currentMonth && 
        today.getDate() === day) {
      dayCell.classList.add('today');
    }
    
    // Fill cell layout
    let cellInner = `<span class="day-number">${day}</span>`;
    
    // Check if there are reels logged on this day
    const log = state.reelLogs[dateStr];
    if (log && log.count > 0) {
      cellInner += `<span class="day-badge" title="${escapeHTML(log.notes || '')}">🎬 ${log.count}</span>`;
      
      // Add productivity class based on reel quantity
      if (log.count <= 2) {
        dayCell.classList.add('productive-low');
      } else if (log.count <= 4) {
        dayCell.classList.add('productive-medium');
      } else {
        dayCell.classList.add('productive-high');
      }
    }
    
    dayCell.innerHTML = cellInner;
    
    // Add Click action (Open edit modal)
    if (state.token) {
      dayCell.addEventListener('click', () => openReelModal(dateStr));
    }
    
    el.calendarDays.appendChild(dayCell);
  }
}

function changeMonth(direction) {
  state.currentMonth += direction;
  if (state.currentMonth < 0) {
    state.currentMonth = 11;
    state.currentYear -= 1;
  } else if (state.currentMonth > 11) {
    state.currentMonth = 0;
    state.currentYear += 1;
  }
  
  renderCalendar();
  renderStats();
}

// ================= MODAL DIALOG HANDLERS =================
function openReelModal(dateStr) {
  state.editingDate = dateStr;
  el.modalDateTitle.textContent = `Log Reels for ${dateStr}`;
  
  const log = state.reelLogs[dateStr] || { count: 0, notes: '' };
  
  el.modalReelCount.value = log.count || '';
  el.modalReelNotes.value = log.notes || '';
  
  updateModalRevenuePreview();
  
  // Show / Hide Clear button
  if (log.count > 0) {
    el.btnModalClear.style.display = 'block';
  } else {
    el.btnModalClear.style.display = 'none';
  }
  
  el.reelModal.showModal();
}

function updateModalRevenuePreview() {
  const count = parseInt(el.modalReelCount.value) || 0;
  const estimatedRevenue = count * 350;
  el.modalCalcRevenue.textContent = `₹${estimatedRevenue.toLocaleString('en-IN')}`;
}

async function handleModalSave(e) {
  e.preventDefault();
  const dateStr = state.editingDate;
  const count = parseInt(el.modalReelCount.value) || 0;
  const notes = el.modalReelNotes.value.trim();
  
  try {
    const updatedLog = await apiRequest('/api/reels', {
      method: 'POST',
      body: JSON.stringify({
        date: dateStr,
        count,
        notes
      })
    });
    
    // Update local state
    state.reelLogs[dateStr] = { count: updatedLog.count, notes: updatedLog.notes };
    
    // Refresh stats & re-render
    const stats = await apiRequest('/api/reels/stats');
    state.stats = stats;
    
    renderCalendar();
    renderStats();
    
    el.reelModal.close();
  } catch (err) {
    alert('Failed to save log: ' + err.message);
  }
}

async function handleModalClear() {
  if (!state.editingDate) return;
  const dateStr = state.editingDate;
  
  if (!confirm(`Are you sure you want to clear logs for ${dateStr}?`)) {
    return;
  }
  
  try {
    await apiRequest(`/api/reels/${dateStr}`, { method: 'DELETE' });
    
    // Remove from local state
    delete state.reelLogs[dateStr];
    
    // Refresh stats & re-render
    const stats = await apiRequest('/api/reels/stats');
    state.stats = stats;
    
    renderCalendar();
    renderStats();
    
    el.reelModal.close();
  } catch (err) {
    // If not found, it's fine
    if (err.message.includes('No reel log found')) {
      el.reelModal.close();
    } else {
      alert('Failed to clear log: ' + err.message);
    }
  }
}

// ================= UTILITIES =================
function escapeHTML(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}
