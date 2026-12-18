import { useEffect, useState } from "react";
import {
  ChevronRight,
  Folder,
  FolderOpen,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useModalPresence } from "../lib/useAnimatedPresence";
import type { FolderKind, FolderNode } from "../types";

interface FolderDrawerProps {
  open: boolean;
  tree: FolderNode[];
  activeFolderId: string | null;
  onClose: () => void;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder: (parentId: string | null, name: string, kind: FolderKind) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
}

export function FolderDrawer({
  open,
  tree,
  activeFolderId,
  onClose,
  onSelectFolder,
  onCreateFolder,
  onDeleteFolder,
}: FolderDrawerProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [creatingFor, setCreatingFor] = useState<{
    parentId: string | null;
    kind: FolderKind;
  } | null>(null);
  const [newName, setNewName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const { mounted, closing } = useModalPresence(open, 170);

  useEffect(() => {
    const next: Record<string, boolean> = {};
    for (const c of tree) {
      next[c.id] = true;
      for (const t of c.children) {
        next[t.id] = true;
      }
    }
    setExpanded((prev) => ({ ...next, ...prev }));
  }, [tree]);

  if (!mounted) return null;

  const submitCreate = async () => {
    if (!creatingFor || !newName.trim()) return;
    await onCreateFolder(creatingFor.parentId, newName.trim(), creatingFor.kind);
    setNewName("");
    setCreatingFor(null);
  };

  const renderNode = (node: FolderNode, depth: number) => {
    const isActive = node.id === activeFolderId;
    const isExpanded = !!expanded[node.id];
    const hasChildren = node.children.length > 0 || node.kind !== "assignment";
    const childKind: FolderKind = node.kind === "course" ? "topic" : "assignment";

    return (
      <div key={node.id}>
        <div
          className="group flex items-center gap-1.5 px-2 py-1.5 rounded-md cursor-pointer transition-colors"
          style={{
            paddingLeft: `${8 + depth * 14}px`,
            backgroundColor: isActive ? "var(--color-accent-subtle)" : "transparent",
          }}
          onClick={() => {
            onSelectFolder(node.id);
            onClose();
          }}
        >
          {node.kind !== "assignment" ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((p) => ({ ...p, [node.id]: !isExpanded }));
              }}
              className="p-0.5 rounded hover:brightness-125"
              style={{ color: "var(--color-text-muted)" }}
            >
              <ChevronRight
                className={`w-3 h-3 transition-transform duration-150 ${isExpanded ? "rotate-90" : ""}`}
              />
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}

          {isExpanded && node.kind !== "assignment" ? (
            <FolderOpen
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: isActive ? "var(--color-accent-text)" : "var(--color-text-secondary)" }}
            />
          ) : (
            <Folder
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: isActive ? "var(--color-accent-text)" : "var(--color-text-secondary)" }}
            />
          )}

          <span
            className="text-xs truncate flex-1"
            style={{
              color: isActive ? "var(--color-accent-text)" : "var(--color-text-primary)",
              fontWeight: isActive ? 500 : 400,
            }}
          >
            {node.name}
          </span>

          <div className={`${confirmDeleteId === node.id ? "flex" : "hidden group-hover:flex"} items-center gap-1`}>
            {confirmDeleteId === node.id ? (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(null);
                  }}
                  className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-line bg-surface text-ink-secondary"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(null);
                    void onDeleteFolder(node.id);
                  }}
                  className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-danger text-white"
                >
                  Delete
                </button>
              </>
            ) : (
              <>
                {node.kind !== "assignment" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpanded((p) => ({ ...p, [node.id]: true }));
                      setCreatingFor({ parentId: node.id, kind: childKind });
                    }}
                    className="p-0.5 rounded"
                    style={{ color: "var(--color-text-secondary)" }}
                    title={`Add ${childKind}`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(node.id);
                  }}
                  className="p-0.5 rounded"
                  style={{ color: "var(--color-status-high-text)" }}
                  title="Delete folder"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}
          </div>

          <span
            className="text-[11px] font-mono shrink-0 group-hover:hidden"
            style={{ color: isActive ? "var(--color-accent-text)" : "var(--color-text-muted)" }}
          >
            {node.done_tasks}/{node.total_tasks}
          </span>
        </div>

        {creatingFor && creatingFor.parentId === node.id && (
          <div
            className="flex items-center gap-1 py-1 pr-2"
            style={{ paddingLeft: `${24 + (depth + 1) * 14}px` }}
          >
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitCreate();
                if (e.key === "Escape") setCreatingFor(null);
              }}
              placeholder={`New ${creatingFor.kind}...`}
              className="w-full px-2 py-1 text-xs rounded border outline-none"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-accent)",
                color: "var(--color-text-primary)",
              }}
            />
          </div>
        )}

        {hasChildren && isExpanded && (
          <div>{node.children.map((ch) => renderNode(ch, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className={`fixed inset-0 top-11 z-30 flex ${closing ? "pointer-events-none" : ""}`}>
      <div
        className={`${closing ? "anim-drawer-left-out" : "anim-drawer-left"} w-[280px] h-full flex flex-col border-r shadow-overlay`}
        style={{
          backgroundColor: "var(--color-bg-chrome)",
          borderColor: "var(--color-border-default)",
        }}
      >
        <div className="flex items-center justify-between px-3 py-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Workspace
            </span>
            <kbd
              className="px-1.5 py-0.5 text-[10px] font-mono rounded border"
              style={{
                backgroundColor: "var(--color-bg-elevated)",
                borderColor: "var(--color-border-default)",
                color: "var(--color-text-secondary)",
              }}
            >
              B
            </kbd>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:brightness-125"
            style={{ color: "var(--color-text-muted)" }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
          <div
            onClick={() => {
              onSelectFolder(null);
              onClose();
            }}
            className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors"
            style={{
              backgroundColor: activeFolderId === null ? "var(--color-accent-subtle)" : "transparent",
            }}
          >
            <Folder
              className="w-3.5 h-3.5"
              style={{
                color: activeFolderId === null ? "var(--color-accent-text)" : "var(--color-text-secondary)",
              }}
            />
            <span
              className="text-xs font-medium"
              style={{
                color: activeFolderId === null ? "var(--color-accent-text)" : "var(--color-text-primary)",
              }}
            >
              All Courses
            </span>
          </div>

          {tree.map((node) => renderNode(node, 0))}

          {creatingFor && creatingFor.parentId === null && (
            <div className="px-2 py-1">
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitCreate();
                  if (e.key === "Escape") setCreatingFor(null);
                }}
                placeholder="New course name..."
                className="w-full px-2 py-1.5 text-xs rounded border outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-accent)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
          )}
        </div>

        <div className="p-3 border-t space-y-1.5" style={{ borderColor: "var(--color-border-subtle)" }}>
          <button
            type="button"
            onClick={() => setCreatingFor({ parentId: null, kind: "course" })}
            className="w-full py-1.5 px-3 rounded-md text-xs font-medium transition-opacity hover:opacity-90"
            style={{
              backgroundColor: "var(--color-accent-primary)",
              color: "var(--color-text-on-accent)",
            }}
          >
            + New Course
          </button>
          <p className="text-[11px] text-center" style={{ color: "var(--color-text-muted)" }}>
            Auto-closes on destination select
          </p>
        </div>
      </div>

      <div
        className={`${closing ? "anim-backdrop-out" : "anim-backdrop"} flex-1 h-full`}
        style={{ backgroundColor: "rgba(5, 7, 10, 0.55)" }}
        onClick={onClose}
      />
    </div>
  );
}
