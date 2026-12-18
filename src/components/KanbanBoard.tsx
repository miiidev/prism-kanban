import { useEffect, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  defaultDropAnimationSideEffects,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronUp, Plus, Trash2 } from "lucide-react";
import type { BoardData, Column, Task } from "../types";
import { TaskCard, TaskCardOverlay } from "./TaskCard";

const dropAnimation: DropAnimation = {
  duration: 180,
  easing: "cubic-bezier(0.2, 0, 0, 1)",
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: {
        opacity: "0.35",
      },
    },
  }),
};

interface KanbanBoardProps {
  board: BoardData;
  onMoveTask: (taskId: string, targetColumnId: string, newSortOrder: number) => Promise<void>;
  onCreateTask: (folderId: string, columnId: string, title: string) => Promise<void>;
  onToggleDone: (task: Task) => Promise<void>;
  onCyclePriority: (task: Task) => Promise<void>;
  onRenameTask: (task: Task, newTitle: string) => Promise<void>;
  onSelectTask: (task: Task) => void;
  onStartFocus?: (task: Task) => void;
  onCreateColumn: (folderId: string, name: string) => Promise<void>;
  onDeleteColumn: (columnId: string) => Promise<void>;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${months[m] ?? parts[1]} ${d}`;
}

function DroppableColumn({
  column,
  tasks,
  isRollup,
  isActiveDropTarget,
  onCreateTask,
  onDeleteColumn,
  onSelectTask,
  onToggleDone,
  onCyclePriority,
  onRenameTask,
  onStartFocus,
  folderId,
}: {
  column: Column;
  tasks: Task[];
  isRollup: boolean;
  isActiveDropTarget: boolean;
  folderId: string;
  onCreateTask: (folderId: string, columnId: string, title: string) => Promise<void>;
  onDeleteColumn: (columnId: string) => Promise<void>;
  onSelectTask: (task: Task) => void;
  onToggleDone: (task: Task) => Promise<void>;
  onCyclePriority: (task: Task) => Promise<void>;
  onRenameTask: (task: Task, newTitle: string) => Promise<void>;
  onStartFocus?: (task: Task) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [confirmDeleteCol, setConfirmDeleteCol] = useState(false);
  const { setNodeRef, isOver } = useDroppable({ id: column.id, data: { type: "column", column } });

  const isDoneCol = column.name.toLowerCase() === "done";
  const isDefaultCol = ["to do", "doing", "done"].includes(column.name.toLowerCase());
  const highlighted = isOver || isActiveDropTarget;

  const submitTask = async () => {
    if (!title.trim()) return;
    await onCreateTask(folderId, column.id, title.trim());
    setTitle("");
    setAdding(false);
  };

  return (
    <div
      ref={setNodeRef}
      className="flex-1 min-w-[290px] max-w-[440px] flex flex-col rounded-lg border p-3 max-h-full transition-colors"
      style={{
        backgroundColor: highlighted ? "var(--color-accent-subtle)" : "var(--color-bg-chrome)",
        borderColor: highlighted ? "var(--color-border-accent)" : "var(--color-border-subtle)",
      }}
    >
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
            {column.name}
          </h3>
          <span
            className="px-1.5 py-0.5 rounded-full text-[11px] font-mono"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              color: "var(--color-text-secondary)",
            }}
          >
            {tasks.length}
          </span>
        </div>

        {!isRollup && !isDefaultCol && (
          confirmDeleteCol ? (
            <div className="anim-popover flex items-center gap-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteCol(false)}
                className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-line bg-surface text-ink-secondary"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteCol(false);
                  void onDeleteColumn(column.id);
                }}
                className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-danger text-white"
              >
                Delete
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDeleteCol(true)}
              className="p-1 rounded opacity-60 hover:opacity-100"
              style={{ color: "var(--color-status-high-text)" }}
              title="Delete column"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )
        )}
      </div>

      <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              isDone={isDoneCol}
              showOrigin={isRollup}
              onSelect={onSelectTask}
              onToggleDone={onToggleDone}
              onCyclePriority={onCyclePriority}
              onRename={onRenameTask}
              onStartFocus={onStartFocus}
            />
          ))}
        </SortableContext>
      </div>

      {!isRollup && (
        <div className="mt-2.5 pt-1">
          {adding ? (
            <div className="anim-popover space-y-1.5">
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitTask();
                  if (e.key === "Escape") {
                    setAdding(false);
                    setTitle("");
                  }
                }}
                placeholder="Task title..."
                className="w-full px-2.5 py-1.5 text-xs rounded-md border outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-accent)",
                  color: "var(--color-text-primary)",
                }}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="text-xs px-2 py-1"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submitTask}
                  className="text-xs px-2.5 py-1 rounded font-medium"
                  style={{
                    backgroundColor: "var(--color-accent-primary)",
                    color: "var(--color-text-on-accent)",
                  }}
                >
                  Add
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="pressable w-full flex items-center gap-1.5 px-1.5 py-1.5 rounded text-xs transition-colors hover:brightness-125"
              style={{ color: "var(--color-text-muted)" }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add task</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function KanbanBoard({
  board,
  onMoveTask,
  onCreateTask,
  onToggleDone,
  onCyclePriority,
  onRenameTask,
  onSelectTask,
  onStartFocus,
  onCreateColumn,
  onDeleteColumn,
}: KanbanBoardProps) {
  const [bannerCollapsed, setBannerCollapsed] = useState(false);
  const [topicFilter, setTopicFilter] = useState<string | null>(null);
  const [addingCol, setAddingCol] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [localTasks, setLocalTasks] = useState<Task[]>(board.tasks);
  const [activeDragTask, setActiveDragTask] = useState<Task | null>(null);
  const [overColumnId, setOverColumnId] = useState<string | null>(null);

  const isDraggingRef = useRef(false);
  const pendingMoveRef = useRef(false);
  const dragOriginRef = useRef<{ taskId: string; columnId: string; index: number } | null>(null);

  useEffect(() => {
    if (!isDraggingRef.current && !pendingMoveRef.current) {
      setLocalTasks(board.tasks);
    }
  }, [board.tasks]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  const filteredTasks =
    board.is_rollup && topicFilter
      ? localTasks.filter((t) =>
          t.origin_path?.toLowerCase().startsWith(topicFilter.toLowerCase())
        )
      : localTasks;

  const doneCount = filteredTasks.filter(
    (t) => t.column_name?.toLowerCase() === "done"
  ).length;

  const handleDragStart = (event: DragStartEvent) => {
    const draggedId = String(event.active.id);
    const t = localTasks.find((x) => x.id === draggedId);
    if (!t) return;
    const colIndex = filteredTasks
      .filter((x) => x.column_id === t.column_id)
      .findIndex((x) => x.id === draggedId);
    dragOriginRef.current = { taskId: draggedId, columnId: t.column_id, index: colIndex };
    isDraggingRef.current = true;
    setActiveDragTask(t);
    setOverColumnId(t.column_id);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    const overCol = board.columns.find((c) => c.id === overId);
    const overTask = overCol ? undefined : localTasks.find((t) => t.id === overId);
    const targetColId = overCol ? overCol.id : overTask?.column_id;
    if (!targetColId) return;

    const targetCol = board.columns.find((c) => c.id === targetColId);
    if (!targetCol) return;

    setOverColumnId(targetColId);

    setLocalTasks((prev) => {
      const activeTask = prev.find((t) => t.id === activeId);
      if (!activeTask || activeTask.column_id === targetColId) return prev;

      const withoutActive = prev.filter((t) => t.id !== activeId);
      const updatedTask: Task = {
        ...activeTask,
        column_id: targetColId,
        column_name: targetCol.name,
      };

      const targetColTasks = withoutActive.filter((t) => t.column_id === targetColId);
      let insertAtInCol = targetColTasks.length;

      if (overTask) {
        const overIdx = targetColTasks.findIndex((t) => t.id === overTask.id);
        if (overIdx >= 0) {
          const translated = active.rect.current.translated;
          const isBelowOver =
            translated != null &&
            translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2;
          insertAtInCol = overIdx + (isBelowOver ? 1 : 0);
        }
      }

      if (targetColTasks.length === 0 || insertAtInCol >= targetColTasks.length) {
        return [...withoutActive, updatedTask];
      }

      const anchorTask = targetColTasks[insertAtInCol];
      const anchorGlobalIdx = withoutActive.findIndex((t) => t.id === anchorTask.id);
      if (anchorGlobalIdx < 0) return [...withoutActive, updatedTask];

      return [
        ...withoutActive.slice(0, anchorGlobalIdx),
        updatedTask,
        ...withoutActive.slice(anchorGlobalIdx),
      ];
    });
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    isDraggingRef.current = false;
    setActiveDragTask(null);
    setOverColumnId(null);
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;

    const { active, over } = event;
    if (!over) {
      setLocalTasks(board.tasks);
      return;
    }

    const draggedId = String(active.id);
    const overId = String(over.id);

    let nextTasks = localTasks;
    const activeTask = localTasks.find((t) => t.id === draggedId);
    if (!activeTask) {
      setLocalTasks(board.tasks);
      return;
    }

    if (draggedId !== overId) {
      const overTask = localTasks.find((t) => t.id === overId);
      if (overTask && overTask.column_id === activeTask.column_id) {
        const colId = activeTask.column_id;
        const colTasks = localTasks.filter((t) => t.column_id === colId);
        const oldIdx = colTasks.findIndex((t) => t.id === draggedId);
        const newIdx = colTasks.findIndex((t) => t.id === overId);
        if (oldIdx >= 0 && newIdx >= 0 && oldIdx !== newIdx) {
          const reorderedCol = arrayMove(colTasks, oldIdx, newIdx);
          let cursor = 0;
          nextTasks = localTasks.map((t) =>
            t.column_id === colId ? reorderedCol[cursor++] : t
          );
          setLocalTasks(nextTasks);
        }
      }
    }

    const targetColId = activeTask.column_id;
    const visibleColTasks = (
      board.is_rollup && topicFilter
        ? nextTasks.filter((t) =>
            t.origin_path?.toLowerCase().startsWith(topicFilter.toLowerCase())
          )
        : nextTasks
    ).filter((t) => t.column_id === targetColId);
    const finalIndex = Math.max(
      0,
      visibleColTasks.findIndex((t) => t.id === draggedId)
    );

    if (origin && origin.columnId === targetColId && origin.index === finalIndex) {
      return;
    }

    pendingMoveRef.current = true;
    try {
      await onMoveTask(draggedId, targetColId, finalIndex);
    } catch {
      setLocalTasks(board.tasks);
    } finally {
      pendingMoveRef.current = false;
    }
  };

  const handleDragCancel = () => {
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setActiveDragTask(null);
    setOverColumnId(null);
    setLocalTasks(board.tasks);
  };

  const submitNewCol = async () => {
    if (!newColName.trim()) return;
    await onCreateColumn(board.folder.id, newColName.trim());
    setNewColName("");
    setAddingCol(false);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Assignment Summary Banner OR Topic Filter Bar */}
      {!board.is_rollup ? (
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between gap-4"
          style={{
            backgroundColor: "var(--color-bg-chrome)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          <div className="min-w-0 flex-1 max-w-xl space-y-1.5">
            <h1 className="text-sm font-semibold truncate" style={{ color: "var(--color-text-primary)" }}>
              {board.folder.name}
            </h1>
            {!bannerCollapsed && board.folder.summary && (
              <p className="text-xs truncate" style={{ color: "var(--color-text-secondary)" }}>
                {board.folder.summary}
              </p>
            )}
            {filteredTasks.length > 0 && (
              <div className="w-full max-w-xs h-1.5 rounded-full bg-surface overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal transition-all duration-300"
                  style={{ width: `${Math.round((doneCount / filteredTasks.length) * 100)}%` }}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {board.folder.due_date && (
              <span
                className="px-2 py-1 rounded-md border text-[11px] font-mono"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              >
                Due {formatShortDate(board.folder.due_date)}
              </span>
            )}
            <span
              className="px-2 py-1 rounded-md text-[11px] font-mono font-semibold"
              style={{
                backgroundColor: "var(--color-accent-subtle)",
                color: "var(--color-accent-text)",
              }}
            >
              {doneCount}/{filteredTasks.length} done{filteredTasks.length > 0 ? ` · ${Math.round((doneCount / filteredTasks.length) * 100)}%` : ""}
            </span>
            <button
              type="button"
              onClick={() => setBannerCollapsed((v) => !v)}
              className="pressable p-1 rounded transition-colors hover:brightness-110"
              style={{ color: "var(--color-text-muted)" }}
            >
              <ChevronUp
                className={`w-4 h-4 transition-transform duration-200 ${
                  bannerCollapsed ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>
        </div>
      ) : (
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between gap-3 overflow-x-auto"
          style={{
            backgroundColor: "var(--color-bg-chrome)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTopicFilter(null)}
              className="px-2.5 py-1 rounded-full border text-xs font-medium whitespace-nowrap"
              style={{
                backgroundColor:
                  topicFilter === null ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
                borderColor:
                  topicFilter === null ? "var(--color-border-accent)" : "var(--color-border-subtle)",
                color:
                  topicFilter === null ? "var(--color-accent-text)" : "var(--color-text-secondary)",
              }}
            >
              All Topics ({board.tasks.length})
            </button>
            {board.child_topics.map((tp) => {
              const active = topicFilter === tp.name;
              return (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => setTopicFilter(active ? null : tp.name)}
                  className="px-2.5 py-1 rounded-full border text-xs font-medium whitespace-nowrap"
                  style={{
                    backgroundColor: active
                      ? "var(--color-accent-subtle)"
                      : "var(--color-bg-surface)",
                    borderColor: active
                      ? "var(--color-border-accent)"
                      : "var(--color-border-subtle)",
                    color: active ? "var(--color-accent-text)" : "var(--color-text-secondary)",
                  }}
                >
                  {tp.name} · {tp.done_tasks}/{tp.total_tasks}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] font-mono shrink-0" style={{ color: "var(--color-text-muted)" }}>
            Aggregated Roll-Up View
          </span>
        </div>
      )}

      {/* Kanban Columns */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="flex-1 flex gap-4 p-4 overflow-x-auto min-h-0">
          {board.columns.map((col) => (
            <DroppableColumn
              key={col.id}
              column={col}
              tasks={filteredTasks.filter((t) => t.column_id === col.id)}
              isRollup={board.is_rollup}
              isActiveDropTarget={
                activeDragTask !== null &&
                overColumnId === col.id &&
                activeDragTask.column_id !== col.id
              }
              folderId={board.folder.id}
              onCreateTask={onCreateTask}
              onDeleteColumn={onDeleteColumn}
              onSelectTask={onSelectTask}
              onToggleDone={onToggleDone}
              onCyclePriority={onCyclePriority}
              onRenameTask={onRenameTask}
              onStartFocus={onStartFocus}
            />
          ))}

          {!board.is_rollup && (
            <div className="shrink-0">
              {addingCol ? (
                <div
                  className="anim-popover w-56 p-3 rounded-lg border space-y-2"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-accent)",
                  }}
                >
                  <input
                    autoFocus
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitNewCol();
                      if (e.key === "Escape") setAddingCol(false);
                    }}
                    placeholder="Column name..."
                    className="w-full px-2.5 py-1.5 text-xs rounded border outline-none"
                    style={{
                      backgroundColor: "var(--color-bg-surface)",
                      borderColor: "var(--color-border-default)",
                      color: "var(--color-text-primary)",
                    }}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingCol(false)}
                      className="text-xs px-2 py-1"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={submitNewCol}
                      className="text-xs px-2.5 py-1 rounded font-medium"
                      style={{
                        backgroundColor: "var(--color-accent-primary)",
                        color: "var(--color-text-on-accent)",
                      }}
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingCol(true)}
                  className="pressable w-11 h-32 rounded-lg border border-dashed flex items-center justify-center transition-colors hover:border-[var(--color-border-strong)]"
                  style={{
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-muted)",
                  }}
                  title="Add custom column"
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>

        <DragOverlay dropAnimation={dropAnimation}>
          {activeDragTask ? (
            <div className="w-[340px] opacity-95">
              <TaskCardOverlay
                task={activeDragTask}
                isDone={
                  board.columns
                    .find((c) => c.id === overColumnId)
                    ?.name.toLowerCase() === "done"
                }
                showOrigin={board.is_rollup}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
