import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  Check,
  RefreshCw,
  ExternalLink,
  Bell,
  BellOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Plus,
  Users,
  User,
  Calendar,
  Tag,
  ChevronDown,
  ChevronLeft,
  Filter,
  MessageSquare,
  Send,
  LogOut,
} from "lucide-react";

export const DEFAULT_URL = "https://project-manajement.sir-l.web.id";
const POLL_INTERVAL_MS = 15000;
const SSE_RETRY_MS = 45000;

export function playTaskChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0, now + idx * 0.09);
      gain.gain.linearRampToValueAtTime(0.18, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.35);
    });
  } catch {
    // ignore audio context errors
  }
}

export async function showBrowserTaskNotification(title, body) {
  try {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "default") {
      await Notification.requestPermission();
    }
    if (Notification.permission === "granted") {
      new Notification(title, { body, silent: true });
    }
  } catch {
    // ignore notification errors
  }
}

export function extractTaskFromSsePayload(rawData) {
  try {
    const parsed = typeof rawData === "string" ? JSON.parse(rawData) : rawData;
    if (!parsed || typeof parsed !== "object") return null;
    const eventName = parsed.event || parsed.type || parsed.event_name || "";
    const task =
      parsed.task ||
      parsed.data?.task ||
      parsed.payload?.task ||
      (parsed.data?.title ? parsed.data : null) ||
      (parsed.id && parsed.title ? parsed : null);
    return { eventName, task, raw: parsed };
  } catch {
    return null;
  }
}

export function diffTasksSnapshot(prevMap, nextTasks) {
  const changes = [];
  const nextMap = new Map();
  for (const t of nextTasks) {
    if (!t || t.id == null) continue;
    const sig = `${t.title || ""}|${t.updated || ""}|${t.done ? 1 : 0}|${t.due_date || ""}`;
    nextMap.set(t.id, sig);
    if (prevMap && prevMap.size >= 0) {
      const oldSig = prevMap.get(t.id);
      if (oldSig === undefined) {
        changes.push({ kind: "new", task: t });
      } else if (oldSig !== sig) {
        changes.push({ kind: "updated", task: t });
      }
    }
  }
  return { nextMap, changes };
}

export function subscribeVikunjaRealtime({
  baseUrl,
  onEvent,
  onStatusChange,
  onFallbackTick,
}) {
  const base = (baseUrl || DEFAULT_URL).replace(/\/+$/, "");
  let es = null;
  let pollTimer = null;
  let retryTimer = null;
  let closed = false;

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    onStatusChange?.("polling");
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        if (!closed) onFallbackTick?.();
      }, POLL_INTERVAL_MS);
    }
  };

  const connectSse = () => {
    if (closed) return;
    if (typeof EventSource === "undefined") {
      startPolling();
      return;
    }

    try {
      es = new EventSource(`${base}/realtime/events`);
      onStatusChange?.("connecting");

      es.onopen = () => {
        if (closed) return;
        stopPolling();
        onStatusChange?.("live");
      };

      const handleMessage = (evt) => {
        if (closed) return;
        const parsed = extractTaskFromSsePayload(evt.data);
        if (parsed) {
          onEvent?.(parsed, evt.type);
        } else {
          onFallbackTick?.();
        }
      };

      es.onmessage = handleMessage;
      ["task.created", "task.updated", "task.deleted", "task.assigned", "task.comment.created", "task", "vikunja"].forEach((ev) => {
        es.addEventListener(ev, handleMessage);
      });

      es.onerror = () => {
        if (closed) return;
        try {
          es.close();
        } catch {}
        es = null;
        startPolling();
        if (!retryTimer) {
          retryTimer = setTimeout(() => {
            retryTimer = null;
            connectSse();
          }, SSE_RETRY_MS);
        }
      };
    } catch {
      startPolling();
    }
  };

  connectSse();

  return () => {
    closed = true;
    stopPolling();
    if (retryTimer) clearTimeout(retryTimer);
    if (es) {
      try {
        es.close();
      } catch {}
    }
  };
}

