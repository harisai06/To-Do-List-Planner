const STORAGE_KEY = "myplanner.tasks";
const LISTS_KEY = "myplanner.lists";

const defaultLists = [
  { id: "personal", name: "Personal", color: "#6c62df" },
  { id: "work", name: "Work", color: "#42b883" },
  { id: "shopping", name: "Shopping", color: "#ef9d61" }
];

const today = new Date();
const todayKey = toDateKey(today);

const defaultTasks = [
  { id: crypto.randomUUID(), title: "Review project proposal", listId: "work", date: todayKey, priority: "high", notes: "", completed: false, createdAt: Date.now() - 5000 },
  { id: crypto.randomUUID(), title: "Buy groceries for the week", listId: "shopping", date: todayKey, priority: "medium", notes: "", completed: false, createdAt: Date.now() - 4000 },
  { id: crypto.randomUUID(), title: "Morning workout", listId: "personal", date: todayKey, priority: "low", notes: "", completed: true, createdAt: Date.now() - 3000 },
  { id: crypto.randomUUID(), title: "Book dentist appointment", listId: "personal", date: todayKey, priority: "medium", notes: "", completed: false, createdAt: Date.now() - 2000 },
  { id: crypto.randomUUID(), title: "Prepare presentation slides", listId: "work", date: toDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)), priority: "high", notes: "", completed: false, createdAt: Date.now() - 1000 }
];

let lists = loadJson(LISTS_KEY, defaultLists);
let tasks = loadJson(STORAGE_KEY, defaultTasks).map((task) => ({
  ...task,
  repeat: task.repeat || "none",
  subtasks: Array.isArray(task.subtasks) ? task.subtasks : []
}));
let currentView = "today";
let currentStatus = "pending";
let sortNewest = true;
let editingTaskId = null;
let toastTimer = null;
let alarmInterval = null;
let countdownInterval = null;
let alarmAudio = null;
let alarmNodes = [];
let alarmTimer = null;
let customMusicUrl = null;
let customMusicName = "";
let selectedCalendarDate = todayKey;
let calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
const expandedTaskIds = new Set();
const THEME_KEY = "myplanner.theme";

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = isDark ? "#171923" : "#f6f7fb";
  const toggle = document.querySelector("#themeToggle");
  if (!toggle) return;
  toggle.setAttribute("aria-pressed", String(isDark));
  toggle.setAttribute("aria-label", `Switch to ${isDark ? "light" : "dark"} mode`);
  toggle.title = `Switch to ${isDark ? "light" : "dark"} mode`;
}

const savedTheme = localStorage.getItem(THEME_KEY);
const preferredTheme = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
applyTheme(savedTheme || preferredTheme);

const els = {
  dateLabel: document.querySelector("#dateLabel"),
  viewTitle: document.querySelector("#viewTitle"),
  todayCount: document.querySelector("#todayCount"),
  overdueCount: document.querySelector("#overdueCount"),
  listNav: document.querySelector("#listNav"),
  taskListSelect: document.querySelector("#taskListSelect"),
  taskList: document.querySelector("#taskList"),
  progressRing: document.querySelector("#progressRing"),
  progressValue: document.querySelector("#progressValue"),
  progressText: document.querySelector("#progressText"),
  searchInput: document.querySelector("#searchInput"),
  modal: document.querySelector("#modalBackdrop"),
  form: document.querySelector("#taskForm"),
  title: document.querySelector("#taskTitle"),
  date: document.querySelector("#taskDate"),
  priority: document.querySelector("#taskPriority"),
  notes: document.querySelector("#taskNotes"),
  sidebar: document.querySelector("#sidebar")
};

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

function saveLists() {
  localStorage.setItem(LISTS_KEY, JSON.stringify(lists));
}

function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function nextOccurrence(dateKey, repeat) {
  const parsed = new Date(`${dateKey}T12:00:00`);
  const next = new Date(Math.max(parsed.getTime(), new Date(`${todayKey}T12:00:00`).getTime()));
  if (repeat === "daily") next.setDate(next.getDate() + 1);
  if (repeat === "weekly") next.setDate(next.getDate() + 7);
  if (repeat === "monthly") {
    const day = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(day, lastDay));
  }
  return toDateKey(next);
}

function formatDateLabel(date) {
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

function getList(listId) {
  return lists.find((list) => list.id === listId) || lists[0];
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = value;
  return div.innerHTML;
}

function renderLists() {
  els.listNav.innerHTML = lists.map((list) => `
    <div class="list-row">
      <button class="list-item${currentView === list.id ? " active" : ""}" data-list="${escapeHtml(list.id)}">
        <span class="list-dot" style="background:${escapeHtml(list.color)}"></span>
        <span>${escapeHtml(list.name)}</span>
      </button>
      <span class="list-actions">
        <button class="list-action" data-rename-list="${escapeHtml(list.id)}" aria-label="Rename ${escapeHtml(list.name)}">✎</button>
        <button class="list-action delete" data-delete-list="${escapeHtml(list.id)}" aria-label="Delete ${escapeHtml(list.name)}">×</button>
      </span>
    </div>
  `).join("");
  els.taskListSelect.innerHTML = lists.map((list) =>
    `<option value="${list.id}">${escapeHtml(list.name)}</option>`
  ).join("");

  els.listNav.querySelectorAll("[data-list]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.list));
  });
  els.listNav.querySelectorAll("[data-rename-list]").forEach((button) => {
    button.addEventListener("click", () => renameList(button.dataset.renameList));
  });
  els.listNav.querySelectorAll("[data-delete-list]").forEach((button) => {
    button.addEventListener("click", () => deleteList(button.dataset.deleteList));
  });
}

