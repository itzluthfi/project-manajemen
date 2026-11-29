import React, { useState, useEffect, useCallback, useRef } from "react";
import { Check, RefreshCw, Settings, ExternalLink, Bell, BellOff, Volume2, VolumeX, Wifi, WifiOff } from "lucide-react";

export const DEFAULT_URL = "https://project-manajement.sir-l.web.id";
const POLL_INTERVAL_MS = 15000;
const SSE_RETRY_MS = 60000;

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
    // ignore browser notification errors in restricted webviews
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
        } catch {
          // ignore
        }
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
      } catch {
        // ignore
      }
    }
  };
}

export default function VikunjaTasks({
  accentColor = "#1967d2",
  textColor = "#0f172a",
  isLight = true,
}) {
  const [url, setUrl] = useState(() => localStorage.getItem("vikunja_url") || DEFAULT_URL);
  const [token, setToken] = useState(() => localStorage.getItem("vikunja_token") || "");
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showSettings, setShowSettings] = useState(() => !localStorage.getItem("vikunja_token"));
  const [connectionMode, setConnectionMode] = useState("connecting");
  const [liveToast, setLiveToast] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem("vikunja_sound_enabled") !== "false");
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState(() => localStorage.getItem("vikunja_browser_notif") === "true");

  const taskSnapshotRef = useRef(null);
  const toastTimerRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);
  const browserNotifRef = useRef(browserNotifEnabled);
  soundEnabledRef.current = soundEnabled;
  browserNotifRef.current = browserNotifEnabled;

  const surfaceBg = isLight ? "rgba(15, 23, 42, 0.04)" : "rgba(255, 255, 255, 0.06)";
  const inputBg = isLight ? "#f1f5f9" : "rgba(255, 255, 255, 0.08)";
  const borderCol = isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(255, 255, 255, 0.15)";
  const mutedText = isLight ? "rgba(15, 23, 42, 0.65)" : "rgba(255, 255, 255, 0.65)";
  const errorColor = isLight ? "#dc2626" : "#f87171";

  const emitTaskNotification = useCallback((kind, task) => {
    if (!task) return;
    const label = kind === "new" ? "Tugas Baru" : "Tugas Diperbarui";
    setLiveToast({ id: `${task.id}-${Date.now()}`, label, title: task.title || "Untitled task" });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setLiveToast(null), 5000);

    if (soundEnabledRef.current) {
      playTaskChime();
    }
    if (browserNotifRef.current) {
      showBrowserTaskNotification(`AKKarya: ${label}`, task.title || "Ada pembaruan tugas");
    }

    window.dispatchEvent(
      new CustomEvent("vikunja-task-alert", {
        detail: { kind, label, task },
      })
    );
  }, []);

  const fetchTasks = useCallback(async ({ silent = false } = {}) => {
    if (!token) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(
        `${base}/api/v1/tasks/all?sort_by=due_date&order_by=asc&filter_by=done&filter_value=false`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const nextTasks = Array.isArray(data) ? data.slice(0, 12) : [];

      if (taskSnapshotRef.current !== null) {
        const { nextMap, changes } = diffTasksSnapshot(taskSnapshotRef.current, nextTasks);
        taskSnapshotRef.current = nextMap;
        if (changes.length > 0) {
          emitTaskNotification(changes[0].kind, changes[0].task);
        }
      } else {
        const { nextMap } = diffTasksSnapshot(null, nextTasks);
        taskSnapshotRef.current = nextMap;
      }

      setTasks(nextTasks);
    } catch (err) {
      setError(err.message || "Gagal memuat tugas");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [url, token, emitTaskNotification]);

  useEffect(() => {
    taskSnapshotRef.current = null;
    fetchTasks();
    if (!token) return;

    const cleanup = subscribeVikunjaRealtime({
      baseUrl: url,
      onStatusChange: setConnectionMode,
      onEvent: (parsed, eventType) => {
        if (parsed?.task && (eventType?.includes("created") || parsed.eventName?.includes("created"))) {
          emitTaskNotification("new", parsed.task);
        }
        fetchTasks({ silent: true });
      },
      onFallbackTick: () => {
        fetchTasks({ silent: true });
      },
    });

    return () => {
      cleanup();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [url, token, fetchTasks, emitTaskNotification]);

  const toggleDone = async (taskId) => {
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/v1/tasks/${taskId}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ done: true }),
      });
      if (res.ok) {
        setTasks((prev) => {
          const updated = prev.filter((t) => t.id !== taskId);
          if (taskSnapshotRef.current) taskSnapshotRef.current.delete(taskId);
          return updated;
        });
      }
    } catch {
      // ignore transient error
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
      } catch {
        // ignore
      }
    }
    setBrowserNotifEnabled(next);
    localStorage.setItem("vikunja_browser_notif", next ? "true" : "false");
  };

  const saveConfig = (e) => {
    e.preventDefault();
    const cleanedUrl = url.trim() || DEFAULT_URL;
    setUrl(cleanedUrl);
    localStorage.setItem("vikunja_url", cleanedUrl);
    localStorage.setItem("vikunja_token", token.trim());
    setShowSettings(false);
    taskSnapshotRef.current = null;
    fetchTasks();
  };

  return (
    <div style={{ padding: "8px 12px", color: textColor, fontSize: 12, height: "100%", width: "100%", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span style={{ fontWeight: 600, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>AKKarya Tasks</span>
          {token && (
            <span
              title={connectionMode === "live" ? "Real-time SSE aktif" : "Smart polling setiap 15 detik"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 9.5,
                fontWeight: 600,
                padding: "1px 6px",
                borderRadius: 999,
                background: connectionMode === "live" ? "rgba(34, 197, 94, 0.16)" : "rgba(245, 158, 11, 0.16)",
                color: connectionMode === "live" ? "#22c55e" : "#f59e0b",
                flexShrink: 0,
              }}
            >
              {connectionMode === "live" ? <Wifi size={10} /> : <WifiOff size={10} />}
              {connectionMode === "live" ? "Live" : "15s"}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
          <button
            onClick={toggleSound}
            title={soundEnabled ? "Matikan suara notifikasi" : "Aktifkan suara notifikasi"}
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: soundEnabled ? 0.85 : 0.4, padding: 2, display: "flex" }}
          >
            {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          <button
            onClick={toggleBrowserNotif}
            title={browserNotifEnabled ? "Matikan notifikasi sistem" : "Aktifkan notifikasi sistem"}
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: browserNotifEnabled ? 0.85 : 0.4, padding: 2, display: "flex" }}
          >
            {browserNotifEnabled ? <Bell size={13} /> : <BellOff size={13} />}
          </button>
          <button
            onClick={() => fetchTasks()}
            title="Refresh"
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: 0.75, padding: 2, display: "flex" }}
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            title="Buka AKKarya"
            style={{ color: textColor, opacity: 0.75, display: "flex", padding: 2 }}
          >
            <ExternalLink size={13} />
          </a>
          <button
            onClick={() => setShowSettings((s) => !s)}
            title="Pengaturan"
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: 0.75, padding: 2, display: "flex" }}
          >
            <Settings size={13} />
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
            padding: "4px 8px",
            borderRadius: 999,
            background: "rgba(25, 103, 210, 0.16)",
            border: "1px solid rgba(25, 103, 210, 0.35)",
            fontSize: 10.5,
            fontWeight: 600,
            color: accentColor,
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {liveToast.label}: {liveToast.title}
          </span>
          <button
            onClick={() => setLiveToast(null)}
            style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", fontSize: 10, padding: 0 }}
          >
            ✕
          </button>
        </div>
      )}

      {showSettings ? (
        <form onSubmit={saveConfig} style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={DEFAULT_URL}
            style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 12, outline: "none" }}
          />
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="AKKarya API Token"
            style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: `1px solid ${borderCol}`, background: inputBg, color: textColor, fontSize: 12, outline: "none" }}
          />
          <button
            type="submit"
            style={{ padding: "6px 10px", borderRadius: 6, border: "none", background: accentColor, color: "#ffffff", fontWeight: 600, cursor: "pointer", fontSize: 12 }}
          >
            Simpan
          </button>
        </form>
      ) : error ? (
        <div style={{ color: errorColor, fontSize: 11, wordBreak: "break-word" }}>{error}</div>
      ) : tasks.length === 0 ? (
        <div style={{ color: mutedText, fontSize: 11 }}>Tidak ada tugas aktif.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, overflowY: "auto", flex: 1, minHeight: 0, minWidth: 0 }}>
          {tasks.map((t) => (
            <div
              key={t.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "5px 8px",
                borderRadius: 6,
                background: surfaceBg,
                border: `1px solid ${borderCol}`,
                minWidth: 0,
              }}
            >
              <button
                onClick={() => toggleDone(t.id)}
                title="Selesai"
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: 4,
                  border: `1.5px solid ${accentColor}`,
                  background: "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <Check size={10} color={accentColor} style={{ opacity: 0 }} />
              </button>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 }}>
                {t.title}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