export default function VikunjaTasks({
  accentColor = "#1967d2",
  textColor = "#0f172a",
  isLight = true,
}) {
  const [url] = useState(() => localStorage.getItem("vikunja_url") || DEFAULT_URL);
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("akkarya_custom_user") || "null");
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem("vikunja_token") || "");
  const [showLoginForm, setShowLoginForm] = useState(() => !localStorage.getItem("vikunja_token"));
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [projects, setProjects] = useState([]);
  const [teams, setTeams] = useState([]);
  const [allLabels, setAllLabels] = useState([]);
  const [tasks, setTasks] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedFilter, setSelectedFilter] = useState("all"); // "all", project id, or "teams"
  const [filterOnlyMine, setFilterOnlyMine] = useState(false);
  const [filterMemberUsername, setFilterMemberUsername] = useState(null);

  // Task Detail & Edit View State
  const [selectedTask, setSelectedTask] = useState(null);
  const [taskComments, setTaskComments] = useState([]);
  const [newComment, setNewComment] = useState("");
  const [detailSaving, setDetailSaving] = useState(false);

  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [connectionMode, setConnectionMode] = useState("connecting");
  const [pingMs, setPingMs] = useState(null);
  const [liveToast, setLiveToast] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem("vikunja_sound_enabled") !== "false");
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState(() => localStorage.getItem("vikunja_browser_notif") === "true");

  // Inline Quick Add State
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskProjectId, setNewTaskProjectId] = useState(7);

  const taskSnapshotRef = useRef(null);
  const toastTimerRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);
  const browserNotifRef = useRef(browserNotifEnabled);
  soundEnabledRef.current = soundEnabled;
  browserNotifRef.current = browserNotifEnabled;

  const userDisplay = useMemo(() => {
    const name = currentUser?.name || currentUser?.username || "User";
    const username = currentUser?.username || "";
    const avatar = (name[0] || "U").toUpperCase();
    return { name, username, avatar, isAdmin: Boolean(currentUser?.is_admin) };
  }, [currentUser]);

  // Color & Style tokens
  const surfaceBg = isLight ? "rgba(15, 23, 42, 0.04)" : "rgba(255, 255, 255, 0.06)";
  const cardBg = isLight ? "#ffffff" : "rgba(30, 41, 59, 0.72)";
  const inputBg = isLight ? "#f8fafc" : "rgba(255, 255, 255, 0.08)";
  const borderCol = isLight ? "rgba(15, 23, 42, 0.12)" : "rgba(255, 255, 255, 0.14)";
  const mutedText = isLight ? "rgba(15, 23, 42, 0.6)" : "rgba(255, 255, 255, 0.6)";
  const errorColor = isLight ? "#dc2626" : "#f87171";

  const emitTaskNotification = useCallback((kind, task) => {
    if (!task) return;
    const label = kind === "new" ? "Tugas Baru" : "Tugas Diperbarui";
    setLiveToast({ id: `${task.id}-${Date.now()}`, label, title: task.title || "Untitled task" });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setLiveToast(null), 5000);

    if (soundEnabledRef.current) playTaskChime();
    if (browserNotifRef.current) {
      showBrowserTaskNotification(`AKKarya: ${label}`, task.title || "Ada pembaruan tugas");
    }

    window.dispatchEvent(
      new CustomEvent("vikunja-task-alert", {
        detail: { kind, label, task },
      })
    );
  }, []);

  // Broadcast active task count to Island standby badge
  useEffect(() => {
    const activeCount = tasks.filter((t) => !t.done).length;
    window.dispatchEvent(
      new CustomEvent("akkarya-task-count", {
        detail: { count: token ? activeCount : 0 },
      })
    );
  }, [tasks, token]);

  // Master fetch: loads user, projects, teams, labels, and tasks across all projects
  const fetchAllData = useCallback(async ({ silent = false, overrideToken = null } = {}) => {
    const activeTok = overrideToken || token;
    if (!activeTok) {
      setShowLoginForm(true);
      return;
    }
    if (!silent) setLoading(true);
    setError(null);

    const base = url.replace(/\/+$/, "");
    const headers = { Authorization: `Bearer ${activeTok}` };

    try {
      const t0 = performance.now();
      const [userRes, projRes, teamRes, labelRes] = await Promise.all([
        fetch(`${base}/api/v1/user`, { headers }),
        fetch(`${base}/api/v1/projects`, { headers }),
        fetch(`${base}/api/v1/teams`, { headers }),
        fetch(`${base}/api/v1/labels`, { headers }),
      ]);
      setPingMs(Math.max(1, Math.round(performance.now() - t0)));

      if (projRes.status === 401) {
        // Token expired / invalid
        handleLogout();
        return;
      }

      if (userRes.ok) {
        const uData = await userRes.json();
        setCurrentUser(uData);
        localStorage.setItem("akkarya_custom_user", JSON.stringify(uData));
      }

      let fetchedProjects = [];
      if (projRes.ok) {
        fetchedProjects = await projRes.json();
        if (Array.isArray(fetchedProjects)) {
          setProjects(fetchedProjects);
        }
      }

      if (teamRes.ok) {
        const fetchedTeams = await teamRes.json();
        if (Array.isArray(fetchedTeams)) {
          setTeams(fetchedTeams);
        }
      }

      if (labelRes.ok) {
        const fetchedLabels = await labelRes.json();
        if (Array.isArray(fetchedLabels)) {
          setAllLabels(fetchedLabels);
        }
      }

      const taskPromises = fetchedProjects.map(async (p) => {
        try {
          const tRes = await fetch(`${base}/api/v1/projects/${p.id}/tasks`, { headers });
          if (!tRes.ok) return [];
          const projectTasks = await tRes.json();
          if (Array.isArray(projectTasks)) {
            return projectTasks.map((t) => ({
              ...t,
              project_id: p.id,
              project_title: p.title,
            }));
          }
          return [];
        } catch {
          return [];
        }
      });

      const taskArrays = await Promise.all(taskPromises);
      const allTasks = taskArrays.flat();

      if (taskSnapshotRef.current !== null) {
        const { nextMap, changes } = diffTasksSnapshot(taskSnapshotRef.current, allTasks);
        taskSnapshotRef.current = nextMap;
        if (changes.length > 0) {
          emitTaskNotification(changes[0].kind, changes[0].task);
        }
      } else {
        const { nextMap } = diffTasksSnapshot(null, allTasks);
        taskSnapshotRef.current = nextMap;
      }

      setTasks(allTasks);

      // Keep selectedTask synced if open
      setSelectedTask((prev) => {
        if (!prev) return null;
        return allTasks.find((t) => t.id === prev.id) || prev;
      });
    } catch (err) {
      setError(err.message || "Gagal memuat data AKKarya");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [url, token, emitTaskNotification]);

  // Manual username/password login
  const handleManualLogin = async (e) => {
    e?.preventDefault();
    const u = loginUsername.trim();
    const p = loginPassword;
    if (!u || !p) {
      setLoginError("Username dan password wajib diisi");
      return;
    }
    try {
      setLoading(true);
      setLoginError("");
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/v1/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u, password: p }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || "Username atau password salah");
      }
      const data = await res.json();
      if (data.token) {
        let finalToken = data.token;
        try {
          const jwtHeaders = { Authorization: `Bearer ${data.token}`, "Content-Type": "application/json" };
          // Fetch & cache user info while we have the JWT
          const uRes = await fetch(`${base}/api/v1/user`, { headers: jwtHeaders });
          if (uRes.ok) {
            const uData = await uRes.json();
            setCurrentUser(uData);
            localStorage.setItem("akkarya_custom_user", JSON.stringify(uData));
          }
          // Mint a long-lived persistent API token (expires 2030) so session never logs out after 10 mins
          const rRes = await fetch(`${base}/api/v1/routes`, { headers: jwtHeaders });
          if (rRes.ok) {
            const routes = await rRes.json();
            const perms = {};
            for (const [k, v] of Object.entries(routes)) {
              perms[k] = Object.keys(v);
            }
            const tRes = await fetch(`${base}/api/v1/tokens`, {
              method: "PUT",
              headers: jwtHeaders,
              body: JSON.stringify({
                title: `AKKarya Notch (${new Date().toISOString().slice(0, 10)})`,
                expires_at: "2030-01-01T00:00:00Z",
                permissions: perms,
              }),
            });
            if (tRes.ok) {
              const tData = await tRes.json();
              if (tData?.token) {
                finalToken = tData.token;
              }
            }
          }
        } catch {}

        setToken(finalToken);
        localStorage.setItem("vikunja_token", finalToken);
        setShowLoginForm(false);
        setLoginPassword("");
        await fetchAllData({ overrideToken: finalToken });
      }
    } catch (err) {
      setLoginError(err.message || "Gagal masuk ke AKKarya");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    setToken("");
    setCurrentUser(null);
    setTasks([]);
    setProjects([]);
    setSelectedTask(null);
    localStorage.removeItem("vikunja_token");
    localStorage.removeItem("akkarya_custom_user");
    setShowProfileMenu(false);
    setShowLoginForm(true);
  };

  // Initial data fetch if authenticated
  useEffect(() => {
    if (token) {
      fetchAllData();
    } else {
      setShowLoginForm(true);
    }
  }, []);

  // SSE subscription & Realtime Sync
  useEffect(() => {
    if (!token) return;
    const cleanup = subscribeVikunjaRealtime({
      baseUrl: url,
      onStatusChange: setConnectionMode,
      onEvent: (parsed, eventType) => {
        if (parsed?.task && (eventType?.includes("created") || parsed.eventName?.includes("created"))) {
          emitTaskNotification("new", parsed.task);
        }
        fetchAllData({ silent: true });
      },
      onFallbackTick: () => fetchAllData({ silent: true }),
    });
    return () => {
      cleanup();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [url, token, fetchAllData, emitTaskNotification]);

  // Open Task Detail & load comments
  const openTaskDetail = async (task) => {
    setSelectedTask(task);
    setTaskComments([]);
    setNewComment("");
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/v1/tasks/${task.id}/comments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setTaskComments(data);
      }
    } catch {}
  };

  // Toggle Task Completion (Done / Undone)
  const toggleDone = async (task, e) => {
    e?.stopPropagation();
    try {
      const nextDone = !task.done;
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, done: nextDone } : t)));
      if (selectedTask?.id === task.id) {
        setSelectedTask((prev) => ({ ...prev, done: nextDone }));
      }
      const base = url.replace(/\/+$/, "");
      await fetch(`${base}/api/v1/tasks/${task.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ done: nextDone }),
      });
    } catch {
      fetchAllData({ silent: true });
    }
  };

  // Toggle Assignee on Task Detail
  const toggleAssignee = async (memberId) => {
    if (!selectedTask || detailSaving) return;
    setDetailSaving(true);
    const base = url.replace(/\/+$/, "");
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const isAssigned = selectedTask.assignees?.some((a) => a.id === memberId);

    try {
      if (isAssigned) {
        await fetch(`${base}/api/v1/tasks/${selectedTask.id}/assignees/${memberId}`, {
          method: "DELETE",
          headers,
        });
      } else {
        await fetch(`${base}/api/v1/tasks/${selectedTask.id}/assignees`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ user_id: memberId }),
        });
      }
      await fetchAllData({ silent: true });
    } finally {
      setDetailSaving(false);
    }
  };

  // Toggle Label on Task Detail
  const toggleLabel = async (labelId) => {
    if (!selectedTask || detailSaving) return;
    setDetailSaving(true);
    const base = url.replace(/\/+$/, "");
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const hasLabel = selectedTask.labels?.some((l) => l.id === labelId);

    try {
      if (hasLabel) {
        await fetch(`${base}/api/v1/tasks/${selectedTask.id}/labels/${labelId}`, {
          method: "DELETE",
          headers,
        });
      } else {
        await fetch(`${base}/api/v1/tasks/${selectedTask.id}/labels`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ label_id: labelId }),
        });
      }
      await fetchAllData({ silent: true });
    } finally {
      setDetailSaving(false);
    }
  };

  // Update Due Date on Task Detail
  const updateDueDate = async (dateValue) => {
    if (!selectedTask || detailSaving) return;
    setDetailSaving(true);
    const base = url.replace(/\/+$/, "");
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const iso = dateValue ? `${dateValue}T17:00:00Z` : null;

    try {
      await fetch(`${base}/api/v1/tasks/${selectedTask.id}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ due_date: iso }),
      });
      await fetchAllData({ silent: true });
    } finally {
      setDetailSaving(false);
    }
  };

  // Post Comment on Task Detail
  const handleAddComment = async (e) => {
    e?.preventDefault();
    const text = newComment.trim();
    if (!text || !selectedTask || detailSaving) return;
    setDetailSaving(true);
    const base = url.replace(/\/+$/, "");
    try {
      const res = await fetch(`${base}/api/v1/tasks/${selectedTask.id}/comments`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ comment: text }),
      });
      if (res.ok) {
        const created = await res.json();
        setTaskComments((prev) => [...prev, created]);
        setNewComment("");
      }
    } finally {
      setDetailSaving(false);
    }
  };

  // Create New Task inside active project
  const handleCreateTask = async (e) => {
    e?.preventDefault();
    const title = newTaskTitle.trim();
    if (!title || !token) return;
    try {
      setLoading(true);
      const base = url.replace(/\/+$/, "");
      const targetProjId = newTaskProjectId || (projects[0]?.id ?? 7);
      const res = await fetch(`${base}/api/v1/projects/${targetProjId}/tasks`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: `Dibuat via AKKarya Notch oleh ${userDisplay.name}`,
        }),
      });
      if (res.ok) {
        setNewTaskTitle("");
        setIsAddingTask(false);
        playTaskChime();
        await fetchAllData({ silent: true });
      }
    } catch (err) {
      setError(err.message || "Gagal membuat tugas baru");
    } finally {
      setLoading(false);
    }
  };

  const openWebDashboard = () => {
    if (window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(url);
    } else {
      window.open(url, "_blank");
    }
  };

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem("vikunja_sound_enabled", next ? "true" : "false");
      return next;
    });
  };

  const toggleBrowserNotif = async () => {
    const next = !browserNotifEnabled;
    if (next && typeof Notification !== "undefined" && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {}
    }
    setBrowserNotifEnabled(next);
    localStorage.setItem("vikunja_browser_notif", next ? "true" : "false");
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (selectedFilter !== "all" && selectedFilter !== "teams") {
        if (t.project_id !== Number(selectedFilter)) return false;
      }
      if (filterOnlyMine) {
        const isMine = t.assignees?.some(
          (a) => a.username?.toLowerCase() === userDisplay.username.toLowerCase()
        );
        if (!isMine) return false;
      }
      if (filterMemberUsername) {
        const hasMember = t.assignees?.some(
          (a) => a.username?.toLowerCase() === filterMemberUsername.toLowerCase()
        );
        if (!hasMember) return false;
      }
      return true;
    });
  }, [tasks, selectedFilter, filterOnlyMine, filterMemberUsername, userDisplay]);

  const getProjectMeta = (id, title) => {
    const lower = (title || "").toLowerCase();
    if (lower.includes("it")) return { icon: "💻", name: "Tim IT", color: "#2563eb", bg: "rgba(37, 99, 235, 0.12)" };
    if (lower.includes("studio")) return { icon: "🎨", name: "AKStudio", color: "#ec4899", bg: "rgba(236, 72, 153, 0.12)" };
    if (lower.includes("ai") || lower.includes("muse")) return { icon: "🤖", name: "AI Ops", color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.12)" };
    return { icon: "📁", name: title || "Project", color: "#64748b", bg: "rgba(100, 116, 139, 0.12)" };
  };

  const getLabelStyle = (lblTitle) => {
    const lower = (lblTitle || "").toLowerCase();
    if (lower.includes("urgent")) return { bg: "rgba(239, 68, 68, 0.14)", color: "#ef4444", icon: "🚨" };
    if (lower.includes("development") || lower.includes("dev")) return { bg: "rgba(37, 99, 235, 0.14)", color: "#2563eb", icon: "🛠" };
    if (lower.includes("konten")) return { bg: "rgba(16, 185, 129, 0.14)", color: "#10b981", icon: "🎬" };
    if (lower.includes("ai")) return { bg: "rgba(139, 92, 246, 0.14)", color: "#8b5cf6", icon: "🤖" };
    if (lower.includes("review")) return { bg: "rgba(6, 182, 212, 0.14)", color: "#06b6d4", icon: "👀" };
    return { bg: "rgba(100, 116, 139, 0.14)", color: "#64748b", icon: "🏷" };
  };

  const formatDueDate = (due) => {
    if (!due || due.startsWith("0001")) return null;
    try {
      const d = new Date(due);
      if (isNaN(d.getTime())) return null;
      return d.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
    } catch {
      return null;
    }
  };

  const toDateInputValue = (due) => {
    if (!due || due.startsWith("0001")) return "";
    return due.slice(0, 10);
  };

  return (
    <div
      style={{
        padding: "8px 12px",
        color: textColor,
        fontSize: 12,
        height: "100%",
        width: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        userSelect: "none",
        position: "relative",
      }}
    >
      {/* Top Header Bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: 700, fontSize: 13, letterSpacing: "-0.01em" }}>
            <span style={{ color: accentColor }}>AKKarya</span>
            <span style={{ opacity: 0.85, fontWeight: 500 }}>Project Hub</span>
          </div>

          {token && (
            <span
              title={pingMs !== null ? `Latensi server: ${pingMs} ms` : "Mengukur koneksi server..."}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 9.5,
                fontWeight: 600,
                padding: "1.5px 6px",
                borderRadius: 999,
                background: pingMs === null || pingMs < 250
                  ? "rgba(34, 197, 94, 0.14)"
                  : pingMs < 600
                    ? "rgba(245, 158, 11, 0.14)"
                    : "rgba(239, 68, 68, 0.14)",
                color: pingMs === null || pingMs < 250
                  ? "#16a34a"
                  : pingMs < 600
                    ? "#d97706"
                    : "#dc2626",
              }}
            >
              {connectionMode === "live" || (pingMs !== null && pingMs < 600) ? <Wifi size={10} /> : <WifiOff size={10} />}
              <span>{pingMs !== null ? `${pingMs}ms` : "..."}</span>
            </span>
          )}

          {/* Logged-in User Pill */}
          {token && (
            <div style={{ position: "relative" }}>
              <button
                onClick={() => setShowProfileMenu((prev) => !prev)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "2px 7px",
                  borderRadius: 999,
                  border: `1px solid ${borderCol}`,
                  background: surfaceBg,
                  color: textColor,
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <span
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: "50%",
                    background: accentColor,
                    color: "#fff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 9,
                    fontWeight: 700,
                  }}
                >
                  {userDisplay.avatar}
                </span>
                <span>{userDisplay.name}</span>
                <ChevronDown size={11} style={{ opacity: 0.6 }} />
              </button>

              {showProfileMenu && (
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 4px)",
                    left: 0,
                    zIndex: 100,
                    background: isLight ? "#ffffff" : "#1e293b",
                    border: `1px solid ${borderCol}`,
                    borderRadius: 8,
                    padding: 6,
                    boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
                    minWidth: 165,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ padding: "2px 6px", fontSize: 10, opacity: 0.65 }}>
                    Login sebagai <b>@{userDisplay.username}</b>
                  </div>
                  <div style={{ borderTop: `1px solid ${borderCol}` }} />
                  <button
                    onClick={handleLogout}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "5px 8px",
                      borderRadius: 6,
                      border: "none",
                      background: "transparent",
                      color: errorColor,
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 600,
                      width: "100%",
                      textAlign: "left",
                    }}
                  >
                    <LogOut size={12} />
                    <span>Keluar / Ganti Akun</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Action Icons & Web Launcher */}
        <div style={{ display: "flex", gap: 5, alignItems: "center", flexShrink: 0 }}>
          <button
            onClick={toggleSound}
            title={soundEnabled ? "Matikan suara notifikasi" : "Aktifkan suara notifikasi"}
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: soundEnabled ? 0.85 : 0.4, padding: 3, display: "flex" }}
          >
            {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>

          <button
            onClick={toggleBrowserNotif}
            title={browserNotifEnabled ? "Matikan notifikasi sistem" : "Aktifkan notifikasi sistem"}
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: browserNotifEnabled ? 0.85 : 0.4, padding: 3, display: "flex" }}
          >
            {browserNotifEnabled ? <Bell size={13} /> : <BellOff size={13} />}
          </button>

          {token && (
            <button
              onClick={() => fetchAllData()}
              title="Muat ulang data"
              style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: 0.8, padding: 3, display: "flex" }}
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </button>
          )}

          <button
            onClick={openWebDashboard}
            title="Buka Kanban & Dashboard Penuh di Web Browser"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "3px 8px",
              borderRadius: 6,
              background: accentColor,
              color: "#ffffff",
              border: "none",
              fontSize: 10.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <ExternalLink size={11} />
            <span>Web App</span>
          </button>
        </div>
      </div>

      {/* Realtime Alert Toast */}
      {liveToast && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            padding: "3px 8px",
            borderRadius: 6,
            background: "rgba(25, 103, 210, 0.15)",
            border: "1px solid rgba(25, 103, 210, 0.35)",
            fontSize: 10.5,
            fontWeight: 600,
            color: accentColor,
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            ✨ {liveToast.label}: {liveToast.title}
          </span>
          <button
            onClick={() => setLiveToast(null)}
            style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", fontSize: 10, padding: 0 }}
          >
            ✕
          </button>
        </div>
      )}

      {(!token || showLoginForm) ? (
        /* Clean Standard Login Screen (No Hardcoded Passwords) */
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 8,
            padding: "4px 6px",
          }}
        >
          <form
            onSubmit={handleManualLogin}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              background: cardBg,
              border: `1px solid ${borderCol}`,
              borderRadius: 10,
              padding: "12px 14px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 12.5 }}>Masuk ke AKKarya Project</div>
                <div style={{ fontSize: 10, color: mutedText }}>Gunakan akun terdaftar Anda dari aplikasi web</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const regUrl = `${url.replace(/\/+$/, "")}/register`;
                  window.electronAPI?.openExternal ? window.electronAPI.openExternal(regUrl) : window.open(regUrl, "_blank");
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: accentColor,
                  fontSize: 10.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                Daftar Akun Baru ↗
              </button>
            </div>

            {loginError && (
              <div style={{ fontSize: 10.5, color: errorColor, fontWeight: 600 }}>
                ⚠️ {loginError}
              </div>
            )}

            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                placeholder="Username atau Email..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "6px 9px",
                  borderRadius: 6,
                  border: `1px solid ${borderCol}`,
                  background: inputBg,
                  color: textColor,
                  fontSize: 11.5,
                  outline: "none",
                }}
              />
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Password..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "6px 9px",
                  borderRadius: 6,
                  border: `1px solid ${borderCol}`,
                  background: inputBg,
                  color: textColor,
                  fontSize: 11.5,
                  outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 14px",
                  borderRadius: 6,
                  border: "none",
                  background: accentColor,
                  color: "#ffffff",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: loading ? "wait" : "pointer",
                  opacity: loading ? 0.75 : 1,
                  flexShrink: 0,
                }}
              >
                {loading && <RefreshCw size={11} className="animate-spin" />}
                <span>{loading ? "Memproses..." : "Masuk"}</span>
              </button>
            </div>
          </form>
        </div>
      ) : selectedTask ? (
        /* ================= TASK DETAIL & EDIT VIEW ================= */
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            gap: 6,
            background: cardBg,
            border: `1px solid ${borderCol}`,
            borderRadius: 9,
            padding: "8px 10px",
            overflowY: "auto",
          }}
        >
          {/* Detail Header */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <button
              onClick={() => setSelectedTask(null)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                padding: "2px 7px",
                borderRadius: 6,
                border: `1px solid ${borderCol}`,
                background: surfaceBg,
                color: textColor,
                fontSize: 10.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <ChevronLeft size={12} />
              <span>Kembali</span>
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
              <button
                onClick={(e) => toggleDone(selectedTask, e)}
                style={{
                  width: 17,
                  height: 17,
                  borderRadius: 4,
                  border: `1.5px solid ${selectedTask.done ? "#16a34a" : accentColor}`,
                  background: selectedTask.done ? "#16a34a" : "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                  padding: 0,
                }}
              >
                {selectedTask.done && <Check size={11} color="#ffffff" strokeWidth={3} />}
              </button>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: 12.5,
                  textDecoration: selectedTask.done ? "line-through" : "none",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {selectedTask.title}
              </span>
            </div>

            {detailSaving && (
              <span style={{ fontSize: 9.5, color: accentColor, fontWeight: 600 }}>Menyimpan...</span>
            )}
          </div>

          {/* PIC / Assignees & Deadline Row */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", paddingTop: 2 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", flex: 1 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>PIC:</span>
              {(teams[0]?.members || []).map((m) => {
                const isAssigned = selectedTask.assignees?.some((a) => a.id === m.id);
                return (
                  <button
                    key={m.id}
                    onClick={() => toggleAssignee(m.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      padding: "2px 7px",
                      borderRadius: 999,
                      border: `1px solid ${isAssigned ? accentColor : borderCol}`,
                      background: isAssigned ? "rgba(25, 103, 210, 0.14)" : surfaceBg,
                      color: isAssigned ? accentColor : textColor,
                      fontSize: 10,
                      fontWeight: isAssigned ? 700 : 500,
                      cursor: "pointer",
                    }}
                  >
                    <User size={9.5} />
                    <span>{m.name || m.username}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>Deadline:</span>
              <input
                type="date"
                value={toDateInputValue(selectedTask.due_date)}
                onChange={(e) => updateDueDate(e.target.value)}
                style={{
                  padding: "2px 6px",
                  borderRadius: 5,
                  border: `1px solid ${borderCol}`,
                  background: inputBg,
                  color: textColor,
                  fontSize: 10.5,
                  outline: "none",
                }}
              />
            </div>
          </div>

          {/* Labels Row */}
          {allLabels.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>Label:</span>
              {allLabels.map((lbl) => {
                const hasLbl = selectedTask.labels?.some((l) => l.id === lbl.id);
                const s = getLabelStyle(lbl.title);
                return (
                  <button
                    key={lbl.id}
                    onClick={() => toggleLabel(lbl.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      padding: "2px 7px",
                      borderRadius: 5,
                      border: `1px solid ${hasLbl ? s.color : borderCol}`,
                      background: hasLbl ? s.bg : surfaceBg,
                      color: hasLbl ? s.color : mutedText,
                      fontSize: 10,
                      fontWeight: hasLbl ? 700 : 500,
                      cursor: "pointer",
                    }}
                  >
                    <span>{s.icon}</span>
                    <span>{lbl.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Comments Section */}
          <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minHeight: 0, borderTop: `1px solid ${borderCol}`, paddingTop: 5 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, fontWeight: 700, color: mutedText }}>
              <MessageSquare size={10} />
              <span>Komentar ({taskComments.length})</span>
            </div>

            <div style={{ flex: 1, minHeight: 36, maxHeight: 75, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
              {taskComments.length === 0 ? (
                <span style={{ fontSize: 10, color: mutedText, fontStyle: "italic" }}>Belum ada komentar.</span>
              ) : (
                taskComments.map((c) => (
                  <div key={c.id} style={{ fontSize: 10.5, padding: "3px 6px", borderRadius: 5, background: surfaceBg }}>
                    <b style={{ color: accentColor }}>{c.author?.name || c.author?.username || "Tim"}:</b>{" "}
                    <span>{c.comment}</span>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddComment} style={{ display: "flex", gap: 5 }}>
              <input
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Tulis komentar tugas..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "4px 8px",
                  borderRadius: 6,
                  border: `1px solid ${borderCol}`,
                  background: inputBg,
                  color: textColor,
                  fontSize: 11,
                  outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={!newComment.trim() || detailSaving}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "none",
                  background: accentColor,
                  color: "#ffffff",
                  fontSize: 10.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Send size={10} />
                <span>Kirim</span>
              </button>
            </form>
          </div>
        </div>
      ) : (
        <>
          {/* Project & View Filter Tabs Bar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, overflowX: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
              <button
                onClick={() => { setSelectedFilter("all"); setFilterMemberUsername(null); }}
                style={{
                  padding: "2.5px 8px",
                  borderRadius: 6,
                  border: `1px solid ${selectedFilter === "all" ? accentColor : "transparent"}`,
                  background: selectedFilter === "all" ? (isLight ? "rgba(25, 103, 210, 0.12)" : "rgba(25, 103, 210, 0.25)") : surfaceBg,
                  color: selectedFilter === "all" ? accentColor : textColor,
                  fontWeight: selectedFilter === "all" ? 700 : 500,
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                Semua ({tasks.length})
              </button>

              {projects.map((p) => {
                const meta = getProjectMeta(p.id, p.title);
                const isSel = selectedFilter === p.id;
                const projTaskCount = tasks.filter((t) => t.project_id === p.id).length;
                return (
                  <button
                    key={p.id}
                    onClick={() => { setSelectedFilter(p.id); setFilterMemberUsername(null); }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "2.5px 7px",
                      borderRadius: 6,
                      border: `1px solid ${isSel ? meta.color : "transparent"}`,
                      background: isSel ? meta.bg : surfaceBg,
                      color: isSel ? meta.color : textColor,
                      fontWeight: isSel ? 700 : 500,
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    <span>{meta.icon}</span>
                    <span>{meta.name}</span>
                    <span style={{ opacity: 0.65, fontSize: 10 }}>({projTaskCount})</span>
                  </button>
                );
              })}

              <button
                onClick={() => setSelectedFilter("teams")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2.5px 7px",
                  borderRadius: 6,
                  border: `1px solid ${selectedFilter === "teams" ? accentColor : "transparent"}`,
                  background: selectedFilter === "teams" ? (isLight ? "rgba(25, 103, 210, 0.12)" : "rgba(25, 103, 210, 0.25)") : surfaceBg,
                  color: selectedFilter === "teams" ? accentColor : textColor,
                  fontWeight: selectedFilter === "teams" ? 700 : 500,
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                <Users size={11} />
                <span>Tim ({teams[0]?.members?.length || 0})</span>
              </button>
            </div>

            {selectedFilter !== "teams" && (
              <button
                onClick={() => setFilterOnlyMine((prev) => !prev)}
                title="Hanya tampilkan tugas yang di-assign ke akun saat ini"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 7px",
                  borderRadius: 999,
                  border: `1px solid ${filterOnlyMine ? accentColor : borderCol}`,
                  background: filterOnlyMine ? (isLight ? "rgba(25, 103, 210, 0.14)" : "rgba(25, 103, 210, 0.28)") : "transparent",
                  color: filterOnlyMine ? accentColor : mutedText,
                  fontWeight: 600,
                  fontSize: 10,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <Filter size={10} />
                <span>Tugas Saya</span>
              </button>
            )}
          </div>

          {selectedFilter === "teams" ? (
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ fontSize: 10.5, fontWeight: 600, opacity: 0.6, padding: "2px 2px" }}>
                ANGGOTA TIM — Klik anggota untuk memfilter tugasnya:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                {(teams[0]?.members || []).map((m) => {
                  const assignedCount = tasks.filter((t) =>
                    t.assignees?.some((a) => a.username?.toLowerCase() === m.username?.toLowerCase())
                  ).length;

                  return (
                    <div
                      key={m.username}
                      onClick={() => {
                        setFilterMemberUsername(m.username);
                        setSelectedFilter("all");
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "7px 10px",
                        borderRadius: 8,
                        background: cardBg,
                        border: `1px solid ${borderCol}`,
                        cursor: "pointer",
                      }}
                    >
                      <span
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: "50%",
                          background: accentColor,
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 12,
                          fontWeight: 700,
                          flexShrink: 0,
                        }}
                      >
                        {(m.name || m.username || "U")[0].toUpperCase()}
                      </span>
                      <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                          <span style={{ fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {m.name || m.username}
                          </span>
                          {m.admin && (
                            <span style={{ fontSize: 9, padding: "0 4px", borderRadius: 4, background: "rgba(245, 158, 11, 0.2)", color: "#d97706", fontWeight: 700 }}>
                              Admin
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: 10, opacity: 0.65 }}>
                          @{m.username} • <b>{assignedCount}</b> tugas aktif
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 5, flex: 1, minHeight: 0 }}>
              {/* Quick Inline Add Task Bar */}
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                {isAddingTask ? (
                  <form onSubmit={handleCreateTask} style={{ display: "flex", gap: 5, flex: 1, minWidth: 0 }}>
                    <input
                      type="text"
                      autoFocus
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="Ketik judul tugas baru lalu tekan Enter..."
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: "4px 8px",
                        borderRadius: 6,
                        border: `1px solid ${accentColor}`,
                        background: inputBg,
                        color: textColor,
                        fontSize: 11.5,
                        outline: "none",
                      }}
                    />
                    <select
                      value={newTaskProjectId}
                      onChange={(e) => setNewTaskProjectId(Number(e.target.value))}
                      style={{
                        padding: "4px 6px",
                        borderRadius: 6,
                        border: `1px solid ${borderCol}`,
                        background: inputBg,
                        color: textColor,
                        fontSize: 11,
                        outline: "none",
                      }}
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      style={{
                        padding: "4px 10px",
                        borderRadius: 6,
                        border: "none",
                        background: accentColor,
                        color: "#ffffff",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingTask(false)}
                      style={{
                        padding: "4px 8px",
                        borderRadius: 6,
                        border: `1px solid ${borderCol}`,
                        background: "transparent",
                        color: textColor,
                        fontSize: 11,
                        cursor: "pointer",
                      }}
                    >
                      Batal
                    </button>
                  </form>
                ) : (
                  <button
                    onClick={() => setIsAddingTask(true)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "3.5px 8px",
                      borderRadius: 6,
                      border: `1px dashed ${borderCol}`,
                      background: surfaceBg,
                      color: mutedText,
                      fontSize: 11,
                      cursor: "pointer",
                      width: "100%",
                    }}
                  >
                    <Plus size={12} color={accentColor} />
                    <span>Tambah tugas baru...</span>
                  </button>
                )}
              </div>

              {filterMemberUsername && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "2px 8px",
                    borderRadius: 5,
                    background: "rgba(37, 99, 235, 0.1)",
                    color: "#2563eb",
                    fontSize: 10.5,
                    fontWeight: 600,
                  }}
                >
                  <span>Memfilter tugas: @{filterMemberUsername}</span>
                  <button
                    onClick={() => setFilterMemberUsername(null)}
                    style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", fontSize: 10 }}
                  >
                    Hapus filter ✕
                  </button>
                </div>
              )}

              {filteredTasks.length === 0 ? (
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexDirection: "column",
                    gap: 4,
                    color: mutedText,
                    fontSize: 11.5,
                  }}
                >
                  <span>Tidak ada tugas aktif di filter ini.</span>
                  <span style={{ fontSize: 10, opacity: 0.7 }}>Klik "+ Tambah tugas baru" untuk mulai mencatat.</span>
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4.5,
                    overflowY: "auto",
                    flex: 1,
                    minHeight: 0,
                    paddingRight: 2,
                  }}
                >
                  {filteredTasks.map((t) => {
                    const meta = getProjectMeta(t.project_id, t.project_title);
                    const dueDateStr = formatDueDate(t.due_date);

                    return (
                      <div
                        key={t.id}
                        onClick={() => openTaskDetail(t)}
                        title="Klik untuk edit PIC, Deadline, Label & Komentar"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 7,
                          padding: "6px 8px",
                          borderRadius: 7,
                          background: cardBg,
                          border: `1px solid ${borderCol}`,
                          minWidth: 0,
                          opacity: t.done ? 0.55 : 1,
                          cursor: "pointer",
                          transition: "all 0.12s ease",
                        }}
                      >
                        <button
                          onClick={(e) => toggleDone(t, e)}
                          title={t.done ? "Tandai belum selesai" : "Tandai selesai"}
                          style={{
                            width: 17,
                            height: 17,
                            borderRadius: 4,
                            border: `1.5px solid ${t.done ? "#16a34a" : accentColor}`,
                            background: t.done ? "#16a34a" : "transparent",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            flexShrink: 0,
                            padding: 0,
                          }}
                        >
                          {t.done && <Check size={11} color="#ffffff" strokeWidth={3} />}
                        </button>

                        <span
                          style={{
                            fontWeight: 500,
                            fontSize: 11.5,
                            textDecoration: t.done ? "line-through" : "none",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            flex: 1,
                            minWidth: 0,
                          }}
                        >
                          {t.title}
                        </span>

                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            fontSize: 9.5,
                            fontWeight: 600,
                            padding: "1px 5px",
                            borderRadius: 4,
                            background: meta.bg,
                            color: meta.color,
                            flexShrink: 0,
                          }}
                        >
                          <span>{meta.icon}</span>
                          <span>{meta.name}</span>
                        </span>

                        {t.labels && t.labels.length > 0 && (
                          <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                            {t.labels.slice(0, 2).map((lbl) => {
                              const s = getLabelStyle(lbl.title);
                              return (
                                <span
                                  key={lbl.id}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 2,
                                    fontSize: 9,
                                    fontWeight: 600,
                                    padding: "1px 4.5px",
                                    borderRadius: 4,
                                    background: s.bg,
                                    color: s.color,
                                  }}
                                >
                                  <span>{s.icon}</span>
                                  <span>{lbl.title}</span>
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {t.assignees && t.assignees.length > 0 ? (
                          <span
                            title={`Ditugaskan ke: ${t.assignees.map((a) => a.name || a.username).join(", ")}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 3,
                              fontSize: 9.5,
                              fontWeight: 600,
                              padding: "1px 5px",
                              borderRadius: 999,
                              background: surfaceBg,
                              color: textColor,
                              flexShrink: 0,
                            }}
                          >
                            <User size={10} color={accentColor} />
                            <span>{t.assignees[0].name || t.assignees[0].username}</span>
                          </span>
                        ) : (
                          <span style={{ fontSize: 9, opacity: 0.45, padding: "1px 4px", flexShrink: 0 }}>
                            Unassigned
                          </span>
                        )}

                        {dueDateStr && (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 2.5,
                              fontSize: 9,
                              fontWeight: 500,
                              color: mutedText,
                              flexShrink: 0,
                            }}
                          >
                            <Calendar size={9.5} />
                            <span>{dueDateStr}</span>
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