function renameList(listId) {
  const list = lists.find((item) => item.id === listId);
  if (!list) return;
  const name = window.prompt("Rename list", list.name)?.trim();
  if (!name || name === list.name) return;
  if (name.length > 50) {
    showToast("List names can be up to 50 characters");
    return;
  }
  if (lists.some((item) => item.id !== listId && item.name.toLowerCase() === name.toLowerCase())) {
    showToast("A list with that name already exists");
    return;
  }
  list.name = name;
  saveLists();
  renderLists();
  if (currentView === listId) els.viewTitle.textContent = name;
  render();
}

function deleteList(listId) {
  if (lists.length < 2) {
    showToast("Keep at least one task list");
    return;
  }
  const list = lists.find((item) => item.id === listId);
  const destination = lists.find((item) => item.id !== listId);
  if (!list || !destination) return;
  if (!window.confirm(`Delete "${list.name}"? Its tasks will move to "${destination.name}".`)) return;
  tasks.forEach((task) => {
    if (task.listId === listId) task.listId = destination.id;
  });
  lists = lists.filter((item) => item.id !== listId);
  if (currentView === listId) currentView = "all";
  saveLists();
  saveTasks();
  renderLists();
  setView(currentView);
  showToast(`List deleted; tasks moved to ${destination.name}`);
}

function setView(view) {
  currentView = view;
  const alarmCard = document.querySelector("#alarmCard");
  const calendarCard = document.querySelector("#calendarCard");
  const progressCard = document.querySelector(".progress-card");
  const taskToolbar = document.querySelector(".task-toolbar");
  const addTaskButton = document.querySelector("#openTaskModal");
  const isAlarm = view === "alarm";
  const isCalendar = view === "calendar";
  alarmCard.hidden = !isAlarm;
  calendarCard.hidden = !isCalendar;
  progressCard.hidden = isAlarm || isCalendar;
  taskToolbar.hidden = isAlarm;
  addTaskButton.hidden = isAlarm;
  els.taskList.hidden = isAlarm;
  if (view === "completed") setStatusTab("completed");
  else if (view !== "completed") setStatusTab("pending");
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.filter === view));
  document.querySelectorAll(".list-item").forEach((item) => item.classList.toggle("active", item.dataset.list === view));

  const titles = { today: "Today", upcoming: "Upcoming", overdue: "Overdue", calendar: "Calendar", all: "All tasks", completed: "Completed", alarm: "Alarm" };
  els.viewTitle.textContent = titles[view] || getList(view)?.name || "Tasks";
  els.sidebar.classList.remove("open");
  render();
}

function filteredTasks() {
  const query = els.searchInput.value.trim().toLowerCase();
  let result = [...tasks];

  if (currentView === "today") result = result.filter((task) => task.date === todayKey);
  if (currentView === "upcoming") result = result.filter((task) => task.date > todayKey);
  if (currentView === "overdue") result = result.filter((task) => !task.completed && task.date < todayKey);
  if (currentView === "calendar") result = result.filter((task) => task.date === selectedCalendarDate);
  if (currentView === "completed") result = result.filter((task) => task.completed);
  if (lists.some((list) => list.id === currentView)) result = result.filter((task) => task.listId === currentView);

  if (currentStatus === "pending") result = result.filter((task) => !task.completed);
  if (currentStatus === "completed") result = result.filter((task) => task.completed);

  if (query) result = result.filter((task) =>
    task.title.toLowerCase().includes(query) ||
    (task.notes || "").toLowerCase().includes(query) ||
    (task.subtasks || []).some((subtask) => subtask.title.toLowerCase().includes(query))
  );

  return result.sort((a, b) => sortNewest ? b.createdAt - a.createdAt : a.createdAt - b.createdAt);
}

function renderCalendar() {
  const grid = document.querySelector("#calendarGrid");
  const monthLabel = document.querySelector("#calendarMonth");
  const selectedLabel = document.querySelector("#calendarSelectedLabel");
  monthLabel.textContent = calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  selectedLabel.textContent = `Tasks for ${new Date(`${selectedCalendarDate}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`;

  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const start = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
  start.setDate(start.getDate() - start.getDay());
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    const key = toDateKey(date);
    const dayTasks = tasks.filter((task) => task.date === key);
    const dots = dayTasks.slice(0, 4).map((task) => {
      const list = getList(task.listId);
      return `<span style="background:${escapeHtml(list?.color || "#6c62df")}"></span>`;
    }).join("");
    const classes = [
      "calendar-day",
      date.getMonth() !== calendarMonth.getMonth() ? "outside-month" : "",
      key === selectedCalendarDate ? "selected" : "",
      key === todayKey ? "today" : "",
      dayTasks.some((task) => !task.completed && task.date < todayKey) ? "overdue-day" : ""
    ].filter(Boolean).join(" ");
    return `<button type="button" class="${classes}" data-calendar-date="${key}" aria-label="${date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}, ${dayTasks.length} tasks">
      <span class="calendar-date">${date.getDate()}</span>
      <span class="calendar-dots">${dots}</span>
    </button>`;
  }).join("");
  grid.innerHTML = `${weekdays.map((day) => `<span class="calendar-weekday">${day}</span>`).join("")}${cells}`;
  grid.querySelectorAll("[data-calendar-date]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedCalendarDate = button.dataset.calendarDate;
      render();
    });
  });
}

