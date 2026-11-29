import { useSyncExternalStore } from 'react';

export const MARKS = ['bill', 'settled', 'not_billable', 'unsure'] as const;
export type Mark = (typeof MARKS)[number];
export type Marks = Record<string, Mark>;

type State = { marks: Marks; history: Marks[]; saved: boolean };
const EMPTY: State = { marks: {}, history: [], saved: true };

export class MarkStore {
  private state: State = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly key: string;

  constructor(dataHash: string) {
    this.key = `rld-marks-${dataHash}`;
    try {
      const text = window.localStorage.getItem(this.key);
      const read: unknown = text ? JSON.parse(text) : {};
      const entries = Object.entries(read && typeof read === 'object' ? read : {});
      const marks = Object.fromEntries(entries.filter((e): e is [string, Mark] => MARKS.includes(e[1] as Mark)));
      window.localStorage.setItem(this.key, JSON.stringify(marks));
      this.state = { marks, history: [], saved: true };
    } catch {
      this.state = { marks: {}, history: [], saved: false };
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = () => this.state;

  set(id: string, mark: Mark | null) {
    const marks = { ...this.state.marks };
    if (mark) marks[id] = mark;
    else delete marks[id];
    this.commit(marks, [...this.state.history, this.state.marks]);
  }

  undo() {
    const previous = this.state.history.at(-1);
    if (previous) this.commit(previous, this.state.history.slice(0, -1));
  }

  reset() {
    this.commit({}, [...this.state.history, this.state.marks]);
  }

  private commit(marks: Marks, history: Marks[]) {
    let saved = true;
    try {
      window.localStorage.setItem(this.key, JSON.stringify(marks));
    } catch {
      saved = false;
    }
    this.state = { marks, history, saved };
    this.listeners.forEach((l) => l());
  }
}

export function useMarks(store: MarkStore): State {
  return useSyncExternalStore(store.subscribe, store.get, () => EMPTY);
}

export function textHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}
