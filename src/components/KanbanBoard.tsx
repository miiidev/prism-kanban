import { useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import type { BoardData, Column, Task } from "../types";
import { TaskCard } from "./TaskCard";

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

function DroppableColumn({
  column,
  tasks,
  isRollup,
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
  const { setNodeRef } = useDroppable({ id: column.id, data: { type: "column", column } });

  const isDoneCol = column.name.toLowerCase() === "done";
  const isDefaultCol = ["to do", "doing", "done"].includes(column.name.toLowerCase());

  const submitTask = async () => {
    if (!title.trim()) return;
    await onCreateTask(folderId, column.id, title.trim());
    setTitle("");
    setAdding(false);
  };

  return (
    <div
      ref={setNodeRef}
      className="flex-1 min-w-[290px] max-w-[440px] flex flex-col rounded-lg border p-3 max-h-full"
      style={{
        backgroundColor: "var(--color-bg-chrome)",
        borderColor: "var(--color-border-subtle)",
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
          <button
            type="button"
            onClick={() => onDeleteColumn(column.id)}
            className="p-1 rounded opacity-60 hover:opacity-100"
            style={{ color: "var(--color-status-high-text)" }}
            title="Delete column"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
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
            <div className="space-y-1.5">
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
              className="w-full flex items-center gap-1.5 px-1.5 py-1.5 rounded text-xs transition-colors hover:brightness-125"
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
  const [activeDragTask, setActiveDragTask] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  const filteredTasks =
    board.is_rollup && topicFilter
      ? board.tasks.filter((t) =>
          t.origin_path?.toLowerCase().startsWith(topicFilter.toLowerCase())
        )
      : board.tasks;

  const doneCount = filteredTasks.filter(
    (t) => t.column_name?.toLowerCase() === "done"
  ).length;

  const handleDragStart = (event: DragStartEvent) => {
    const t = board.tasks.find((x) => x.id === event.active.id);
    if (t) setActiveDragTask(t);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDragTask(null);
    const { active, over } = event;
    if (!over) return;

    const draggedId = String(active.id);
    const overId = String(over.id);
    if (draggedId === overId) return;

    const overTask = board.tasks.find((t) => t.id === overId);
    const targetColId = overTask ? overTask.column_id : overId;
    const colTasks = filteredTasks.filter((t) => t.column_id === targetColId && t.id !== draggedId);

    const newIndex = overTask
      ? Math.max(0, colTasks.findIndex((t) => t.id === overTask.id))
      : colTasks.length;

    await onMoveTask(draggedId, targetColId, newIndex);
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
          <div className="min-w-0">
            <h1 className="text-sm font-semibold truncate" style={{ color: "var(--color-text-primary)" }}>
              {board.folder.name}
            </h1>
            {!bannerCollapsed && board.folder.summary && (
              <p className="text-xs truncate mt-0.5" style={{ color: "var(--color-text-secondary)" }}>
                {board.folder.summary}
              </p>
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
                Due {board.folder.due_date}
              </span>
            )}
            <span
              className="px-2 py-1 rounded-md text-[11px] font-mono"
              style={{
                backgroundColor: "var(--color-accent-subtle)",
                color: "var(--color-accent-text)",
              }}
            >
              {doneCount}/{filteredTasks.length} done
            </span>
            <button
              type="button"
              onClick={() => setBannerCollapsed((v) => !v)}
              className="p-1 rounded"
              style={{ color: "var(--color-text-muted)" }}
            >
              {bannerCollapsed ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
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
        onDragEnd={handleDragEnd}
      >
        <div className="flex-1 flex gap-4 p-4 overflow-x-auto min-h-0">
          {board.columns.map((col) => (
            <DroppableColumn
              key={col.id}
              column={col}
              tasks={filteredTasks.filter((t) => t.column_id === col.id)}
              isRollup={board.is_rollup}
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
                  className="w-56 p-3 rounded-lg border space-y-2"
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
                  className="w-11 h-32 rounded-lg border border-dashed flex items-center justify-center transition-colors hover:border-[var(--color-border-strong)]"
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

        <DragOverlay>
          {activeDragTask ? (
            <div className="w-[340px] opacity-95">
              <TaskCard
                task={activeDragTask}
                isDone={false}
                showOrigin={board.is_rollup}
                onSelect={() => {}}
                onToggleDone={() => {}}
                onCyclePriority={() => {}}
                onRename={() => {}}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