function render() {
  const todayTasks = tasks.filter((task) => task.date === todayKey);
  const completedToday = todayTasks.filter((task) => task.completed).length;
  const percent = todayTasks.length ? Math.round((completedToday / todayTasks.length) * 100) : 0;

  els.todayCount.textContent = todayTasks.filter((task) => !task.completed).length;
  els.overdueCount.textContent = tasks.filter((task) => !task.completed && task.date < todayKey).length;
  els.progressValue.textContent = `${percent}%`;
  els.progressRing.style.setProperty("--progress", `${percent * 3.6}deg`);
  els.progressText.textContent = `${completedToday} of ${todayTasks.length} tasks completed`;

  if (currentView === "calendar") renderCalendar();
  const visible = filteredTasks();
  if (!visible.length) {
    els.taskList.innerHTML = `<div class="empty-state"><strong>No tasks here</strong>Add a task or change your filters.</div>`;
    return;
  }

  els.taskList.innerHTML = visible.map((task, index) => {
    const list = getList(task.listId);
    const isOverdue = !task.completed && task.date < todayKey;
    const dateText = task.date === todayKey ? "Today" : new Date(`${task.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const expanded = expandedTaskIds.has(task.id);
    const repeatLabel = task.repeat && task.repeat !== "none" ? ` · repeats ${task.repeat}` : "";
    return `
      <article class="task-row${task.completed ? " completed" : ""}${isOverdue ? " overdue" : ""}" data-id="${escapeHtml(task.id)}" style="animation-delay:${Math.min(index * 45, 225)}ms">
        <input class="task-check" type="checkbox" ${task.completed ? "checked" : ""} aria-label="Mark ${escapeHtml(task.title)} complete" />
        <div class="task-body">
          <p class="task-title">${escapeHtml(task.title)}</p>
          <div class="task-meta">
            <span class="task-list-name"><span class="meta-dot" style="background:${list.color}"></span>${escapeHtml(list.name)}</span>
            <span>•</span>
            <span class="${isOverdue ? "overdue-label" : ""}">${isOverdue ? "Overdue · " : ""}${dateText}${repeatLabel}</span>
            <button type="button" class="task-detail-button" aria-expanded="${expanded}">${expanded ? "Hide details" : `Details${subtasks.length ? ` · ${subtasks.length} steps` : ""}`}</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="priority ${task.priority}">${task.priority}</span>
          <button class="delete-task" aria-label="Delete task">×</button>
        </div>
        <div class="task-details"${expanded ? "" : " hidden"}>
          ${task.notes ? `<p class="task-notes">${escapeHtml(task.notes)}</p>` : ""}
          ${subtasks.length ? `<div class="subtask-list">${subtasks.map((subtask, subtaskIndex) => `
            <label class="subtask-item${subtask.completed ? " done" : ""}">
              <input type="checkbox" data-subtask-index="${subtaskIndex}" ${subtask.completed ? "checked" : ""} />
              <span>${escapeHtml(subtask.title)}</span>
            </label>`).join("")}</div>` : ""}
          <form class="subtask-form">
            <input type="text" name="subtask" maxlength="100" placeholder="Add a subtask" aria-label="Add a subtask" required />
            <button type="submit">Add</button>
          </form>
        </div>
      </article>
    `;
  }).join("");

  els.taskList.querySelectorAll(".task-row").forEach((row) => {
    row.querySelector(".task-check").addEventListener("change", (event) => {
      const task = tasks.find((item) => item.id === row.dataset.id);
      task.completed = event.target.checked;
      if (task.completed && task.repeat && task.repeat !== "none") {
        const nextDate = nextOccurrence(task.date, task.repeat);
        tasks.push({
          ...task,
          id: crypto.randomUUID(),
          date: nextDate,
          completed: false,
          createdAt: Date.now(),
          subtasks: task.subtasks.map((subtask) => ({ ...subtask, completed: false }))
        });
      }
      saveTasks();
      render();
      if (task.completed) {
        celebrate(row);
      }
    });
    row.querySelector(".delete-task").addEventListener("click", () => {
      const task = tasks.find((item) => item.id === row.dataset.id);
      if (!window.confirm(`Delete "${task.title}"?`)) return;
      tasks = tasks.filter((item) => item.id !== row.dataset.id);
      saveTasks();
      render();
      showToast("Task deleted");
    });
    row.querySelector(".task-title").addEventListener("click", () => openEditModal(row.dataset.id));
    const detailButton = row.querySelector(".task-detail-button");
    if (detailButton) {
      detailButton.addEventListener("click", () => {
        expandedTaskIds.has(row.dataset.id) ? expandedTaskIds.delete(row.dataset.id) : expandedTaskIds.add(row.dataset.id);
        render();
      });
    }
    row.querySelectorAll("[data-subtask-index]").forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        const task = tasks.find((item) => item.id === row.dataset.id);
        task.subtasks[Number(checkbox.dataset.subtaskIndex)].completed = checkbox.checked;
        saveTasks();
        render();
      });
    });
    const subtaskForm = row.querySelector(".subtask-form");
    if (subtaskForm) {
      subtaskForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const task = tasks.find((item) => item.id === row.dataset.id);
        const title = new FormData(subtaskForm).get("subtask").toString().trim();
        if (!title) return;
        task.subtasks = [...(task.subtasks || []), { title, completed: false }];
        expandedTaskIds.add(task.id);
        saveTasks();
        render();
      });
    }
  });
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function celebrate(source) {
  const rect = source.getBoundingClientRect();
  const originX = rect.left + 18;
  const originY = rect.top + rect.height / 2;
  const colors = ["#6c62df", "#42b883", "#ef9d61", "#e96b73", "#5b9ee8"];

  for (let i = 0; i < 14; i += 1) {
    const piece = document.createElement("span");
    piece.className = "confetti";
    piece.style.left = `${originX}px`;
    piece.style.top = `${originY}px`;
    piece.style.background = colors[i % colors.length];
    piece.style.setProperty("--x", `${(Math.random() - .5) * 180}px`);
    piece.style.setProperty("--y", `${-35 - Math.random() * 95}px`);
    piece.style.animationDelay = `${Math.random() * .08}s`;
    document.body.appendChild(piece);
    piece.addEventListener("animationend", () => piece.remove());
  }
}

function openModal() {
  editingTaskId = null;
  document.querySelector("#modalTitle").textContent = "Add a task";
  document.querySelector(".modal-actions .primary-button").textContent = "Create task";
  els.modal.hidden = false;
  els.date.value = currentView === "calendar" ? selectedCalendarDate : todayKey;
  if (lists.some((list) => list.id === currentView)) els.taskListSelect.value = currentView;
  els.title.focus();
}

function openEditModal(taskId) {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return;
  editingTaskId = taskId;
  document.querySelector("#modalTitle").textContent = "Edit task";
  document.querySelector(".modal-actions .primary-button").textContent = "Save changes";
  els.title.value = task.title;
  els.taskListSelect.value = task.listId;
  els.date.value = task.date;
  els.priority.value = task.priority;
  els.notes.value = task.notes || "";
  document.querySelector("#taskRepeat").value = task.repeat || "none";
  document.querySelector("#taskSubtasks").value = (task.subtasks || []).map((subtask) => subtask.title).join("\n");
  els.modal.hidden = false;
  els.title.focus();
}

function closeModal() {
  els.modal.hidden = true;
  els.form.reset();
  editingTaskId = null;
}

els.dateLabel.textContent = formatDateLabel(today);
renderLists();
render();

document.querySelector("#openTaskModal").addEventListener("click", openModal);
document.querySelector("#closeModal").addEventListener("click", closeModal);
document.querySelector("#cancelModal").addEventListener("click", closeModal);
els.modal.addEventListener("click", (event) => { if (event.target === els.modal) closeModal(); });

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = els.title.value.trim();
  if (!title) return;

  if (editingTaskId) {
    const task = tasks.find((item) => item.id === editingTaskId);
    if (task) {
      task.title = title;
      task.listId = els.taskListSelect.value;
      task.date = els.date.value || todayKey;
      task.priority = els.priority.value;
      task.notes = els.notes.value.trim();
      task.repeat = document.querySelector("#taskRepeat").value;
      const previousSubtasks = task.subtasks || [];
      task.subtasks = document.querySelector("#taskSubtasks").value.split("\n").map((title) => title.trim()).filter(Boolean).map((title) => {
        const prior = previousSubtasks.find((subtask) => subtask.title === title);
        return { title, completed: prior?.completed || false };
      });
    }
    saveTasks();
    closeModal();
    render();
    showToast("Task updated");
    return;
  }

  tasks.push({
    id: crypto.randomUUID(),
    title,
    listId: els.taskListSelect.value,
    date: els.date.value || todayKey,
    priority: els.priority.value,
    notes: els.notes.value.trim(),
    repeat: document.querySelector("#taskRepeat").value,
    subtasks: document.querySelector("#taskSubtasks").value.split("\n").map((title) => title.trim()).filter(Boolean).map((title) => ({ title, completed: false })),
    completed: false,
    createdAt: Date.now()
  });
  if (currentView === "calendar") {
    selectedCalendarDate = els.date.value || todayKey;
    calendarMonth = new Date(`${selectedCalendarDate}T12:00:00`);
    calendarMonth.setDate(1);
  }
  saveTasks();
  closeModal();
  setView(currentView === "calendar" ? "calendar" : "today");
  showToast("Task created");
});

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => setView(item.dataset.filter));
});

function changeCalendarMonth(offset) {
  const selected = new Date(`${selectedCalendarDate}T12:00:00`);
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + offset, 1);
  const day = Math.min(selected.getDate(), new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate());
  selectedCalendarDate = toDateKey(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day));
  render();
}

document.querySelector("#previousMonth").addEventListener("click", () => changeCalendarMonth(-1));
document.querySelector("#nextMonth").addEventListener("click", () => changeCalendarMonth(1));
document.querySelector("#calendarToday").addEventListener("click", () => {
  selectedCalendarDate = todayKey;
  calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  render();
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    setStatusTab(tab.dataset.status);
  });
});

function setStatusTab(status) {
  currentStatus = status;
  document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item.dataset.status === status));
  render();
}

document.querySelector("#clearCompleted").addEventListener("click", () => {
  const completedCount = tasks.filter((task) => task.completed).length;
  if (!completedCount) {
    showToast("No completed tasks to clear");
    return;
  }
  if (!window.confirm("Clear all completed tasks?")) return;
  tasks = tasks.filter((task) => !task.completed);
  saveTasks();
  render();
  showToast("Completed tasks cleared");
});

document.querySelector("#sortButton").addEventListener("click", () => {
  sortNewest = !sortNewest;
  document.querySelector("#sortButton").title = sortNewest ? "Newest first" : "Oldest first";
  render();
  showToast(sortNewest ? "Sorted newest first" : "Sorted oldest first");
});

document.querySelector("#searchInput").addEventListener("input", render);

document.querySelector("#menuButton").addEventListener("click", () => {
  els.sidebar.classList.toggle("open");
});

document.querySelector("#addListButton").addEventListener("click", () => {
  const name = window.prompt("List name");
  if (!name?.trim()) return;
  const cleanName = name.trim();
  if (cleanName.length > 50) {
    showToast("List names can be up to 50 characters");
    return;
  }
  if (lists.some((list) => list.name.toLowerCase() === cleanName.toLowerCase())) {
    showToast("A list with that name already exists");
    return;
  }
  const id = `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
  lists.push({ id, name: cleanName, color: "#8da5df" });
  saveLists();
  renderLists();
  showToast(`"${cleanName}" list created`);
});

document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  setView("today");
});

