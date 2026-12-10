// Lịch sử hoàn tác / làm lại cục bộ cho các chỉnh sửa dự án.

export const MAX_HISTORY = 30;

export interface HistoryStack<T> {
  past: T[];
  future: T[];
}

export function emptyHistory<T>(): HistoryStack<T> {
  return { past: [], future: [] };
}

export function pushHistory<T>(stack: HistoryStack<T>, snapshot: T, limit = MAX_HISTORY): HistoryStack<T> {
  const nextPast = [...stack.past, snapshot];
  if (nextPast.length > limit) nextPast.splice(0, nextPast.length - limit);
  return { past: nextPast, future: [] };
}

export function undoHistory<T>(stack: HistoryStack<T>, current: T): { stack: HistoryStack<T>; value: T } | null {
  if (stack.past.length === 0) return null;
  const previous = stack.past[stack.past.length - 1];
  return {
    value: previous,
    stack: {
      past: stack.past.slice(0, -1),
      future: [current, ...stack.future].slice(0, MAX_HISTORY),
    },
  };
}

export function redoHistory<T>(stack: HistoryStack<T>, current: T): { stack: HistoryStack<T>; value: T } | null {
  if (stack.future.length === 0) return null;
  const [next, ...rest] = stack.future;
  return {
    value: next,
    stack: {
      past: [...stack.past, current].slice(-MAX_HISTORY),
      future: rest,
    },
  };
}
