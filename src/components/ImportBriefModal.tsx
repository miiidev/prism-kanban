import { useEffect, useState } from "react";
import {
  AudioWaveform,
  CheckCircle2,
  Clipboard,
  FileText,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  isTauri,
  offlineBriefQueue,
  onExtractProgress,
  onNativeFileDrop,
  openBriefFileDialog,
  pickWebBriefFile,
} from "../api/client";
import { useModalPresence } from "../lib/useAnimatedPresence";
import type {
  AiSettingsView,
  ExtractProgressEvent,
  ExtractionDraft,
  FolderNode,
  Priority,
} from "../types";

import { AiKeySwitcher } from "./AiKeySwitcher";

interface ImportBriefModalProps {
  open: boolean;
  activeFolder: FolderNode | null;
  aiSettings: AiSettingsView | null;
  onAiSettingsChange?: (next: AiSettingsView) => void;
  initialClipboardImage: string | null;
  initialSharedText?: string | null;
  initialSharedFile?: { name: string; mimeType: string; base64: string } | null;
  onClose: () => void;
  onOpenSettings: () => void;
  onQueuedOffline?: () => void;
  onCommitted: (createdAssignmentIds: string[]) => Promise<void>;
}

type InputTab = "file" | "clipboard" | "text";

function isAudioPath(path: string): boolean {
  return /\.(mp3|m4a|wav|ogg|aac|flac|webm)$/i.test(path);
}