const profileMenu = document.querySelector("#profileMenu");
document.querySelector("#profileButton").addEventListener("click", (event) => {
  event.stopPropagation();
  profileMenu.hidden = !profileMenu.hidden;
});

document.querySelector("#themeToggle").addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, nextTheme);
  applyTheme(nextTheme);
});

let deferredInstallPrompt = null;
const installAppButton = document.querySelector("#installApp");

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
});

installAppButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    showToast("Use your browser menu to install MyPlanner or add it to your home screen");
    return;
  }
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  showToast(choice.outcome === "accepted" ? "MyPlanner installed" : "Installation dismissed");
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  showToast("MyPlanner installed");
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js")
    .catch((error) => console.error("MyPlanner offline support could not be enabled", error));
}

profileMenu.querySelectorAll("[data-profile-view]").forEach((button) => {
  button.addEventListener("click", () => {
    profileMenu.hidden = true;
    setView(button.dataset.profileView);
  });
});

document.addEventListener("click", (event) => {
  if (!profileMenu.hidden && !profileMenu.contains(event.target) && event.target.id !== "profileButton") {
    profileMenu.hidden = true;
  }
});

const settingsModal = document.querySelector("#settingsModal");
document.querySelector("#settingsButton").addEventListener("click", () => {
  settingsModal.hidden = false;
});
document.querySelector("#closeSettings").addEventListener("click", () => {
  settingsModal.hidden = true;
});
settingsModal.addEventListener("click", (event) => {
  if (event.target === settingsModal) settingsModal.hidden = true;
});

