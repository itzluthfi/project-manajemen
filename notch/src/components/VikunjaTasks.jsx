import React, { useState, useEffect, useCallback } from "react";
import { Check, RefreshCw, Settings, ExternalLink } from "lucide-react";

const DEFAULT_URL = "http://localhost:3456";

export default function VikunjaTasks({ accentColor = "#10b981", textColor = "#ffffff" }) {
  const [url, setUrl] = useState(() => localStorage.getItem("vikunja_url") || DEFAULT_URL);
  const [token, setToken] = useState(() => localStorage.getItem("vikunja_token") || "");
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showSettings, setShowSettings] = useState(() => !localStorage.getItem("vikunja_token"));

  const fetchTasks = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const base = url.replace(/\/+$/, "");
      const res = await fetch(
        `${base}/api/v1/tasks/all?sort_by=due_date&order_by=asc&filter_by=done&filter_value=false`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTasks(Array.isArray(data) ? data.slice(0, 12) : []);
    } catch (err) {
      setError(err.message || "Gagal memuat tugas");
    } finally {
      setLoading(false);
    }
  }, [url, token]);

  useEffect(() => {
    fetchTasks();
    const id = setInterval(fetchTasks, 60000);
    return () => clearInterval(id);
  }, [fetchTasks]);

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
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
      }
    } catch {
      // ignore transient error
    }
  };

  const saveConfig = (e) => {
    e.preventDefault();
    localStorage.setItem("vikunja_url", url.trim() || DEFAULT_URL);
    localStorage.setItem("vikunja_token", token.trim());
    setShowSettings(false);
    fetchTasks();
  };

  return (
    <div style={{ padding: "8px 12px", color: textColor, fontSize: 12, height: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>Vikunja Tasks</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            onClick={fetchTasks}
            title="Refresh"
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: 0.8 }}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            title="Buka Vikunja"
            style={{ color: textColor, opacity: 0.8, display: "flex" }}
          >
            <ExternalLink size={14} />
          </a>
          <button
            onClick={() => setShowSettings((s) => !s)}
            title="Pengaturan"
            style={{ background: "transparent", border: "none", color: textColor, cursor: "pointer", opacity: 0.8 }}
          >
            <Settings size={14} />
          </button>
        </div>
      </div>

      {showSettings ? (
        <form onSubmit={saveConfig} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://localhost:3456"
            style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: textColor, fontSize: 12 }}
          />
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Vikunja API Token"
            style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.08)", color: textColor, fontSize: 12 }}
          />
          <button
            type="submit"
            style={{ padding: "6px 10px", borderRadius: 6, border: "none", background: accentColor, color: "#000", fontWeight: 600, cursor: "pointer", fontSize: 12 }}
          >
            Simpan
          </button>
        </form>
      ) : error ? (
        <div style={{ color: "#f87171", fontSize: 11 }}>{error}</div>
      ) : tasks.length === 0 ? (
        <div style={{ opacity: 0.6, fontSize: 11 }}>Tidak ada tugas aktif.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, overflowY: "auto", flex: 1 }}>
          {tasks.map((t) => (
            <div
              key={t.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "5px 8px",
                borderRadius: 6,
                background: "rgba(255,255,255,0.06)",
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
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                {t.title}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
