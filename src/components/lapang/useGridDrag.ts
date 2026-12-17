import React, { useEffect, useRef, useState } from "react";
import type { WeekdayIndex } from "../../lib/lapang/dates";
import { minutesToTime, timeToMinutes } from "../../lib/lapang/schedule/time";
import type { ClassBlock } from "../../lib/lapang/schedule/types";
import { computeDragTarget, type HourRange } from "../../lib/lapang/timetable/weeklyGrid";

const DRAG_THRESHOLD_PX = 6;
const EDGE_ZONE_PX = 36;
const EDGE_SCROLL_STEP_PX = 7;

export interface GridDragState {
  id: string;
  days: WeekdayIndex[];
  pointerId: number;
  startX: number;
  startY: number;
  startScrollLeft: number;
  origDayPos: number;
  origStartMin: number;
  origEndMin: number;
  dayPos: number;
  deltaMin: number;
  moved: boolean;
}

interface Params {
  isEditing: boolean;
  days: WeekdayIndex[];
  pitch: number;
  pxPerHour: number;
  range: HourRange;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  onOpen: (cls: ClassBlock) => void;
  onMove: (
    cls: ClassBlock,
    next: { day: WeekdayIndex; start: string; end: string }
  ) => void;
}

export function useGridDrag({
  isEditing,
  days,
  pitch,
  pxPerHour,
  range,
  scrollerRef,
  onOpen,
  onMove,
}: Params) {
  const [drag, setDrag] = useState<GridDragState | null>(null);
  const dragRef = useRef<GridDragState | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const edgeDirRef = useRef<-1 | 0 | 1>(0);
  const rafRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const [prevIsEditing, setPrevIsEditing] = useState(isEditing);
  if (prevIsEditing !== isEditing) {
    setPrevIsEditing(isEditing);
    if (!isEditing) setDrag(null);
  }

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  function nextState(base: GridDragState): GridDragState {
    const scrollLeft = scrollerRef.current?.scrollLeft ?? 0;
    const dx = pointerRef.current.x - base.startX + (scrollLeft - base.startScrollLeft);
    const dy = pointerRef.current.y - base.startY;
    const target = computeDragTarget({
      dx,
      dy,
      origDayPos: base.origDayPos,
      dayCount: base.days.length,
      origStartMin: base.origStartMin,
      origEndMin: base.origEndMin,
      pxPerHour,
      colWidth: pitch,
      range,
    });
    return { ...base, ...target, moved: true };
  }

  function edgeLoop() {
    const scroller = scrollerRef.current;
    const current = dragRef.current;
    if (!scroller || !current || edgeDirRef.current === 0) {
      rafRef.current = null;
      return;
    }
    scroller.scrollLeft += edgeDirRef.current * EDGE_SCROLL_STEP_PX;
    setDrag(nextState(current));
    rafRef.current = requestAnimationFrame(edgeLoop);
  }

  function updateEdge(clientX: number) {
    const rect = scrollerRef.current?.getBoundingClientRect();
    if (!rect) return;
    edgeDirRef.current =
      clientX > rect.right - EDGE_ZONE_PX ? 1 : clientX < rect.left + EDGE_ZONE_PX / 2 ? -1 : 0;
    if (edgeDirRef.current !== 0 && rafRef.current === null) {
      rafRef.current = requestAnimationFrame(edgeLoop);
    }
  }

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>, cls: ClassBlock) {
    if (!isEditing || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = { x: e.clientX, y: e.clientY };
    const dayPos = days.indexOf(cls.day);
    setDrag({
      id: cls.id,
      days,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: scrollerRef.current?.scrollLeft ?? 0,
      origDayPos: dayPos,
      origStartMin: timeToMinutes(cls.start),
      origEndMin: timeToMinutes(cls.end),
      dayPos,
      deltaMin: 0,
      moved: false,
    });
  }

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    pointerRef.current = { x: e.clientX, y: e.clientY };
    const moved =
      drag.moved ||
      Math.abs(e.clientX - drag.startX) >= DRAG_THRESHOLD_PX ||
      Math.abs(e.clientY - drag.startY) >= DRAG_THRESHOLD_PX;
    if (!moved) return;
    const next = nextState(drag);
    if (!drag.moved || next.dayPos !== drag.dayPos || next.deltaMin !== drag.deltaMin) {
      setDrag(next);
    }
    updateEdge(e.clientX);
  }

  function stopEdgeScroll() {
    edgeDirRef.current = 0;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }

  function onPointerUp(e: React.PointerEvent<HTMLButtonElement>, cls: ClassBlock) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    stopEdgeScroll();
    const snap = drag;
    setDrag(null);
    if (!isEditing) return;
    if (!snap.moved) {
      onOpen(cls);
      return;
    }
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
    if (snap.dayPos === snap.origDayPos && snap.deltaMin === 0) return;
    onMove(cls, {
      day: snap.days[snap.dayPos],
      start: minutesToTime(snap.origStartMin + snap.deltaMin),
      end: minutesToTime(snap.origEndMin + snap.deltaMin),
    });
  }

  function onPointerCancel() {
    stopEdgeScroll();
    setDrag(null);
  }

  return {
    drag,
    suppressClickRef,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  };
}