document.querySelector("#exportTasks").addEventListener("click", () => {
  const data = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), lists, tasks }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "myplanner-backup.json";
  link.click();
  URL.revokeObjectURL(url);
  showToast("Planner exported");
});

function validateBackup(data) {
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
  if (!data || !Array.isArray(data.lists) || !Array.isArray(data.tasks) || data.lists.length === 0) return null;
  const importedLists = data.lists.map((list) => ({
    id: list?.id,
    name: typeof list?.name === "string" ? list.name.trim() : "",
    color: list?.color
  }));
  if (importedLists.some((list) => !validId(list.id) || !list.name || list.name.length > 50 || !/^#[0-9a-f]{6}$/i.test(list.color))) return null;
  if (new Set(importedLists.map((list) => list.id)).size !== importedLists.length) return null;
  const listIds = new Set(importedLists.map((list) => list.id));
  const importedTasks = [];
  for (const task of data.tasks) {
    const dateIsValid = typeof task?.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(task.date) &&
      toDateKey(new Date(`${task.date}T12:00:00`)) === task.date;
    if (!task || !validId(task.id) || typeof task.title !== "string" || !task.title.trim() ||
      task.title.trim().length > 100 ||
      !listIds.has(task.listId) || !dateIsValid ||
      !["low", "medium", "high"].includes(task.priority) ||
      typeof task.completed !== "boolean" ||
      !["none", "daily", "weekly", "monthly", undefined].includes(task.repeat) ||
      (task.notes !== undefined && typeof task.notes !== "string") ||
      !Array.isArray(task.subtasks || [])) return null;
    const subtasks = task.subtasks || [];
    if (subtasks.some((subtask) => typeof subtask?.title !== "string" || !subtask.title.trim() || subtask.title.length > 100 || typeof subtask?.completed !== "boolean")) return null;
    importedTasks.push({
      ...task,
      title: task.title.trim(),
      notes: task.notes || "",
      repeat: task.repeat || "none",
      subtasks: subtasks.map((subtask) => ({ title: subtask.title.trim(), completed: subtask.completed })),
      createdAt: Number.isFinite(task.createdAt) ? task.createdAt : Date.now()
    });
  }
  if (new Set(importedTasks.map((task) => task.id)).size !== importedTasks.length) return null;
  return { lists: importedLists, tasks: importedTasks };
}

document.querySelector("#importTasksButton").addEventListener("click", () => {
  document.querySelector("#importTasksInput").click();
});

document.querySelector("#importTasksInput").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const backup = validateBackup(JSON.parse(await file.text()));
    if (!backup) {
      showToast("That backup file is invalid or unsupported");
      return;
    }
    if (!window.confirm("Importing this backup replaces the current tasks and lists. Continue?")) return;
    lists = backup.lists;
    tasks = backup.tasks;
    expandedTaskIds.clear();
    saveLists();
    saveTasks();
    renderLists();
    settingsModal.hidden = true;
    setView("today");
    showToast("Backup imported");
  } catch {
    showToast("Could not read that backup file");
  } finally {
    event.target.value = "";
  }
});

