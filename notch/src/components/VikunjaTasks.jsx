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
  ChevronDown,
  ChevronLeft,
  Filter,
  MessageSquare,
  Send,
  LogOut,
  Trash2,
  Search,
  Edit3,
  Tag,
  LayoutGrid,
  List,
  ImagePlus,
  UserPlus,
  Monitor,
  Palette,
  Bot,
  FolderKanban,
  Radar,
  Briefcase,
  Home,
  Clock,
  Play,
  Square,
  History,
} from "lucide-react";

export const DEFAULT_URL = "https://pm.akkarya.com";
const POLL_INTERVAL_MS = 15000;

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
  } catch {}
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
  } catch {}
}

export function diffTasksSnapshot(prevMap, nextTasks) {
  const changes = [];
  const nextMap = new Map();
  for (const t of nextTasks) {
    if (!t || t.id == null) continue;
    const sig = `${t.title || ""}|${t.status || ""}|${t.dueDate || ""}|${t.userId || ""}`;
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

export function subscribeVikunjaRealtime({ onFallbackTick }) {
  const timer = setInterval(() => {
    onFallbackTick?.();
  }, POLL_INTERVAL_MS);
  return () => clearInterval(timer);
}

function AuthImage({ src, alt, token, borderCol, onPreview }) {
  const [blobUrl, setBlobUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objUrl = "";
    const load = async () => {
      try {
        setFailed(false);
        const isAsset = /\/api\/asset\//.test(src);
        if (!isAsset) {
          if (active) setBlobUrl(src);
          return;
        }
        const res = await fetch(src, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error("fetch failed");
        const blob = await res.blob();
        objUrl = URL.createObjectURL(blob);
        if (active) setBlobUrl(objUrl);
      } catch {
        if (active) setFailed(true);
      }
    };
    load();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [src, token]);

  if (failed) {
    return (
      <span style={{ fontSize: 10, opacity: 0.65, fontStyle: "italic" }}>
        Gagal memuat gambar ({alt || "Lampiran"})
      </span>
    );
  }
  if (!blobUrl) {
    return (
      <span style={{ fontSize: 10, opacity: 0.55 }}>Memuat gambar...</span>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPreview?.({ src: blobUrl, alt: alt || "Lampiran" });
      }}
      title="Klik untuk memperbesar gambar"
      style={{
        display: "inline-block",
        marginTop: 4,
        padding: 0,
        border: "none",
        background: "transparent",
        cursor: "zoom-in",
        textAlign: "left",
      }}
    >
      <img
        src={blobUrl}
        alt={alt || "Lampiran"}
        style={{ maxWidth: "100%", maxHeight: 160, borderRadius: 6, border: `1px solid ${borderCol}`, objectFit: "contain", display: "block" }}
      />
    </button>
  );
}

export default function VikunjaTasks({
  accentColor = "#1967d2",
  textColor = "#0f172a",
  isLight = true,
}) {
  const [url] = useState(() => {
    const saved = localStorage.getItem("akkarya_url");
    if (!saved || saved.includes("sir-l.web.id")) {
      localStorage.setItem("akkarya_url", DEFAULT_URL);
      return DEFAULT_URL;
    }
    return saved;
  });
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("akkarya_user") || "null");
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem("akkarya_token") || "");
  const [showLoginForm, setShowLoginForm] = useState(() => !localStorage.getItem("akkarya_token"));
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [workspace, setWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);

  const [loading, setLoading] = useState(false);
  const [pingMs, setPingMs] = useState(null);
  const [selectedFilter, setSelectedFilter] = useState("all"); // "all", project id, or "teams"
  const [filterOnlyMine, setFilterOnlyMine] = useState(false);
  const [filterMemberId, setFilterMemberId] = useState(null);

  // Task Detail & Edit View State
  const [selectedTask, setSelectedTask] = useState(null);
  const [taskComments, setTaskComments] = useState([]);
  const [taskActivities, setTaskActivities] = useState([]);
  const [taskTimeEntries, setTaskTimeEntries] = useState([]);
  const [detailBottomTab, setDetailBottomTab] = useState("comments");
  const [timerNow, setTimerNow] = useState(() => Date.now());
  const [newComment, setNewComment] = useState("");
  const [detailSaving, setDetailSaving] = useState(false);
  const [workspaceLabels, setWorkspaceLabels] = useState([]);
  const [taskLabels, setTaskLabels] = useState([]);
  const [showLabelPicker, setShowLabelPicker] = useState(false);
  const [isEditingDesc, setIsEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState("list"); // "home" | "list" | "kanban" | "calendar"
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragOverCol, setDragOverCol] = useState(null);
  const [isAddingProject, setIsAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");
  const [inviteMsg, setInviteMsg] = useState("");
  const [previewImage, setPreviewImage] = useState(null);
  const fileInputRef = useRef(null);

  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [liveToast, setLiveToast] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem("vikunja_sound_enabled") !== "false");
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState(() => localStorage.getItem("vikunja_browser_notif") === "true");

  // Inline Quick Add State
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskProjectId, setNewTaskProjectId] = useState("");

  const taskSnapshotRef = useRef(null);
  const toastTimerRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);
  const browserNotifRef = useRef(browserNotifEnabled);
  soundEnabledRef.current = soundEnabled;
  browserNotifRef.current = browserNotifEnabled;

  const myMemberRole = useMemo(() => {
    const found = members.find((m) => m.userId === currentUser?.id);
    return found?.role || currentUser?.role || "member";
  }, [members, currentUser]);

  const canManageAdmin = myMemberRole === "owner" || myMemberRole === "admin";

  const userDisplay = useMemo(() => {
    const name = currentUser?.name || currentUser?.email || "User";
    const avatar = (name[0] || "U").toUpperCase();
    return { name, email: currentUser?.email || "", avatar, role: myMemberRole };
  }, [currentUser, myMemberRole]);

  // Color tokens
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
  }, []);

  useEffect(() => {
    const activeCount = tasks.filter((t) => t.status !== "done").length;
    window.dispatchEvent(
      new CustomEvent("akkarya-task-count", {
        detail: { count: token ? activeCount : 0 },
      })
    );
  }, [tasks, token]);

  const handleLogout = useCallback(() => {
    setToken("");
    setCurrentUser(null);
    setWorkspace(null);
    setMembers([]);
    setProjects([]);
    setTasks([]);
    setSelectedTask(null);
    localStorage.removeItem("akkarya_token");
    localStorage.removeItem("akkarya_user");
    setShowProfileMenu(false);
    setShowLoginForm(true);
  }, []);

  const fetchAllData = useCallback(async ({ silent = false, overrideToken = null } = {}) => {
    const activeTok = overrideToken || token;
    if (!activeTok) {
      setShowLoginForm(true);
      return;
    }
    if (!silent) setLoading(true);
    const base = url.replace(/\/+$/, "");
    const headers = { Authorization: `Bearer ${activeTok}` };

    try {
      const t0 = performance.now();
      const wsRes = await fetch(`${base}/api/auth/organization/list`, { headers });
      setPingMs(Math.max(1, Math.round(performance.now() - t0)));

      if (wsRes.status === 401) {
        handleLogout();
        return;
      }

      const wsList = wsRes.ok ? await wsRes.json() : [];
      const activeWs = Array.isArray(wsList) && wsList.length > 0 ? wsList[0] : null;
      setWorkspace(activeWs);

      if (!activeWs) {
        setProjects([]);
        setTasks([]);
        return;
      }

      const [orgRes, projRes, labelsRes] = await Promise.all([
        fetch(`${base}/api/auth/organization/get-full-organization?organizationId=${activeWs.id}`, { headers }),
        fetch(`${base}/api/project?workspaceId=${activeWs.id}`, { headers }),
        fetch(`${base}/api/label/workspace/${activeWs.id}`, { headers }),
      ]);

      if (labelsRes.ok) {
        const lbls = await labelsRes.json();
        if (Array.isArray(lbls)) setWorkspaceLabels(lbls);
      }

      if (orgRes.ok) {
        const orgData = await orgRes.json();
        if (Array.isArray(orgData?.members)) {
          setMembers(orgData.members);
        }
      }

      const projList = projRes.ok ? await projRes.json() : [];
      const validProjs = Array.isArray(projList) ? projList : [];
      setProjects(validProjs);
      if (validProjs.length > 0 && !newTaskProjectId) {
        setNewTaskProjectId(validProjs[0].id);
      }

      const taskPromises = validProjs.map(async (p) => {
        try {
          const tRes = await fetch(`${base}/api/task/tasks/${p.id}`, { headers });
          if (!tRes.ok) return [];
          const json = await tRes.json();
          const cols = json?.data?.columns || [];
          return cols.flatMap((col) =>
            (col.tasks || []).map((t) => ({
              ...t,
              projectId: p.id,
              projectName: p.name,
              columnName: col.name,
            }))
          );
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
      setSelectedTask((prev) => (prev ? allTasks.find((t) => t.id === prev.id) || prev : null));
    } catch {
      // keep existing state on transient error
    } finally {
      if (!silent) setLoading(false);
    }
  }, [url, token, newTaskProjectId, emitTaskNotification, handleLogout]);

  const handleManualLogin = async (e) => {
    e?.preventDefault();
    let email = loginEmail.trim();
    const password = loginPassword;
    if (!email || !password) {
      setLoginError("Email/username dan password wajib diisi");
      return;
    }
    if (!email.includes("@")) {
      email = `${email.toLowerCase()}@akkarya.com`;
    }

    try {
      setLoading(true);
      setLoginError("");
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        throw new Error(data?.message || "Email atau password salah");
      }

      setToken(data.token);
      setCurrentUser(data.user || { email, name: email.split("@")[0] });
      localStorage.setItem("akkarya_token", data.token);
      localStorage.setItem("akkarya_user", JSON.stringify(data.user || { email, name: email.split("@")[0] }));
      setShowLoginForm(false);
      setLoginPassword("");
      await fetchAllData({ overrideToken: data.token });
    } catch (err) {
      setLoginError(err.message || "Gagal masuk ke AKKarya");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchAllData();
      const id = setInterval(() => fetchAllData({ silent: true }), POLL_INTERVAL_MS);
      return () => clearInterval(id);
    } else {
      setShowLoginForm(true);
    }
  }, [token]);

  const openTaskDetail = async (task) => {
    setSelectedTask(task);
    setTaskComments([]);
    setTaskActivities([]);
    setTaskTimeEntries([]);
    setDetailBottomTab("comments");
    setNewComment("");
    setIsEditingDesc(false);
    setDescDraft(task.description || "");
    setConfirmDelete(false);
    setShowLabelPicker(false);
    try {
      const base = url.replace(/\/+$/, "");
      const headers = { Authorization: `Bearer ${token}` };
      const [detailRes, actRes, lblRes, timeRes] = await Promise.all([
        fetch(`${base}/api/task/${task.id}`, { headers }),
        fetch(`${base}/api/activity/${task.id}`, { headers }),
        fetch(`${base}/api/label/task/${task.id}`, { headers }),
        fetch(`${base}/api/time-entry/task/${task.id}`, { headers }),
      ]);
      if (detailRes.ok) {
        const full = await detailRes.json();
        if (full && full.id) {
          setSelectedTask((prev) => (prev?.id === full.id ? { ...prev, ...full } : prev));
          setDescDraft(full.description || "");
        }
      }
      if (actRes.ok) {
        const data = await actRes.json();
        const arr = Array.isArray(data) ? data : [];
        setTaskComments(arr.filter((a) => a.type === "comment"));
        setTaskActivities(arr.filter((a) => a.type !== "comment"));
      }
      if (lblRes.ok) {
        const lbls = await lblRes.json();
        if (Array.isArray(lbls)) setTaskLabels(lbls);
      }
      if (timeRes.ok) {
        const entries = await timeRes.json();
        if (Array.isArray(entries)) setTaskTimeEntries(entries);
      }
    } catch {}
  };

  const activeTimeEntry = useMemo(
    () => taskTimeEntries.find((e) => !e.endTime),
    [taskTimeEntries],
  );

  useEffect(() => {
    if (!activeTimeEntry) return;
    const iv = setInterval(() => setTimerNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [activeTimeEntry]);

  const totalLoggedSeconds = useMemo(() => {
    return taskTimeEntries.reduce((acc, e) => {
      if (typeof e.duration === "number" && e.duration > 0) return acc + e.duration;
      if (e.startTime) {
        const end = e.endTime ? new Date(e.endTime).getTime() : timerNow;
        return acc + Math.max(0, Math.floor((end - new Date(e.startTime).getTime()) / 1000));
      }
      return acc;
    }, 0);
  }, [taskTimeEntries, timerNow]);

  const formatTimerDur = (sec) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}j ${m}m`;
    if (m > 0) return `${m}m ${String(s).padStart(2, "0")}d`;
    return `${s}d`;
  };

  const handleToggleTimer = async () => {
    if (!selectedTask || detailSaving) return;
    setDetailSaving(true);
    const base = url.replace(/\/+$/, "");
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    try {
      if (activeTimeEntry) {
        const res = await fetch(`${base}/api/time-entry/${activeTimeEntry.id}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({
            startTime: activeTimeEntry.startTime,
            endTime: new Date().toISOString(),
          }),
        });
        if (res.ok) {
          const updated = await res.json();
          setTaskTimeEntries((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        }
      } else {
        const res = await fetch(`${base}/api/time-entry`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            taskId: selectedTask.id,
            startTime: new Date().toISOString(),
          }),
        });
        if (res.ok) {
          const created = await res.json();
          setTaskTimeEntries((prev) => [created, ...prev]);
        }
      }
    } finally {
      setDetailSaving(false);
    }
  };

  const handleCreateProject = async (e) => {
    e?.preventDefault();
    const name = newProjectName.trim();
    if (!name || !workspace?.id || !canManageAdmin) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `proj-${Date.now()}`;
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/project`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, icon: "FolderKanban", workspaceId: workspace.id, isPublic: false }),
      });
      if (res.ok) {
        setNewProjectName("");
        setIsAddingProject(false);
        await fetchAllData({ silent: true });
      }
    } catch {}
  };

  const toggleTaskLabel = async (labelId) => {
    if (!selectedTask || detailSaving) return;
    const has = taskLabels.some((l) => l.id === labelId);
    const base = url.replace(/\/+$/, "");
    setDetailSaving(true);
    try {
      if (has) {
        const res = await fetch(`${base}/api/label/${labelId}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ taskId: selectedTask.id }),
        });
        if (res.ok) setTaskLabels((prev) => prev.filter((l) => l.id !== labelId));
      } else {
        const res = await fetch(`${base}/api/label/${labelId}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ taskId: selectedTask.id }),
        });
        if (res.ok) {
          const found = workspaceLabels.find((l) => l.id === labelId);
          if (found) setTaskLabels((prev) => [...prev, found]);
        }
      }
    } finally {
      setDetailSaving(false);
    }
  };

  const saveDescription = async () => {
    if (!selectedTask || detailSaving) return;
    await updateTaskField({ description: descDraft });
    setSelectedTask((prev) => (prev ? { ...prev, description: descDraft } : prev));
    setIsEditingDesc(false);
  };

  const toggleChecklistLine = async (lineIdx) => {
    if (!selectedTask || detailSaving) return;
    const lines = String(selectedTask.description || "").split("\n");
    const line = lines[lineIdx];
    if (typeof line !== "string") return;
    if (/^\s*[-*]\s*\[ \]\s*/.test(line)) {
      lines[lineIdx] = line.replace(/\[ \]/, "[x]");
    } else if (/^\s*[-*]\s*\[[xX]\]\s*/.test(line)) {
      lines[lineIdx] = line.replace(/\[[xX]\]/, "[ ]");
    } else {
      return;
    }
    const nextDesc = lines.join("\n");
    setSelectedTask((prev) => (prev ? { ...prev, description: nextDesc } : prev));
    setDescDraft(nextDesc);
    await updateTaskField({ description: nextDesc });
  };

  const handleDeleteTask = async () => {
    if (!selectedTask || detailSaving || !canManageAdmin) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDetailSaving(true);
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/task/${selectedTask.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setTasks((prev) => prev.filter((t) => t.id !== selectedTask.id));
        setSelectedTask(null);
      }
    } finally {
      setDetailSaving(false);
    }
  };

  const compressImageForNotch = async (file) => {
    const compressible = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!compressible.includes((file.type || "").toLowerCase()) || file.size <= 250 * 1024) {
      return file;
    }
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
        const w = Math.max(1, Math.round(bitmap.width * scale));
        const h = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        ctx.drawImage(bitmap, 0, 0, w, h);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
        if (!blob || blob.size >= file.size) return file;
        const baseName = (file.name || "image").replace(/\.[^/.]+$/, "");
        return new File([blob], `${baseName}.webp`, { type: "image/webp" });
      } finally {
        bitmap.close();
      }
    } catch {
      return file;
    }
  };

  const handleUploadTaskImage = async (e) => {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile || !selectedTask || uploadingImage) return;
    setUploadingImage(true);
    setError("");
    try {
      const file = await compressImageForNotch(rawFile);
      const base = url.replace(/\/+$/, "");
      const contentType = file.type || "image/png";
      const presignRes = await fetch(`${base}/api/task/image-upload/${selectedTask.id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name || "image.png",
          contentType,
          size: file.size,
          surface: "description",
        }),
      });
      if (!presignRes.ok) throw new Error("Gagal menyiapkan upload gambar");
      const up = await presignRes.json();
      const putRes = await fetch(up.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
      if (!putRes.ok) throw new Error("Gagal mengunggah gambar ke storage");
      const finRes = await fetch(`${base}/api/task/image-upload/${selectedTask.id}/finalize`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          key: up.key,
          filename: file.name || "image.png",
          contentType,
          size: file.size,
          surface: "description",
        }),
      });
      if (!finRes.ok) throw new Error("Gagal menyimpan lampiran gambar");
      const asset = await finRes.json();
      if (asset?.url) {
        const curDesc = selectedTask.description || "";
        const nextDesc = `${curDesc}${curDesc.trim() ? "\n\n" : ""}![${file.name || "Lampiran"}](${asset.url})`;
        setSelectedTask((prev) => (prev ? { ...prev, description: nextDesc } : prev));
        setDescDraft(nextDesc);
        await updateTaskField({ description: nextDesc });
      }
    } catch (err) {
      setError(err?.message || "Upload gambar gagal");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleMoveTaskStatus = async (task, nextStatus, e) => {
    e?.stopPropagation();
    if (!task || task.status === nextStatus) return;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)));
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/task/${task.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) fetchAllData({ silent: true });
    } catch {
      fetchAllData({ silent: true });
    }
  };

  const handleInviteMember = async (e) => {
    e?.preventDefault();
    const email = inviteEmail.trim();
    if (!email || !workspace?.id || !canManageAdmin) return;
    setInviteMsg("Mengirim undangan...");
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/auth/organization/invite-member`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          role: inviteRole,
          organizationId: workspace.id,
        }),
      });
      if (res.ok) {
        setInviteEmail("");
        setInviteMsg(`Undangan terkirim ke ${email}`);
        setTimeout(() => setInviteMsg(""), 4000);
      } else {
        const data = await res.json().catch(() => ({}));
        setInviteMsg(data?.message || "Gagal mengirim undangan");
      }
    } catch {
      setInviteMsg("Gagal menghubungi server");
    }
  };

  const toggleDone = async (task, e) => {
    e?.stopPropagation();
    const nextStatus = task.status === "done" ? "to-do" : "done";
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)));
    if (selectedTask?.id === task.id) {
      setSelectedTask((prev) => ({ ...prev, status: nextStatus }));
    }
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/task/${task.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
        }),
      });
      if (!res.ok) {
        fetchAllData({ silent: true });
      }
    } catch {
      fetchAllData({ silent: true });
    }
  };

  const updateTaskField = async (patch) => {
    if (!selectedTask || detailSaving) return;
    setDetailSaving(true);
    const base = url.replace(/\/+$/, "");
    try {
      const res = await fetch(`${base}/api/task/${selectedTask.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(errData?.message || "Gagal memperbarui task");
      }
      await fetchAllData({ silent: true });
    } finally {
      setDetailSaving(false);
    }
  };

  const handleAddComment = async (e) => {
    e?.preventDefault();
    const content = newComment.trim();
    if (!content || !selectedTask || detailSaving) return;
    setDetailSaving(true);
    setError("");
    const base = url.replace(/\/+$/, "");
    try {
      const res = await fetch(`${base}/api/activity/comment`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: selectedTask.id, comment: content }),
      });
      if (res.ok) {
        const created = await res.json();
        setTaskComments((prev) => [...prev, created]);
        setNewComment("");
      } else {
        const errData = await res.json().catch(() => ({}));
        setError(errData?.message || `Gagal mengirim komentar (${res.status})`);
      }
    } catch {
      setError("Gagal menghubungi server saat mengirim komentar");
    } finally {
      setDetailSaving(false);
    }
  };

  const handleCreateTask = async (e) => {
    e?.preventDefault();
    const title = newTaskTitle.trim();
    if (!title || !token) return;
    try {
      setLoading(true);
      const base = url.replace(/\/+$/, "");
      const targetProjId = newTaskProjectId || projects[0]?.id;
      if (!targetProjId) return;
      const res = await fetch(`${base}/api/task/${targetProjId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: targetProjId,
          title,
          description: "",
          status: "to-do",
          priority: "medium",
          userId: currentUser?.id || undefined,
        }),
      });
      if (res.ok) {
        setNewTaskTitle("");
        setIsAddingTask(false);
        setError("");
        playTaskChime();
        await fetchAllData({ silent: true });
      } else {
        const errData = await res.json().catch(() => ({}));
        setError(errData?.message || `Gagal membuat task (${res.status})`);
      }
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
      try { await Notification.requestPermission(); } catch {}
    }
    setBrowserNotifEnabled(next);
    localStorage.setItem("vikunja_browser_notif", next ? "true" : "false");
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (selectedFilter !== "all" && selectedFilter !== "teams") {
        if (t.projectId !== selectedFilter) return false;
      }
      if (filterOnlyMine && t.userId !== currentUser?.id) return false;
      if (filterMemberId && t.userId !== filterMemberId) return false;
      if (q) {
        const hay = `${t.title || ""} ${t.assigneeName || ""} ${t.projectName || ""} ${t.status || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, selectedFilter, filterOnlyMine, filterMemberId, currentUser, searchQuery]);

  const getProjectMeta = (name) => {
    const lower = (name || "").toLowerCase();
    if (lower.includes("it")) return { icon: <Monitor size={11} />, color: "#2563eb", bg: "rgba(37, 99, 235, 0.12)" };
    if (lower.includes("studio")) return { icon: <Palette size={11} />, color: "#ec4899", bg: "rgba(236, 72, 153, 0.12)" };
    if (lower.includes("ai") || lower.includes("muse")) return { icon: <Bot size={11} />, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.12)" };
    if (lower.includes("radar")) return { icon: <Radar size={11} />, color: "#ea580c", bg: "rgba(234, 88, 12, 0.12)" };
    if (lower.includes("ahs") || lower.includes("kirimaya")) return { icon: <Briefcase size={11} />, color: "#0d9488", bg: "rgba(13, 148, 136, 0.12)" };
    return { icon: <FolderKanban size={11} />, color: "#64748b", bg: "rgba(100, 116, 139, 0.12)" };
  };

  const getPriorityBadge = (prio) => {
    switch ((prio || "").toLowerCase()) {
      case "urgent": return { bg: "rgba(239, 68, 68, 0.14)", color: "#ef4444", label: "Urgent" };
      case "high": return { bg: "rgba(245, 158, 11, 0.14)", color: "#d97706", label: "High" };
      case "medium": return { bg: "rgba(37, 99, 235, 0.12)", color: "#2563eb", label: "Medium" };
      default: return { bg: "rgba(100, 116, 139, 0.12)", color: "#64748b", label: "Low" };
    }
  };

  const formatDueDate = (due) => {
    if (!due) return null;
    try {
      const d = new Date(due);
      if (isNaN(d.getTime())) return null;
      return d.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
    } catch {
      return null;
    }
  };

  const toDateInputValue = (due) => (due ? String(due).slice(0, 10) : "");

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
              title={pingMs !== null ? `Latensi server: ${pingMs} ms` : "Mengukur koneksi..."}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 9.5,
                fontWeight: 600,
                padding: "1.5px 6px",
                borderRadius: 999,
                background: pingMs === null || pingMs < 250 ? "rgba(34, 197, 94, 0.14)" : pingMs < 600 ? "rgba(245, 158, 11, 0.14)" : "rgba(239, 68, 68, 0.14)",
                color: pingMs === null || pingMs < 250 ? "#16a34a" : pingMs < 600 ? "#d97706" : "#dc2626",
              }}
            >
              {pingMs === null || pingMs < 600 ? <Wifi size={10} /> : <WifiOff size={10} />}
              <span>{pingMs !== null ? `${pingMs}ms` : "..."}</span>
            </span>
          )}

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
                <span style={{ fontSize: 9, opacity: 0.65, textTransform: "uppercase" }}>({userDisplay.role})</span>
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
                    minWidth: 175,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ padding: "2px 6px", fontSize: 10, opacity: 0.7 }}>
                    <b>{userDisplay.email}</b> • Role: <b style={{ textTransform: "uppercase" }}>{userDisplay.role}</b>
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

        {/* Right Actions */}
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
            title="Buka Dashboard Penuh AKKarya di Browser"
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
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 8, padding: "4px 6px" }}>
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
                <div style={{ fontSize: 10, color: mutedText }}>Masukkan username (misal: luthfi) atau email @akkarya.com</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const regUrl = `${url.replace(/\/+$/, "")}/auth/sign-up`;
                  window.electronAPI?.openExternal ? window.electronAPI.openExternal(regUrl) : window.open(regUrl, "_blank");
                }}
                style={{ background: "transparent", border: "none", color: accentColor, fontSize: 10.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}
              >
                Daftar Akun Baru ↗
              </button>
            </div>

            {loginError && (
              <div style={{ fontSize: 10.5, color: errorColor, fontWeight: 600 }}>⚠️ {loginError}</div>
            )}

            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="Username atau Email..."
                style={{ flex: 1, minWidth: 0, padding: "6px 9px", borderRadius: 6, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 11.5, outline: "none" }}
              />
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Password..."
                style={{ flex: 1, minWidth: 0, padding: "6px 9px", borderRadius: 6, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 11.5, outline: "none" }}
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
        <div
          data-interactive="true"
          data-scrollable="true"
          onClick={(e) => e.stopPropagation()}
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
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <button
              onClick={() => setSelectedTask(null)}
              style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 6, border: `1px solid ${borderCol}`, background: surfaceBg, color: textColor, fontSize: 10.5, fontWeight: 600, cursor: "pointer" }}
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
                  border: `1.5px solid ${selectedTask.status === "done" ? "#16a34a" : accentColor}`,
                  background: selectedTask.status === "done" ? "#16a34a" : "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                  padding: 0,
                }}
              >
                {selectedTask.status === "done" && <Check size={11} color="#ffffff" strokeWidth={3} />}
              </button>
              <span style={{ fontWeight: 700, fontSize: 12.5, textDecoration: selectedTask.status === "done" ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {selectedTask.title}
              </span>
            </div>

            {detailSaving && <span style={{ fontSize: 9.5, color: accentColor, fontWeight: 600 }}>Menyimpan...</span>}

            {canManageAdmin && (
              <button
                onClick={handleDeleteTask}
                title={confirmDelete ? "Klik lagi untuk konfirmasi hapus task" : "Hapus task"}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  padding: "2px 7px",
                  borderRadius: 6,
                  border: `1px solid ${confirmDelete ? "#ef4444" : borderCol}`,
                  background: confirmDelete ? "rgba(239, 68, 68, 0.14)" : surfaceBg,
                  color: confirmDelete ? "#ef4444" : mutedText,
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <Trash2 size={10.5} />
                {confirmDelete && <span>Hapus?</span>}
              </button>
            )}
          </div>

          {/* PIC & Deadline */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", paddingTop: 2 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", flex: 1 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>PIC:</span>
              {members.map((m) => {
                const isAssigned = selectedTask.userId === m.userId;
                return (
                  <button
                    key={m.userId}
                    onClick={() => updateTaskField({ userId: isAssigned ? null : m.userId })}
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
                    <span>{m.user?.name || m.user?.email}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>Deadline:</span>
              <input
                type="date"
                value={toDateInputValue(selectedTask.dueDate)}
                onChange={(e) => updateTaskField({ dueDate: e.target.value ? `${e.target.value}T17:00:00.000Z` : null })}
                style={{ padding: "2px 6px", borderRadius: 5, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 10.5, outline: "none" }}
              />
            </div>
          </div>

          {/* Status & Priority */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>Status:</span>
              {["to-do", "in-progress", "in-review", "done"].map((st) => (
                <button
                  key={st}
                  onClick={() => updateTaskField({ status: st })}
                  style={{
                    padding: "2px 7px",
                    borderRadius: 5,
                    border: `1px solid ${selectedTask.status === st ? accentColor : borderCol}`,
                    background: selectedTask.status === st ? "rgba(25, 103, 210, 0.14)" : surfaceBg,
                    color: selectedTask.status === st ? accentColor : textColor,
                    fontSize: 10,
                    fontWeight: selectedTask.status === st ? 700 : 500,
                    cursor: "pointer",
                  }}
                >
                  {st}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>Prioritas:</span>
              {["low", "medium", "high", "urgent"].map((pr) => {
                const pb = getPriorityBadge(pr);
                const isCur = (selectedTask.priority || "medium") === pr;
                return (
                  <button
                    key={pr}
                    onClick={() => updateTaskField({ priority: pr })}
                    style={{
                      padding: "2px 6px",
                      borderRadius: 5,
                      border: `1px solid ${isCur ? pb.color : borderCol}`,
                      background: isCur ? pb.bg : surfaceBg,
                      color: isCur ? pb.color : mutedText,
                      fontSize: 10,
                      fontWeight: isCur ? 700 : 500,
                      cursor: "pointer",
                    }}
                  >
                    {pb.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Labels & Time Tracking */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", flex: 1 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText, display: "inline-flex", alignItems: "center", gap: 3 }}>
                <Tag size={10} />
                <span>Label:</span>
              </span>
              {taskLabels.map((lbl) => (
                <span
                  key={lbl.id}
                  onClick={() => toggleTaskLabel(lbl.id)}
                  title="Klik untuk lepas label"
                  style={{
                    padding: "1.5px 7px",
                    borderRadius: 999,
                    fontSize: 9.5,
                    fontWeight: 700,
                    background: `${lbl.color || "#64748b"}22`,
                    color: lbl.color || textColor,
                    border: `1px solid ${lbl.color || borderCol}55`,
                    cursor: "pointer",
                  }}
                >
                  {lbl.name} ×
                </span>
              ))}
              <button
                onClick={() => setShowLabelPicker((p) => !p)}
                style={{
                  padding: "1.5px 7px",
                  borderRadius: 999,
                  fontSize: 9.5,
                  fontWeight: 600,
                  background: surfaceBg,
                  color: mutedText,
                  border: `1px dashed ${borderCol}`,
                  cursor: "pointer",
                }}
              >
                {showLabelPicker ? "Tutup" : "+ Label"}
              </button>
            </div>

            <button
              onClick={handleToggleTimer}
              disabled={detailSaving}
              title={activeTimeEntry ? "Hentikan timer kerja" : "Mulai timer kerja"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "2px 8px",
                borderRadius: 999,
                border: `1px solid ${activeTimeEntry ? "#ef4444" : borderCol}`,
                background: activeTimeEntry ? "rgba(239, 68, 68, 0.12)" : surfaceBg,
                color: activeTimeEntry ? "#ef4444" : textColor,
                fontSize: 10,
                fontWeight: 600,
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              {activeTimeEntry ? <Square size={9.5} fill="#ef4444" /> : <Play size={9.5} />}
              <Clock size={9.5} />
              <span>{activeTimeEntry ? "Stop" : "Timer"}</span>
              {totalLoggedSeconds > 0 && (
                <span style={{ opacity: 0.75, fontVariantNumeric: "tabular-nums" }}>
                  ({formatTimerDur(totalLoggedSeconds)})
                </span>
              )}
            </button>
          </div>
          {showLabelPicker && workspaceLabels.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "5px 7px", borderRadius: 7, background: surfaceBg, border: `1px solid ${borderCol}` }}>
              {workspaceLabels.map((wl) => {
                const active = taskLabels.some((tl) => tl.id === wl.id);
                return (
                  <button
                    key={wl.id}
                    onClick={() => toggleTaskLabel(wl.id)}
                    style={{
                      padding: "2px 7px",
                      borderRadius: 999,
                      fontSize: 9.5,
                      fontWeight: active ? 700 : 500,
                      background: active ? `${wl.color || "#2563eb"}26` : cardBg,
                      color: active ? (wl.color || accentColor) : textColor,
                      border: `1px solid ${active ? (wl.color || accentColor) : borderCol}`,
                      cursor: "pointer",
                    }}
                  >
                    {active ? "✓ " : ""}{wl.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Isi / Deskripsi Task */}
          <div style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: `1px solid ${borderCol}`, paddingTop: 6 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: mutedText }}>Isi & Checklist Tugas</span>
              <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadTaskImage}
                  style={{ display: "none" }}
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingImage}
                  title="Upload gambar lampiran (otomatis dikompres)"
                  style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "1.5px 7px", borderRadius: 5, border: `1px solid ${borderCol}`, background: surfaceBg, color: textColor, fontSize: 9.5, fontWeight: 600, cursor: "pointer" }}
                >
                  <ImagePlus size={9.5} />
                  <span>{uploadingImage ? "Mengunggah..." : "+ Gambar"}</span>
                </button>
                {!isEditingDesc ? (
                  <button
                    onClick={() => { setDescDraft(selectedTask.description || ""); setIsEditingDesc(true); }}
                    style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "1.5px 7px", borderRadius: 5, border: `1px solid ${borderCol}`, background: surfaceBg, color: textColor, fontSize: 9.5, fontWeight: 600, cursor: "pointer" }}
                  >
                    <Edit3 size={9.5} />
                    <span>Edit</span>
                  </button>
                ) : (
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      onClick={saveDescription}
                      disabled={detailSaving}
                      style={{ padding: "1.5px 8px", borderRadius: 5, border: "none", background: accentColor, color: "#fff", fontSize: 9.5, fontWeight: 600, cursor: "pointer" }}
                    >
                      Simpan
                    </button>
                    <button
                      onClick={() => setIsEditingDesc(false)}
                      style={{ padding: "1.5px 7px", borderRadius: 5, border: `1px solid ${borderCol}`, background: surfaceBg, color: textColor, fontSize: 9.5, fontWeight: 600, cursor: "pointer" }}
                    >
                      Batal
                    </button>
                  </div>
                )}
              </div>
            </div>

            {isEditingDesc ? (
              <textarea
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                rows={4}
                placeholder="Tulis deskripsi atau checklist (- [ ] item)..."
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "6px 8px",
                  borderRadius: 6,
                  border: `1px solid ${accentColor}`,
                  background: inputBg,
                  color: textColor,
                  fontSize: 11,
                  lineHeight: 1.45,
                  resize: "vertical",
                  outline: "none",
                  fontFamily: "inherit",
                  userSelect: "text",
                }}
              />
            ) : (
              <div
                style={{
                  padding: "6px 8px",
                  borderRadius: 6,
                  background: surfaceBg,
                  fontSize: 11,
                  lineHeight: 1.45,
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                  userSelect: "text",
                }}
              >
                {!selectedTask.description?.trim() ? (
                  <span style={{ color: mutedText, fontStyle: "italic", fontSize: 10.5 }}>Belum ada deskripsi. Klik Edit untuk menambahkan.</span>
                ) : (
                  String(selectedTask.description).split("\n").map((rawLine, idx) => {
                    const line = rawLine.trim();
                    if (!line) return <div key={idx} style={{ height: 2 }} />;

                    const imgMatch = line.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/);
                    if (imgMatch) {
                      return (
                        <AuthImage
                          key={idx}
                          src={imgMatch[2]}
                          alt={imgMatch[1] || "Lampiran"}
                          token={token}
                          borderCol={borderCol}
                          onPreview={setPreviewImage}
                        />
                      );
                    }

                    const checkMatch = rawLine.match(/^\s*[-*]\s*\[([ xX])\]\s*(.*)$/);
                    if (checkMatch) {
                      const checked = checkMatch[1].toLowerCase() === "x";
                      const labelText = checkMatch[2].replace(/\*\*/g, "");
                      return (
                        <label
                          key={idx}
                          onClick={(e) => { e.preventDefault(); toggleChecklistLine(idx); }}
                          style={{ display: "flex", alignItems: "flex-start", gap: 6, cursor: "pointer", padding: "1px 0" }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            readOnly
                            style={{ marginTop: 2, accentColor: accentColor, cursor: "pointer" }}
                          />
                          <span style={{ textDecoration: checked ? "line-through" : "none", opacity: checked ? 0.6 : 1 }}>
                            {labelText}
                          </span>
                        </label>
                      );
                    }

                    if (/^#{1,3}\s+/.test(line)) {
                      return (
                        <div key={idx} style={{ fontWeight: 700, fontSize: 11, color: accentColor, marginTop: 2 }}>
                          {line.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "")}
                        </div>
                      );
                    }

                    return (
                      <div key={idx} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {rawLine.replace(/\*\*/g, "")}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Comments & Activity Log */}
          <div style={{ display: "flex", flexDirection: "column", gap: 5, flex: 1, minHeight: 0, borderTop: `1px solid ${borderCol}`, paddingTop: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                onClick={() => setDetailBottomTab("comments")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 8px",
                  borderRadius: 999,
                  border: `1px solid ${detailBottomTab === "comments" ? accentColor : "transparent"}`,
                  background: detailBottomTab === "comments" ? "rgba(25, 103, 210, 0.12)" : surfaceBg,
                  color: detailBottomTab === "comments" ? accentColor : mutedText,
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <MessageSquare size={10} />
                <span>Komentar ({taskComments.length})</span>
              </button>
              <button
                onClick={() => setDetailBottomTab("activity")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 8px",
                  borderRadius: 999,
                  border: `1px solid ${detailBottomTab === "activity" ? accentColor : "transparent"}`,
                  background: detailBottomTab === "activity" ? "rgba(25, 103, 210, 0.12)" : surfaceBg,
                  color: detailBottomTab === "activity" ? accentColor : mutedText,
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <History size={10} />
                <span>Riwayat ({taskActivities.length})</span>
              </button>
            </div>

            {detailBottomTab === "comments" ? (
              <>
                <div style={{ flex: 1, minHeight: 36, maxHeight: 80, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
                  {taskComments.length === 0 ? (
                    <span style={{ fontSize: 10, color: mutedText, fontStyle: "italic" }}>Belum ada komentar.</span>
                  ) : (
                    taskComments.map((c) => (
                      <div key={c.id} style={{ fontSize: 10.5, padding: "3px 6px", borderRadius: 5, background: surfaceBg }}>
                        <b style={{ color: accentColor }}>{c.userName || "Tim"}:</b> <span>{c.content || c.comment}</span>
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
                    style={{ flex: 1, minWidth: 0, padding: "4px 8px", borderRadius: 6, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 11, outline: "none" }}
                  />
                  <button
                    type="submit"
                    disabled={!newComment.trim() || detailSaving}
                    style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "4px 10px", borderRadius: 6, border: "none", background: accentColor, color: "#ffffff", fontSize: 10.5, fontWeight: 600, cursor: "pointer" }}
                  >
                    <Send size={10} />
                    <span>Kirim</span>
                  </button>
                </form>
              </>
            ) : (
              <div style={{ flex: 1, minHeight: 48, maxHeight: 110, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
                {taskActivities.length === 0 ? (
                  <span style={{ fontSize: 10, color: mutedText, fontStyle: "italic" }}>Belum ada riwayat perubahan.</span>
                ) : (
                  taskActivities.map((act) => (
                    <div key={act.id} style={{ fontSize: 10, padding: "3px 6px", borderRadius: 5, background: surfaceBg, display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span>
                        <b style={{ color: textColor }}>{act.userName || "Sistem"}</b>{" "}
                        <span style={{ color: mutedText }}>{act.content || act.type}</span>
                      </span>
                      {act.createdAt && (
                        <span style={{ fontSize: 9, color: mutedText, flexShrink: 0 }}>
                          {new Date(act.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Project & View Filter Tabs Bar */}
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <div data-horizontal-scrollable="true" style={{ display: "flex", alignItems: "center", gap: 4, overflowX: "auto", paddingBottom: 1 }}>
              <button
                onClick={() => { setSelectedFilter("all"); setFilterMemberId(null); }}
                style={{
                  padding: "2.5px 8px",
                  borderRadius: 6,
                  border: `1px solid ${selectedFilter === "all" ? accentColor : "transparent"}`,
                  background: selectedFilter === "all" ? (isLight ? "rgba(25, 103, 210, 0.12)" : "rgba(25, 103, 210, 0.25)") : surfaceBg,
                  color: selectedFilter === "all" ? accentColor : textColor,
                  fontWeight: selectedFilter === "all" ? 700 : 500,
                  fontSize: 11,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                Semua ({tasks.length})
              </button>

              {projects.map((p) => {
                const meta = getProjectMeta(p.name);
                const isSel = selectedFilter === p.id;
                const projTaskCount = tasks.filter((t) => t.projectId === p.id).length;
                return (
                  <button
                    key={p.id}
                    onClick={() => { setSelectedFilter(p.id); setFilterMemberId(null); }}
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
                      flexShrink: 0,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center" }}>{meta.icon}</span>
                    <span>{p.name}</span>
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
                  flexShrink: 0,
                }}
              >
                <Users size={11} />
                <span>Tim ({members.length})</span>
              </button>
            </div>

            {selectedFilter !== "teams" && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <div style={{ display: "inline-flex", alignItems: "center", borderRadius: 999, border: `1px solid ${borderCol}`, background: surfaceBg, padding: 1 }}>
                  {[
                    { id: "home", label: "Home", icon: <Home size={9.5} /> },
                    { id: "list", label: "List", icon: <List size={9.5} /> },
                    { id: "kanban", label: "Kanban", icon: <LayoutGrid size={9.5} /> },
                    { id: "calendar", label: "Kalender", icon: <Calendar size={9.5} /> },
                  ].map((vm) => {
                    const active = viewMode === vm.id;
                    return (
                      <button
                        key={vm.id}
                        onClick={() => setViewMode(vm.id)}
                        title={`Tampilan ${vm.label}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "2px 8px",
                          borderRadius: 999,
                          border: "none",
                          background: active ? accentColor : "transparent",
                          color: active ? "#ffffff" : mutedText,
                          fontSize: 10,
                          fontWeight: active ? 700 : 500,
                          cursor: "pointer",
                        }}
                      >
                        {vm.icon}
                        <span>{vm.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                    <Search size={10} style={{ position: "absolute", left: 7, color: mutedText, pointerEvents: "none" }} />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari tugas..."
                      style={{
                        width: 140,
                        padding: "2.5px 8px 2.5px 22px",
                        borderRadius: 999,
                        border: `1px solid ${searchQuery ? accentColor : borderCol}`,
                        background: inputBg,
                        color: textColor,
                        fontSize: 10,
                        outline: "none",
                      }}
                    />
                  </div>
                  <button
                    onClick={() => setFilterOnlyMine((prev) => !prev)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "2.5px 8px",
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
                </div>
              </div>
            )}
          </div>

          {selectedFilter === "teams" ? (
            <div data-scrollable="true" style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 7 }}>
              {canManageAdmin && (
                <form onSubmit={handleInviteMember} style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 8px", borderRadius: 8, background: surfaceBg, border: `1px solid ${borderCol}` }}>
                  <UserPlus size={13} color={accentColor} style={{ flexShrink: 0 }} />
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="Undang anggota via email..."
                    style={{ flex: 1, minWidth: 0, padding: "3px 7px", borderRadius: 5, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 11, outline: "none" }}
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    style={{ padding: "3px 6px", borderRadius: 5, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 10.5, outline: "none" }}
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    type="submit"
                    disabled={!inviteEmail.trim()}
                    style={{ padding: "3.5px 9px", borderRadius: 5, border: "none", background: accentColor, color: "#fff", fontSize: 10.5, fontWeight: 600, cursor: "pointer" }}
                  >
                    Invite
                  </button>
                </form>
              )}
              {inviteMsg && (
                <div style={{ fontSize: 10.5, fontWeight: 600, color: accentColor, padding: "0 4px" }}>{inviteMsg}</div>
              )}
              <div style={{ fontSize: 10.5, fontWeight: 600, opacity: 0.6, padding: "2px 2px" }}>
                {workspace?.name || "TIM AKKARYA"} — Klik anggota untuk memfilter tugasnya:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                {members.map((m) => {
                  const assignedCount = tasks.filter((t) => t.userId === m.userId && t.status !== "done").length;
                  const mName = m.user?.name || m.user?.email || "Member";
                  return (
                    <div
                      key={m.userId}
                      onClick={() => {
                        setFilterMemberId(m.userId);
                        setSelectedFilter("all");
                      }}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 8, background: cardBg, border: `1px solid ${borderCol}`, cursor: "pointer" }}
                    >
                      <span style={{ width: 26, height: 26, borderRadius: "50%", background: accentColor, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                        {mName[0].toUpperCase()}
                      </span>
                      <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                          <span style={{ fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {mName}
                          </span>
                          <span style={{ fontSize: 9, padding: "0 4px", borderRadius: 4, background: "rgba(25, 103, 210, 0.14)", color: accentColor, fontWeight: 700, textTransform: "uppercase" }}>
                            {m.role}
                          </span>
                        </div>
                        <span style={{ fontSize: 10, opacity: 0.65 }}>
                          <b>{assignedCount}</b> tugas aktif
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 5, flex: 1, minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                {isAddingTask ? (
                  <form onSubmit={handleCreateTask} style={{ display: "flex", gap: 5, flex: 1, minWidth: 0 }}>
                    <input
                      type="text"
                      autoFocus
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="Ketik judul tugas baru lalu tekan Enter..."
                      style={{ flex: 1, minWidth: 0, padding: "4px 8px", borderRadius: 6, border: `1px solid ${accentColor}`, background: inputBg, color: textColor, fontSize: 11.5, outline: "none" }}
                    />
                    <select
                      value={newTaskProjectId}
                      onChange={(e) => setNewTaskProjectId(e.target.value)}
                      style={{ padding: "4px 6px", borderRadius: 6, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 11, outline: "none" }}
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <button type="submit" style={{ padding: "4px 10px", borderRadius: 6, border: "none", background: accentColor, color: "#ffffff", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>
                      Simpan
                    </button>
                    <button type="button" onClick={() => setIsAddingTask(false)} style={{ padding: "4px 8px", borderRadius: 6, border: `1px solid ${borderCol}`, background: "transparent", color: textColor, fontSize: 11, cursor: "pointer" }}>
                      Batal
                    </button>
                  </form>
                ) : (
                  <button
                    onClick={() => setIsAddingTask(true)}
                    style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3.5px 8px", borderRadius: 6, border: `1px dashed ${borderCol}`, background: surfaceBg, color: mutedText, fontSize: 11, cursor: "pointer", width: "100%" }}
                  >
                    <Plus size={12} color={accentColor} />
                    <span>Tambah tugas baru...</span>
                  </button>
                )}
              </div>

              {filterMemberId && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 8px", borderRadius: 5, background: "rgba(37, 99, 235, 0.1)", color: "#2563eb", fontSize: 10.5, fontWeight: 600 }}>
                  <span>Memfilter tugas anggota terpilih</span>
                  <button onClick={() => setFilterMemberId(null)} style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", fontSize: 10 }}>
                    Hapus filter ✕
                  </button>
                </div>
              )}

              {viewMode === "home" ? (
                <div data-scrollable="true" style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1, minHeight: 0, paddingRight: 2 }}>
                  {(() => {
                    const hour = new Date().getHours();
                    const greet = hour < 11 ? "Selamat Pagi" : hour < 15 ? "Selamat Siang" : hour < 18 ? "Selamat Sore" : "Selamat Malam";
                    const myActive = tasks.filter((t) => t.userId === currentUser?.id && t.status !== "done");
                    const now = new Date();
                    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                    const tomorrowEnd = new Date(todayStart);
                    tomorrowEnd.setDate(tomorrowEnd.getDate() + 2);
                    const dueSoon = tasks.filter((t) => t.dueDate && t.status !== "done" && new Date(t.dueDate) < tomorrowEnd);
                    const doneCount = tasks.filter((t) => t.status === "done").length;
                    const donePct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

                    return (
                      <>
                        {/* Greeting & KPI Strip */}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", padding: "6px 10px", borderRadius: 8, background: cardBg, border: `1px solid ${borderCol}` }}>
                          <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                            <span style={{ fontSize: 12.5, fontWeight: 700 }}>{greet}, {userDisplay.name}</span>
                            <span style={{ fontSize: 10, color: mutedText }}>
                              {canManageAdmin ? "Ringkasan Workspace & Tim (Akses Admin/Owner)" : "Ringkasan Tugas Pribadi Anda"}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <button
                              onClick={() => { setFilterOnlyMine(true); setViewMode("list"); }}
                              style={{ padding: "4px 9px", borderRadius: 7, border: `1px solid ${borderCol}`, background: surfaceBg, color: textColor, fontSize: 10.5, cursor: "pointer" }}
                            >
                              <b style={{ color: accentColor }}>{myActive.length}</b> Tugas Saya
                            </button>
                            <button
                              onClick={() => setViewMode("calendar")}
                              style={{ padding: "4px 9px", borderRadius: 7, border: `1px solid ${dueSoon.length > 0 ? "rgba(239,68,68,0.35)" : borderCol}`, background: dueSoon.length > 0 ? "rgba(239,68,68,0.08)" : surfaceBg, color: textColor, fontSize: 10.5, cursor: "pointer" }}
                            >
                              <b style={{ color: dueSoon.length > 0 ? "#ef4444" : accentColor }}>{dueSoon.length}</b> Deadline Dekat
                            </button>
                            <div style={{ padding: "4px 9px", borderRadius: 7, border: `1px solid ${borderCol}`, background: surfaceBg, fontSize: 10.5 }}>
                              <b style={{ color: "#16a34a" }}>{donePct}%</b> Selesai
                            </div>
                          </div>
                        </div>

                        {/* Project Progress Grid */}
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: mutedText }}>Progres Proyek ({projects.length})</span>
                            {canManageAdmin && (
                              isAddingProject ? (
                                <form onSubmit={handleCreateProject} style={{ display: "flex", gap: 4 }}>
                                  <input
                                    type="text"
                                    autoFocus
                                    value={newProjectName}
                                    onChange={(e) => setNewProjectName(e.target.value)}
                                    placeholder="Nama proyek baru..."
                                    style={{ width: 130, padding: "2px 6px", borderRadius: 5, border: `1px solid ${accentColor}`, background: inputBg, color: textColor, fontSize: 10, outline: "none" }}
                                  />
                                  <button type="submit" style={{ padding: "2px 7px", borderRadius: 5, border: "none", background: accentColor, color: "#fff", fontSize: 10, fontWeight: 600, cursor: "pointer" }}>Buat</button>
                                  <button type="button" onClick={() => setIsAddingProject(false)} style={{ padding: "2px 6px", borderRadius: 5, border: `1px solid ${borderCol}`, background: "transparent", color: textColor, fontSize: 10, cursor: "pointer" }}>Batal</button>
                                </form>
                              ) : (
                                <button
                                  onClick={() => setIsAddingProject(true)}
                                  style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 5, border: `1px solid ${borderCol}`, background: surfaceBg, color: accentColor, fontSize: 10, fontWeight: 600, cursor: "pointer" }}
                                >
                                  <Plus size={10} />
                                  <span>Proyek Baru</span>
                                </button>
                              )
                            )}
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
                            {projects.map((p) => {
                              const pTasks = tasks.filter((t) => t.projectId === p.id);
                              const pDone = pTasks.filter((t) => t.status === "done").length;
                              const pct = pTasks.length > 0 ? Math.round((pDone / pTasks.length) * 100) : 0;
                              const meta = getProjectMeta(p.name);
                              return (
                                <div
                                  key={p.id}
                                  data-interactive="true"
                                  onClick={() => { setSelectedFilter(p.id); setViewMode("kanban"); }}
                                  style={{ padding: "6px 8px", borderRadius: 7, background: cardBg, border: `1px solid ${borderCol}`, cursor: "pointer", display: "flex", flexDirection: "column", gap: 4 }}
                                >
                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 700, color: textColor, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      <span style={{ color: meta.color, display: "inline-flex" }}>{meta.icon}</span>
                                      <span>{p.name}</span>
                                    </span>
                                    <span style={{ fontSize: 9.5, fontWeight: 700, color: meta.color }}>{pct}%</span>
                                  </div>
                                  <div style={{ height: 4, borderRadius: 999, background: surfaceBg, overflow: "hidden" }}>
                                    <div style={{ width: `${pct}%`, height: "100%", background: meta.color, borderRadius: 999 }} />
                                  </div>
                                  <span style={{ fontSize: 9.5, color: mutedText }}>{pDone}/{pTasks.length} selesai</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Role-based Bottom Section */}
                        {canManageAdmin ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: mutedText }}>Beban Tugas Tim</span>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 5 }}>
                              {members.map((m) => {
                                const active = tasks.filter((t) => t.userId === m.userId && t.status !== "done").length;
                                return (
                                  <div
                                    key={m.userId}
                                    data-interactive="true"
                                    onClick={() => { setFilterMemberId(m.userId); setViewMode("list"); }}
                                    style={{ padding: "5px 7px", borderRadius: 6, background: surfaceBg, border: `1px solid ${borderCol}`, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}
                                  >
                                    <span style={{ fontSize: 10, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.user?.name || m.user?.email}</span>
                                    <span style={{ fontSize: 9.5, fontWeight: 700, color: accentColor }}>{active}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: mutedText }}>Tugas Prioritas Anda</span>
                            {myActive.slice(0, 4).map((t) => (
                              <div
                                key={t.id}
                                data-interactive="true"
                                onClick={(e) => { e.stopPropagation(); openTaskDetail(t); }}
                                style={{ padding: "5px 8px", borderRadius: 6, background: cardBg, border: `1px solid ${borderCol}`, cursor: "pointer", display: "flex", justifyContent: "space-between", fontSize: 10.5 }}
                              >
                                <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</span>
                                <span style={{ fontSize: 9.5, color: mutedText, flexShrink: 0 }}>{t.projectName}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              ) : filteredTasks.length === 0 ? (
                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 4, color: mutedText, fontSize: 11.5 }}>
                  <span>Tidak ada tugas aktif di filter ini.</span>
                </div>
              ) : viewMode === "kanban" ? (
                <div data-scrollable="true" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6, flex: 1, minHeight: 0, overflowY: "auto" }}>
                  {[
                    { key: "to-do", label: "To Do", color: "#64748b" },
                    { key: "in-progress", label: "In Progress", color: "#2563eb" },
                    { key: "in-review", label: "In Review", color: "#d97706" },
                    { key: "done", label: "Done", color: "#16a34a" },
                  ].map((col, colIdx, cols) => {
                    const colTasks = filteredTasks.filter((t) => (t.status || "to-do") === col.key);
                    const isOver = dragOverCol === col.key;
                    return (
                      <div
                        key={col.key}
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); if (dragOverCol !== col.key) setDragOverCol(col.key); }}
                        onDragLeave={() => setDragOverCol((c) => (c === col.key ? null : c))}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const id = e.dataTransfer.getData("text/plain") || draggedTaskId;
                          const taskObj = tasks.find((x) => x.id === id);
                          if (taskObj) handleMoveTaskStatus(taskObj, col.key);
                          setDraggedTaskId(null);
                          setDragOverCol(null);
                        }}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                          background: isOver ? "rgba(25, 103, 210, 0.08)" : surfaceBg,
                          borderRadius: 8,
                          padding: 5,
                          border: `1.5px ${isOver ? "dashed" : "solid"} ${isOver ? col.color : borderCol}`,
                          minHeight: 0,
                          overflowY: "auto",
                          transition: "border-color 0.15s ease, background 0.15s ease",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "1px 3px" }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: col.color }}>{col.label}</span>
                          <span style={{ fontSize: 9.5, fontWeight: 700, color: mutedText }}>{colTasks.length}</span>
                        </div>
                        {colTasks.map((t) => {
                          const pb = getPriorityBadge(t.priority);
                          const dueDateStr = formatDueDate(t.dueDate);
                          return (
                            <div
                              key={t.id}
                              draggable="true"
                              data-interactive="true"
                              onDragStart={(e) => {
                                e.stopPropagation();
                                setDraggedTaskId(t.id);
                                e.dataTransfer.setData("text/plain", t.id);
                                e.dataTransfer.effectAllowed = "move";
                              }}
                              onDragEnd={() => { setDraggedTaskId(null); setDragOverCol(null); }}
                              onClick={(e) => { e.stopPropagation(); openTaskDetail(t); }}
                              style={{ padding: "5px 6px", borderRadius: 6, background: cardBg, border: `1px solid ${borderCol}`, cursor: "grab", opacity: draggedTaskId === t.id ? 0.45 : 1, display: "flex", flexDirection: "column", gap: 3 }}
                            >
                              <div style={{ fontSize: 10.5, fontWeight: 600, lineHeight: 1.25, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                                {t.title}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                                <span style={{ fontSize: 8.5, fontWeight: 600, padding: "0.5px 4px", borderRadius: 4, background: pb.bg, color: pb.color }}>{pb.label}</span>
                                <span style={{ fontSize: 8.5, color: mutedText, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {t.assigneeName || "Unassigned"}{dueDateStr ? ` · ${dueDateStr}` : ""}
                                </span>
                              </div>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 4, paddingTop: 1 }}>
                                <button
                                  disabled={colIdx === 0}
                                  onClick={(e) => handleMoveTaskStatus(t, cols[colIdx - 1].key, e)}
                                  title="Mundurkan status"
                                  style={{ fontSize: 9, padding: "0 5px", borderRadius: 4, border: `1px solid ${borderCol}`, background: surfaceBg, color: colIdx === 0 ? mutedText : textColor, opacity: colIdx === 0 ? 0.35 : 1, cursor: colIdx === 0 ? "default" : "pointer" }}
                                >
                                  ←
                                </button>
                                <button
                                  disabled={colIdx === cols.length - 1}
                                  onClick={(e) => handleMoveTaskStatus(t, cols[colIdx + 1].key, e)}
                                  title="Majukan status"
                                  style={{ fontSize: 9, padding: "0 5px", borderRadius: 4, border: `1px solid ${borderCol}`, background: surfaceBg, color: colIdx === cols.length - 1 ? mutedText : textColor, opacity: colIdx === cols.length - 1 ? 0.35 : 1, cursor: colIdx === cols.length - 1 ? "default" : "pointer" }}
                                >
                                  →
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ) : viewMode === "calendar" ? (
                <div data-scrollable="true" style={{ display: "flex", flexDirection: "column", gap: 6, overflowY: "auto", flex: 1, minHeight: 0, paddingRight: 2 }}>
                  {(() => {
                    const now = new Date();
                    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                    const overdue = filteredTasks.filter((t) => t.dueDate && t.status !== "done" && new Date(t.dueDate) < todayStart);
                    const days = Array.from({ length: 7 }, (_, i) => {
                      const d = new Date(todayStart);
                      d.setDate(d.getDate() + i);
                      const key = d.toDateString();
                      const dayTasks = filteredTasks.filter((t) => t.dueDate && new Date(t.dueDate).toDateString() === key);
                      const label = i === 0 ? "Hari Ini" : i === 1 ? "Besok" : d.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
                      return { key, label, isToday: i === 0, tasks: dayTasks };
                    });
                    return (
                      <>
                        {overdue.length > 0 && (
                          <div style={{ padding: "5px 8px", borderRadius: 7, background: "rgba(239, 68, 68, 0.08)", border: "1px solid rgba(239, 68, 68, 0.28)", display: "flex", flexDirection: "column", gap: 3 }}>
                            <span style={{ fontSize: 10, fontWeight: 700, color: "#ef4444" }}>Terlambat ({overdue.length})</span>
                            {overdue.map((t) => (
                              <div key={t.id} data-interactive="true" onClick={(e) => { e.stopPropagation(); openTaskDetail(t); }} style={{ fontSize: 11, fontWeight: 600, cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 8 }}>
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>• {t.title}</span>
                                <span style={{ fontSize: 9.5, color: mutedText, flexShrink: 0 }}>{formatDueDate(t.dueDate)} · {t.assigneeName || "Unassigned"}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 5, flex: 1 }}>
                          {days.map((day) => (
                            <div key={day.key} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 5, borderRadius: 7, background: day.isToday ? "rgba(25, 103, 210, 0.08)" : surfaceBg, border: `1px solid ${day.isToday ? accentColor : borderCol}` }}>
                              <span style={{ fontSize: 9.5, fontWeight: 700, color: day.isToday ? accentColor : textColor }}>{day.label}</span>
                              {day.tasks.length === 0 ? (
                                <span style={{ fontSize: 9, color: mutedText, opacity: 0.6 }}>Kosong</span>
                              ) : (
                                day.tasks.map((t) => (
                                  <div
                                    key={t.id}
                                    data-interactive="true"
                                    onClick={(e) => { e.stopPropagation(); openTaskDetail(t); }}
                                    style={{ padding: "4px 5px", borderRadius: 5, background: cardBg, border: `1px solid ${borderCol}`, fontSize: 9.5, fontWeight: 600, cursor: "pointer", opacity: t.status === "done" ? 0.55 : 1 }}
                                  >
                                    <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</div>
                                    <div style={{ fontSize: 8.5, color: mutedText }}>{t.assigneeName || "Unassigned"}</div>
                                  </div>
                                ))
                              )}
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div data-scrollable="true" style={{ display: "flex", flexDirection: "column", gap: 4.5, overflowY: "auto", flex: 1, minHeight: 0, paddingRight: 2 }}>
                  {filteredTasks.map((t) => {
                    const meta = getProjectMeta(t.projectName);
                    const pb = getPriorityBadge(t.priority);
                    const dueDateStr = formatDueDate(t.dueDate);
                    const isDone = t.status === "done";

                    return (
                      <div
                        key={t.id}
                        data-interactive="true"
                        onClick={(e) => { e.stopPropagation(); openTaskDetail(t); }}
                        title="Klik untuk edit PIC, Deadline, Status, Prioritas & Komentar"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 7,
                          padding: "6px 8px",
                          borderRadius: 7,
                          background: cardBg,
                          border: `1px solid ${borderCol}`,
                          minWidth: 0,
                          opacity: isDone ? 0.55 : 1,
                          cursor: "pointer",
                        }}
                      >
                        <button
                          onClick={(e) => toggleDone(t, e)}
                          style={{
                            width: 17,
                            height: 17,
                            borderRadius: 4,
                            border: `1.5px solid ${isDone ? "#16a34a" : accentColor}`,
                            background: isDone ? "#16a34a" : "transparent",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            flexShrink: 0,
                            padding: 0,
                          }}
                        >
                          {isDone && <Check size={11} color="#ffffff" strokeWidth={3} />}
                        </button>

                        <span style={{ fontWeight: 500, fontSize: 11.5, textDecoration: isDone ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 }}>
                          {t.title}
                        </span>

                        <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9.5, fontWeight: 600, padding: "1px 5px", borderRadius: 4, background: meta.bg, color: meta.color, flexShrink: 0 }}>
                          <span>{meta.icon}</span>
                          <span>{t.projectName}</span>
                        </span>

                        <span style={{ fontSize: 9, fontWeight: 600, padding: "1px 5px", borderRadius: 4, background: pb.bg, color: pb.color, flexShrink: 0 }}>
                          {pb.label}
                        </span>

                        {t.assigneeName ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9.5, fontWeight: 600, padding: "1px 5px", borderRadius: 999, background: surfaceBg, color: textColor, flexShrink: 0 }}>
                            <User size={10} color={accentColor} />
                            <span>{t.assigneeName}</span>
                          </span>
                        ) : (
                          <span style={{ fontSize: 9, opacity: 0.45, padding: "1px 4px", flexShrink: 0 }}>Unassigned</span>
                        )}

                        {dueDateStr && (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 2.5, fontSize: 9, fontWeight: 500, color: mutedText, flexShrink: 0 }}>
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
      {previewImage && (
        <div
          data-interactive="true"
          onClick={(e) => { e.stopPropagation(); setPreviewImage(null); }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(15, 23, 42, 0.86)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", maxWidth: 720, color: "#fff" }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, opacity: 0.9 }}>{previewImage.alt}</span>
            <button
              onClick={(e) => { e.stopPropagation(); setPreviewImage(null); }}
              style={{ padding: "3px 10px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.25)", background: "rgba(255,255,255,0.12)", color: "#fff", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
            >
              Tutup ✕
            </button>
          </div>
          <img
            src={previewImage.src}
            alt={previewImage.alt}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "100%", maxHeight: "82%", borderRadius: 8, boxShadow: "0 16px 40px rgba(0,0,0,0.5)", objectFit: "contain", background: "#fff" }}
          />
        </div>
      )}
    </div>
  );
}