function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function ImportBriefModal({
  open,
  activeFolder,
  aiSettings,
  onAiSettingsChange,
  initialClipboardImage,
  initialSharedText,
  initialSharedFile,
  onClose,
  onOpenSettings,
  onQueuedOffline,
  onCommitted,
}: ImportBriefModalProps) {
  const [tab, setTab] = useState<InputTab>("file");
  const [filePath, setFilePath] = useState<string | null>(null);
  const [webFile, setWebFile] = useState<{ name: string; mimeType: string; base64: string } | null>(null);
  const [clipboardBase64, setClipboardBase64] = useState<string | null>(null);
  const [rawText, setRawText] = useState("");
  const [recordingDate, setRecordingDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState<ExtractProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Review state
  const [drafts, setDrafts] = useState<ExtractionDraft[] | null>(null);
  const [selectedAssignments, setSelectedAssignments] = useState<Record<number, boolean>>({});
  const [selectedTasks, setSelectedTasks] = useState<Record<string, boolean>>({});
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setProgress(null);
    setDrafts(null);
    if (initialClipboardImage) {
      setTab("clipboard");
      setClipboardBase64(initialClipboardImage);
    } else if (initialSharedFile) {
      setTab("file");
      setWebFile(initialSharedFile);
    } else if (initialSharedText) {
      setTab("text");
      setRawText(initialSharedText);
    }
  }, [open, initialClipboardImage, initialSharedText, initialSharedFile]);

  const { mounted, closing } = useModalPresence(open, 170);

  useEffect(() => {
    if (!open) return;
    let unlistenProgress: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;

    onExtractProgress((ev) => setProgress(ev)).then((u) => {
      unlistenProgress = u;
    });
    onNativeFileDrop((paths) => {
      setTab("file");
      setFilePath(paths[0]);
      setError(null);
    }).then((u) => {
      unlistenDrop = u;
    });

    return () => {
      unlistenProgress?.();
      unlistenDrop?.();
    };
  }, [open]);

  if (!mounted) return null;

  const needsKey =
    aiSettings && aiSettings.provider !== "custom" && !aiSettings.has_api_key;

  const handleBrowse = async () => {
    if (isTauri()) {
      const p = await openBriefFileDialog();
      if (p) {
        setFilePath(p);
        setWebFile(null);
        setError(null);
      }
      return;
    }
    const picked = await pickWebBriefFile("image/*,application/pdf,audio/*");
    if (picked) {
      setWebFile(picked);
      setFilePath(picked.name);
      setError(null);
    }
  };

  const handleCaptureClipboard = async () => {
    setError(null);
    try {
      const b64 = await api.readClipboardImage();
      if (!b64) {
        setError("Clipboard does not contain an image. Use Win + Shift + S first.");
      } else {
        setClipboardBase64(b64);
      }
    } catch (e) {
      setError(String(e));
    }
  };

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;

  const handleQueueOffline = async () => {
    setError(null);
    if (tab === "file" && webFile) {
      await offlineBriefQueue.enqueue({
        sourceType: "file_base64",
        payload: webFile.base64,
        mimeType: webFile.mimeType,
        fileName: webFile.name,
        activeFolderId: activeFolder?.id ?? null,
        recordingDate: recordingDate || null,
      });
    } else if (tab === "text" && rawText.trim()) {
      await offlineBriefQueue.enqueue({
        sourceType: "text",
        payload: rawText.trim(),
        mimeType: "text/plain",
        fileName: null,
        activeFolderId: activeFolder?.id ?? null,
        recordingDate: recordingDate || null,
      });
    } else {
      setError("Attach a file or paste text to queue offline.");
      return;
    }
    onQueuedOffline?.();
    onClose();
  };

  const handleExtract = async () => {
    setError(null);
    let sourceType: "file_path" | "clipboard_image" | "text" | "file_base64";
    let payload = "";
    let mimeType: string | null = null;
    let fileName: string | null = null;

    if (tab === "file") {
      if (webFile) {
        sourceType = "file_base64";
        payload = webFile.base64;
        mimeType = webFile.mimeType;
        fileName = webFile.name;
      } else if (filePath) {
        sourceType = "file_path";
        payload = filePath;
      } else {
        setError("Select or drop an image, PDF, or lecture audio file first.");
        return;
      }
    } else if (tab === "clipboard") {
      if (!clipboardBase64) {
        setError("No clipboard screenshot captured yet.");
        return;
      }
      sourceType = "clipboard_image";
      payload = clipboardBase64;
    } else {
      if (!rawText.trim()) {
        setError("Paste syllabus or assignment instructions first.");
        return;
      }
      sourceType = "text";
      payload = rawText.trim();
    }

    setExtracting(true);
    setProgress({ stage: "analyzing", percent: 25, message: "Preparing extraction..." });

    try {
      const result = await api.extractBrief({
        sourceType,
        payload,
        mimeType,
        fileName,
        activeFolderId: activeFolder?.id ?? null,
        recordingDate: recordingDate || null,
      });

      const aSel: Record<number, boolean> = {};
      const tSel: Record<string, boolean> = {};
      result.forEach((d, ai) => {
        aSel[ai] = true;
        d.tasks.forEach((_, ti) => {
          tSel[`${ai}-${ti}`] = true;
        });
      });
      setSelectedAssignments(aSel);
      setSelectedTasks(tSel);
      setDrafts(result);
    } catch (e) {
      setError(String(e));
    } finally {
      setExtracting(false);
    }
  };

  const handleCommit = async () => {
    if (!drafts) return;
    const filtered = drafts
      .map((d, ai) => {
        if (!selectedAssignments[ai]) return null;
        const tasks = d.tasks.filter((_, ti) => selectedTasks[`${ai}-${ti}`]);
        return { ...d, tasks };
      })
      .filter((d): d is ExtractionDraft => d !== null && d.tasks.length > 0);

    if (filtered.length === 0) {
      setError("Select at least one assignment and task to commit.");
      return;
    }

    setCommitting(true);
    setError(null);
    try {
      const ids = await api.commitExtractedBrief(filtered);
      await onCommitted(ids);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setCommitting(false);
    }
  };

  // Review Checklist View (Screen 06)
  if (drafts) {
    const selectedAssignCount = drafts.filter((_, ai) => selectedAssignments[ai]).length;
    const selectedTaskCount = drafts.reduce(
      (sum, d, ai) =>
        sum +
        (selectedAssignments[ai]
          ? d.tasks.filter((_, ti) => selectedTasks[`${ai}-${ti}`]).length
          : 0),
      0
    );

    return (
      <div
        className={`${closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-40 flex items-center justify-center p-4`}
        style={{ backgroundColor: "rgba(5, 7, 10, 0.65)" }}
      >
        <div
          className={`${closing ? "anim-modal-spring-out" : "anim-modal-spring"} w-full max-w-[780px] max-h-[90vh] flex flex-col rounded-xl border shadow-modal p-6 gap-4`}
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-default)",
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
                Review Extracted Assignments
              </h2>
              <div className="flex items-center gap-2 mt-1">
                {drafts[0]?.source_file && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono"
                    style={{
                      backgroundColor: "var(--color-status-audio-bg)",
                      color: "var(--color-status-audio-text)",
                    }}
                  >
                    <AudioWaveform className="w-3 h-3" />
                    {drafts[0].source_file}
                  </span>
                )}
                <span className="text-[11px] font-mono" style={{ color: "var(--color-text-secondary)" }}>
                  {drafts.length} assignment{drafts.length === 1 ? "" : "s"} ·{" "}
                  {drafts.reduce((s, d) => s + d.tasks.length, 0)} tasks detected
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded"
              style={{ color: "var(--color-text-muted)" }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {drafts.map((draft, ai) => {
              const checked = !!selectedAssignments[ai];
              return (
                <div
                  key={ai}
                  className="p-3.5 rounded-lg border space-y-2.5"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                    opacity: checked ? 1 : 0.55,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedAssignments((p) => ({ ...p, [ai]: e.target.checked }))
                        }
                      />
                      <span className="text-[11px] font-mono" style={{ color: "var(--color-text-secondary)" }}>
                        {draft.course_name} › {draft.topic_name}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                        style={{
                          backgroundColor: "var(--color-accent-subtle)",
                          color: "var(--color-accent-text)",
                        }}
                      >
                        {draft.matched_topic_id ? "Matched existing" : "+ New"}
                      </span>
                    </div>
                    {draft.assignment.due_date && (
                      <span className="text-[11px] font-mono" style={{ color: "var(--color-text-primary)" }}>
                        Due {draft.assignment.due_date}
                      </span>
                    )}
                  </div>

                  <input
                    value={draft.assignment.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDrafts((prev) =>
                        prev
                          ? prev.map((item, idx) =>
                              idx === ai
                                ? { ...item, assignment: { ...item.assignment, title: val } }
                                : item
                            )
                          : null
                      );
                    }}
                    className="w-full text-sm font-semibold bg-transparent outline-none"
                    style={{ color: "var(--color-text-primary)" }}
                  />

                  {draft.assignment.summary && (
                    <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                      {draft.assignment.summary}
                    </p>
                  )}

                  <div className="space-y-1.5">
                    {draft.tasks.map((task, ti) => {
                      const tKey = `${ai}-${ti}`;
                      const tChecked = !!selectedTasks[tKey];
                      return (
                        <div
                          key={tKey}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border"
                          style={{
                            backgroundColor: "var(--color-bg-surface)",
                            borderColor: "var(--color-border-subtle)",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={tChecked}
                            onChange={(e) =>
                              setSelectedTasks((p) => ({ ...p, [tKey]: e.target.checked }))
                            }
                          />
                          <input
                            value={task.title}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDrafts((prev) =>
                                prev
                                  ? prev.map((d, idx) =>
                                      idx === ai
                                        ? {
                                            ...d,
                                            tasks: d.tasks.map((tk, k) =>
                                              k === ti ? { ...tk, title: val } : tk
                                            ),
                                          }
                                        : d
                                    )
                                  : null
                              );
                            }}
                            className="flex-1 text-xs bg-transparent outline-none"
                            style={{ color: "var(--color-text-primary)" }}
                          />
                          <select
                            value={task.priority}
                            onChange={(e) => {
                              const val = e.target.value as Priority;
                              setDrafts((prev) =>
                                prev
                                  ? prev.map((d, idx) =>
                                      idx === ai
                                        ? {
                                            ...d,
                                            tasks: d.tasks.map((tk, k) =>
                                              k === ti ? { ...tk, priority: val } : tk
                                            ),
                                          }
                                        : d
                                    )
                                  : null
                              );
                            }}
                            className="text-[11px] font-medium bg-transparent outline-none"
                            style={{ color: "var(--color-text-secondary)" }}
                          >
                            <option value="High">High</option>
                            <option value="Medium">Medium</option>
                            <option value="Low">Low</option>
                          </select>
                          {task.due_date && (
                            <span className="text-[11px] font-mono" style={{ color: "var(--color-text-secondary)" }}>
                              {task.due_date}
                            </span>
                          )}
                          {task.source_timestamp && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono"
                              style={{
                                backgroundColor: "var(--color-status-audio-bg)",
                                color: "var(--color-status-audio-text)",
                              }}
                            >
                              <AudioWaveform className="w-2.5 h-2.5" />
                              {task.source_timestamp}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {error && (
            <p className="text-xs" style={{ color: "var(--color-status-high-text)" }}>
              {error}
            </p>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setDrafts(null)}
              className="text-xs font-medium"
              style={{ color: "var(--color-text-secondary)" }}
            >
              ← Back to input
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs font-medium"
                style={{ color: "var(--color-text-secondary)" }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={handleCommit}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: "var(--color-accent-primary)",
                  color: "var(--color-text-on-accent)",
                }}
              >
                {committing
                  ? "Committing..."
                  : `Commit ${selectedAssignCount} assignment${selectedAssignCount === 1 ? "" : "s"} (${selectedTaskCount} tasks)`}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Input & Processing View (Screen 05)
  const hasAudioAttached = tab === "file" && !!filePath && isAudioPath(filePath);

  return (
    <div
      className={`${closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-40 flex items-end md:items-center justify-center p-0 md:p-4`}
      style={{ backgroundColor: "rgba(5, 7, 10, 0.65)" }}
    >
      <div
        className={`${closing ? "anim-modal-responsive-out" : "anim-modal-responsive"} w-full max-w-[660px] max-h-[90dvh] overflow-y-auto rounded-t-[24px] md:rounded-xl border shadow-modal p-5 md:p-6 space-y-4`}
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-default)",
        }}
      >
        <div className="flex justify-center md:hidden -mt-1">
          <div className="w-9 h-1 rounded-full bg-line-strong" />
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Import Assignment Brief
            </h2>
            <p className="text-xs mt-1" style={{ color: "var(--color-text-secondary)" }}>
              Extract structured tasks from a screenshot, PDF, lecture audio recording, or pasted text.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded"
            style={{ color: "var(--color-text-muted)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Single Unified Active AI Key Switcher */}
        <AiKeySwitcher
          aiSettings={aiSettings}
          onSettingsChange={onAiSettingsChange}
          onManageKeys={onOpenSettings}
        />

        {/* Segmented Tabs */}
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-lg border"
          style={{
            backgroundColor: "var(--color-bg-chrome)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          {(
            [
              ["file", "File / Audio", Upload],
              ["clipboard", "Clipboard Snip (Ctrl+V)", Clipboard],
              ["text", "Paste Text", FileText],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium border transition-colors"
                style={{
                  backgroundColor: active ? "var(--color-bg-elevated)" : "transparent",
                  borderColor: active ? "var(--color-border-default)" : "transparent",
                  color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)",
                }}
              >
                <Icon
                  className="w-3.5 h-3.5"
                  style={{ color: active ? "var(--color-accent-text)" : "var(--color-text-muted)" }}
                />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        {tab === "file" && (
          <div
            onClick={handleBrowse}
            className="p-4 rounded-lg border cursor-pointer flex flex-col items-center justify-center gap-2.5 text-center transition-colors"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: filePath ? "var(--color-border-accent)" : "var(--color-border-default)",
            }}
          >
            {filePath ? (
              <div
                className="w-full p-2.5 rounded-lg border flex items-center gap-3 text-left"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-default)",
                }}
              >
                <div
                  className="p-2 rounded-md"
                  style={{
                    backgroundColor: isAudioPath(filePath)
                      ? "var(--color-status-audio-bg)"
                      : "var(--color-accent-subtle)",
                  }}
                >
                  {isAudioPath(filePath) ? (
                    <AudioWaveform
                      className="w-4 h-4"
                      style={{ color: "var(--color-status-audio-text)" }}
                    />
                  ) : (
                    <FileText
                      className="w-4 h-4"
                      style={{ color: "var(--color-accent-text)" }}
                    />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium truncate" style={{ color: "var(--color-text-primary)" }}>
                    {fileNameFromPath(filePath)}
                  </div>
                  <div className="text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                    {isAudioPath(filePath)
                      ? "Audio recording · Gemini Files API supported"
                      : "Document / Image ready"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFilePath(null);
                  }}
                  className="text-xs font-medium"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  Remove
                </button>
              </div>
            ) : (
              <div className="py-4 space-y-1">
                <Upload className="w-5 h-5 mx-auto" style={{ color: "var(--color-accent-text)" }} />
                <div className="text-xs font-medium" style={{ color: "var(--color-text-primary)" }}>
                  Drop a file here or click to browse
                </div>
              </div>
            )}
            <p className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
              Supports PNG, JPG, WebP, PDF, MP3, M4A, WAV, OGG, FLAC (up to 2 GB / 9.5 hrs)
            </p>
          </div>
        )}

        {tab === "clipboard" && (
          <div
            className="p-4 rounded-lg border flex flex-col items-center justify-center gap-3 min-h-[130px]"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-default)",
            }}
          >
            {clipboardBase64 ? (
              <div className="w-full space-y-2">
                <img
                  src={`data:image/png;base64,${clipboardBase64}`}
                  alt="Clipboard snip"
                  className="max-h-40 mx-auto rounded border"
                  style={{ borderColor: "var(--color-border-subtle)" }}
                />
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={handleCaptureClipboard}
                    className="text-xs font-medium"
                    style={{ color: "var(--color-accent-text)" }}
                  >
                    Re-capture Clipboard (Ctrl+V)
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  Take a screenshot with Win + Shift + S, then click below or press Ctrl + V.
                </p>
                <button
                  type="button"
                  onClick={handleCaptureClipboard}
                  className="px-3 py-1.5 rounded-md border text-xs font-medium"
                  style={{
                    backgroundColor: "var(--color-bg-surface)",
                    borderColor: "var(--color-border-default)",
                    color: "var(--color-text-primary)",
                  }}
                >
                  Read Clipboard Image
                </button>
              </>
            )}
          </div>
        )}

        {tab === "text" && (
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={5}
            placeholder="Paste syllabus, rubric, or LMS assignment instructions here..."
            className="w-full p-3 rounded-lg border text-xs leading-relaxed resize-none outline-none"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-primary)",
            }}
          />
        )}

        {/* Context Row (Recording Date revealed progressively when audio is attached) */}
        <div className={`grid gap-3 ${hasAudioAttached ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
          <div className="space-y-1">
            <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
              Target Folder
            </label>
            <div
              className="px-3 py-2 rounded-md border text-xs truncate"
              style={{
                backgroundColor: "var(--color-bg-chrome)",
                borderColor: "var(--color-border-subtle)",
                color: "var(--color-text-primary)",
              }}
            >
              {activeFolder ? `${activeFolder.name} (Auto-match)` : "All Courses (Auto-detect)"}
            </div>
          </div>

          {hasAudioAttached && (
            <div className="space-y-1">
              <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
                Recording Date (for relative deadlines)
              </label>
              <input
                type="date"
                value={recordingDate}
                onChange={(e) => setRecordingDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none"
                style={{
                  backgroundColor: "var(--color-bg-chrome)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
          )}
        </div>

        {/* Live Progress */}
        {extracting && progress && (
          <div
            className="p-3 rounded-lg border space-y-2"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5" style={{ color: "var(--color-accent-text)" }}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {progress.message}
              </span>
              <span style={{ color: "var(--color-text-muted)" }}>{progress.percent}%</span>
            </div>
            <div className="w-full h-1 rounded-full overflow-hidden" style={{ backgroundColor: "var(--color-bg-elevated)" }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${progress.percent}%`,
                  backgroundColor: "var(--color-accent-primary)",
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl border border-danger-border bg-danger-bg space-y-2.5">
            <div className="text-xs font-bold text-danger-ink">
              Could not extract from brief
            </div>
            <p className="text-xs text-ink leading-relaxed">
              {error} Your attached file or text is still here so you will not lose your work.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenSettings}
                className="pressable px-3 py-1.5 rounded-lg bg-teal text-on-brand text-xs font-bold"
              >
                Edit API Key
              </button>
              <button
                type="button"
                onClick={() => void handleExtract()}
                className="pressable px-3 py-1.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink hover:bg-muted"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium"
              style={{ color: "var(--color-text-secondary)" }}
            >
              Cancel
            </button>
            {isOffline && !isTauri() ? (
              <button
                type="button"
                onClick={handleQueueOffline}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--accent-lemon)",
                  color: "#1f1900",
                }}
              >
                Queue Brief Offline
              </button>
            ) : (
              <button
                type="button"
                disabled={extracting || !!needsKey}
                onClick={handleExtract}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: "var(--color-accent-primary)",
                  color: "var(--color-text-on-accent)",
                }}
              >
                {extracting ? "Extracting…" : "Extract Tasks"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