document.querySelector("#resetPlanner").addEventListener("click", () => {
  if (!window.confirm("Reset tasks and lists to the demo planner?")) return;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LISTS_KEY);
  lists = defaultLists.map((list) => ({ ...list }));
  tasks = defaultTasks.map((task) => ({ ...task }));
  saveLists();
  saveTasks();
  settingsModal.hidden = true;
  renderLists();
  setView("today");
  showToast("Planner reset");
});

const alarmTimeInput = document.querySelector("#alarmTime");
const alarmRepeatInput = document.querySelector("#alarmRepeat");
const alarmSoundInput = document.querySelector("#alarmSound");
const alarmVolumeInput = document.querySelector("#alarmVolume");
const alarmStatus = document.querySelector("#alarmStatus");
const alarmStatusText = document.querySelector("#alarmStatusText");

const savedAlarm = loadJson("myplanner.alarm", null);
if (savedAlarm) {
  alarmTimeInput.value = savedAlarm.time || "";
  alarmRepeatInput.value = savedAlarm.repeat || "once";
  alarmVolumeInput.value = savedAlarm.volume ?? 50;
  if (["calm", "rain"].includes(savedAlarm.sound)) alarmSoundInput.value = savedAlarm.sound;
  updateAlarmStatus(savedAlarm.enabled ? "Alarm set" : "No alarm set", savedAlarm.enabled);
  if (savedAlarm.enabled) startAlarmScheduler();
}

function updateAlarmStatus(text, active = false) {
  alarmStatusText.textContent = text;
  alarmStatus.classList.toggle("active", active);
}

document.querySelector("#saveAlarm").addEventListener("click", () => {
  if (!alarmTimeInput.value) {
    showToast("Choose an alarm time");
    alarmTimeInput.focus();
    return;
  }
  const config = {
    enabled: true,
    time: alarmTimeInput.value,
    repeat: alarmRepeatInput.value,
    sound: alarmSoundInput.value,
    volume: Number(alarmVolumeInput.value)
  };
  localStorage.setItem("myplanner.alarm", JSON.stringify(config));
  updateAlarmStatus(`Alarm set for ${formatAlarmTime(config.time)}`, true);
  startAlarmScheduler();
  showToast("Alarm set");
});

document.querySelector("#stopAlarm").addEventListener("click", () => {
  stopAlarmSound();
  stopAlarmScheduler();
  stopCountdown(false);
  const config = loadJson("myplanner.alarm", null);
  if (config) {
    config.enabled = false;
    localStorage.setItem("myplanner.alarm", JSON.stringify(config));
  }
  updateAlarmStatus("No alarm set", false);
  showToast("Alarm stopped");
});

document.querySelector("#testAlarm").addEventListener("click", () => {
  startAlarmSound();
  showToast("Playing alarm sound");
});

function openMusicDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("myplanner-media", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("audio");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function storeCustomMusic(file) {
  const database = await openMusicDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("audio", "readwrite");
    transaction.objectStore("audio").put({ blob: file, name: file.name, type: file.type }, "alarm-track");
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error);
    };
  });
}

async function readCustomMusic() {
  const database = await openMusicDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("audio", "readonly");
    const request = transaction.objectStore("audio").get("alarm-track");
    request.onsuccess = () => {
      database.close();
      resolve(request.result || null);
    };
    request.onerror = () => {
      database.close();
      reject(request.error);
    };
  });
}

function showCustomMusic(record, selectTrack = true) {
  if (customMusicUrl) URL.revokeObjectURL(customMusicUrl);
  customMusicUrl = URL.createObjectURL(record.blob);
  customMusicName = record.name;
  document.querySelector("#trackName").textContent = customMusicName;
  document.querySelector("#customSoundOption").disabled = false;
  if (selectTrack) alarmSoundInput.value = "custom";
}

document.querySelector("#musicInput").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("audio/") || file.size > 50 * 1024 * 1024) {
    showToast("Choose an audio file smaller than 50 MB");
    event.target.value = "";
    return;
  }
  try {
    await storeCustomMusic(file);
    showCustomMusic({ blob: file, name: file.name });
    showToast("Music imported and saved on this device");
  } catch {
    showToast("Could not save this audio file in browser storage");
  } finally {
    event.target.value = "";
  }
});

readCustomMusic().then((record) => {
  if (!record) return;
  showCustomMusic(record, false);
  if (savedAlarm?.sound === "custom") alarmSoundInput.value = "custom";
}).catch(() => {
  showToast("Saved music could not be loaded from browser storage");
});

const timerMinutesInput = document.querySelector("#timerMinutes");
const timerSecondsInput = document.querySelector("#timerSeconds");
const timerDisplay = document.querySelector("#timerDisplay");
const timerStatus = document.querySelector("#timerStatus");
const timerStatusText = document.querySelector("#timerStatusText");
const startTimerButton = document.querySelector("#startTimer");
const pauseTimerButton = document.querySelector("#pauseTimer");
const timerStorageKey = "myplanner.countdown";

function getTimerState() {
  return loadJson(timerStorageKey, null);
}

function saveTimerState(state) {
  if (state) localStorage.setItem(timerStorageKey, JSON.stringify(state));
  else localStorage.removeItem(timerStorageKey);
}

function formatCountdown(milliseconds) {
  const secondsLeft = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(secondsLeft / 3600);
  const minutes = Math.floor((secondsLeft % 3600) / 60);
  const seconds = secondsLeft % 60;
  return hours
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function updateCountdown(milliseconds, status, active = false, ringing = false) {
  timerDisplay.textContent = formatCountdown(milliseconds);
  timerStatusText.textContent = status;
  timerStatus.classList.toggle("active", active);
  timerStatus.classList.toggle("ringing", ringing);
}

function refreshCountdown() {
  const state = getTimerState();
  if (!state) return;

  if (state.running && state.endsAt) {
    const remaining = Math.max(0, state.endsAt - Date.now());
    if (remaining === 0) {
      state.running = false;
      state.ringing = true;
      state.remainingMs = 0;
      state.endsAt = null;
      saveTimerState(state);
      window.clearInterval(countdownInterval);
      countdownInterval = null;
      startTimerButton.disabled = true;
      pauseTimerButton.disabled = true;
      updateCountdown(0, "Timer finished — alarm is ringing", false, true);
      startAlarmSound();
      return;
    }
    state.remainingMs = remaining;
    updateCountdown(remaining, "Timer running", true);
    return;
  }

  if (state.ringing) {
    updateCountdown(0, "Timer finished — alarm is ringing", false, true);
    startTimerButton.disabled = true;
    pauseTimerButton.disabled = true;
    return;
  }

  if (state.remainingMs > 0) {
    updateCountdown(state.remainingMs, "Timer paused");
    startTimerButton.textContent = "Resume timer";
    pauseTimerButton.disabled = true;
  } else {
    updateCountdown(0, "Timer ready");
    startTimerButton.textContent = "Start timer";
    pauseTimerButton.disabled = true;
  }
}

function runCountdown() {
  if (countdownInterval) window.clearInterval(countdownInterval);
  countdownInterval = window.setInterval(refreshCountdown, 250);
  refreshCountdown();
}

function stopCountdown(reset = true) {
  if (countdownInterval) {
    window.clearInterval(countdownInterval);
    countdownInterval = null;
  }
  if (reset) {
    const state = getTimerState();
    if (state?.ringing) stopAlarmSound();
    saveTimerState(null);
    timerMinutesInput.disabled = false;
    timerSecondsInput.disabled = false;
    startTimerButton.disabled = false;
    startTimerButton.textContent = "Start timer";
    pauseTimerButton.disabled = true;
    const inputMs = (Number(timerMinutesInput.value) * 60 + Number(timerSecondsInput.value)) * 1000;
    updateCountdown(inputMs, "Timer ready");
  } else {
    saveTimerState(null);
    timerMinutesInput.disabled = false;
    timerSecondsInput.disabled = false;
    startTimerButton.disabled = false;
    startTimerButton.textContent = "Start timer";
    pauseTimerButton.disabled = true;
    updateCountdown(0, "Timer stopped");
  }
}

startTimerButton.addEventListener("click", () => {
  let state = getTimerState();
  let duration;
  if (state?.remainingMs > 0 && !state.running && !state.ringing) {
    duration = state.remainingMs;
  } else {
    const minutes = Number(timerMinutesInput.value);
    const seconds = Number(timerSecondsInput.value);
    if (!Number.isInteger(minutes) || !Number.isInteger(seconds) || minutes < 0 || seconds < 0 || seconds > 59) {
      showToast("Enter a valid timer duration");
      return;
    }
    duration = (minutes * 60 + seconds) * 1000;
    if (duration <= 0) {
      showToast("Set the timer for at least one second");
      return;
    }
  }
  stopAlarmSound();
  state = { running: true, ringing: false, remainingMs: duration, endsAt: Date.now() + duration };
  saveTimerState(state);
  timerMinutesInput.disabled = true;
  timerSecondsInput.disabled = true;
  startTimerButton.textContent = "Running";
  startTimerButton.disabled = true;
  pauseTimerButton.disabled = false;
  runCountdown();
});

pauseTimerButton.addEventListener("click", () => {
  const state = getTimerState();
  if (!state?.running) return;
  state.remainingMs = Math.max(0, state.endsAt - Date.now());
  state.endsAt = null;
  state.running = false;
  saveTimerState(state);
  if (countdownInterval) window.clearInterval(countdownInterval);
  countdownInterval = null;
  timerMinutesInput.disabled = false;
  timerSecondsInput.disabled = false;
  startTimerButton.textContent = "Resume timer";
  startTimerButton.disabled = false;
  pauseTimerButton.disabled = true;
  updateCountdown(state.remainingMs, "Timer paused");
});

document.querySelector("#resetTimer").addEventListener("click", () => {
  stopCountdown();
  showToast("Timer reset");
});

function refreshTimerPreview() {
  if (getTimerState()?.running || getTimerState()?.ringing) return;
  const minutes = Number(timerMinutesInput.value) || 0;
  const seconds = Number(timerSecondsInput.value) || 0;
  updateCountdown((minutes * 60 + seconds) * 1000, "Timer ready");
}

timerMinutesInput.addEventListener("input", refreshTimerPreview);
timerSecondsInput.addEventListener("input", refreshTimerPreview);

const savedTimer = getTimerState();
if (savedTimer?.running) {
  timerMinutesInput.disabled = true;
  timerSecondsInput.disabled = true;
  startTimerButton.textContent = "Running";
  startTimerButton.disabled = true;
  pauseTimerButton.disabled = false;
  runCountdown();
} else if (savedTimer) {
  refreshCountdown();
}

function formatAlarmTime(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function startAlarmScheduler() {
  stopAlarmScheduler(false);
  let firedKey = "";
  alarmInterval = window.setInterval(() => {
    const config = loadJson("myplanner.alarm", null);
    if (!config?.enabled) return;
    const now = new Date();
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const key = `${toDateKey(now)}-${currentTime}`;
    if (currentTime !== config.time || firedKey === key) return;
    firedKey = key;
    alarmSoundInput.value = ["custom", "calm", "rain"].includes(config.sound) ? config.sound : "calm";
    alarmVolumeInput.value = config.volume ?? 50;
    startAlarmSound();
    updateAlarmStatus(`Alarm ringing — ${formatAlarmTime(config.time)}`, true);
    if (config.repeat === "once") {
      config.enabled = false;
      localStorage.setItem("myplanner.alarm", JSON.stringify(config));
      window.clearInterval(alarmInterval);
      alarmInterval = null;
    }
  }, 1000);
}

function stopAlarmScheduler(clearConfig = true) {
  if (alarmInterval) {
    window.clearInterval(alarmInterval);
    alarmInterval = null;
  }
  if (clearConfig) {
    const config = loadJson("myplanner.alarm", null);
    if (config) {
      config.enabled = false;
      localStorage.setItem("myplanner.alarm", JSON.stringify(config));
    }
  }
}

function stopAlarmSound() {
  if (alarmTimer) {
    window.clearInterval(alarmTimer);
    alarmTimer = null;
  }
  alarmNodes.forEach((node) => {
    try { node.stop(); } catch {}
  });
  alarmNodes = [];
  if (alarmAudio) {
    alarmAudio.pause();
    alarmAudio.currentTime = 0;
    alarmAudio = null;
  }
  if (window.alarmContext) {
    window.alarmContext.close();
    window.alarmContext = null;
  }
}

function startAlarmSound() {
  stopAlarmSound();
  const volume = Number(alarmVolumeInput.value) / 100;
  if (alarmSoundInput.value === "custom" && customMusicUrl) {
    alarmAudio = new Audio(customMusicUrl);
    alarmAudio.loop = true;
    alarmAudio.volume = volume;
    alarmAudio.play().catch(() => showToast("Tap play again to allow audio"));
    return;
  }

  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  const context = new AudioContext();
  window.alarmContext = context;
  const master = context.createGain();
  master.gain.value = volume * 0.28;
  master.connect(context.destination);

  if (alarmSoundInput.value === "rain") {
    const duration = 2;
    const buffer = context.createBuffer(1, context.sampleRate * duration, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.16;
    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    noise.buffer = buffer;
    noise.loop = true;
    filter.type = "lowpass";
    filter.frequency.value = 1600;
    noise.connect(filter);
    filter.connect(master);
    noise.start();
    alarmNodes.push(noise);
    return;
  }

  function playChime() {
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, context.currentTime + index * 0.42);
      gain.gain.linearRampToValueAtTime(0.22, context.currentTime + index * 0.42 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + index * 0.42 + 1.8);
      oscillator.connect(gain);
      gain.connect(master);
      oscillator.start(context.currentTime + index * 0.42);
      oscillator.stop(context.currentTime + index * 0.42 + 2);
      alarmNodes.push(oscillator);
    });
  }
  playChime();
  alarmTimer = window.setInterval(playChime, 2800);
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !els.modal.hidden) closeModal();
  if (event.key === "Escape" && !document.querySelector("#settingsModal").hidden) {
    document.querySelector("#settingsModal").hidden = true;
  }
});
