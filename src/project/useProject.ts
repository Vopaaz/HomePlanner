import { useEffect, useReducer, useRef, useState } from 'react';
import type { Project } from '../domain/model';
import { loadProject, saveProject } from '../persistence';

type ProjectTransform = (project: Project) => Project;

interface History {
  present: Project;
  past: Project[];
  future: Project[];
}

type Action =
  | { type: 'restore'; project: Project }
  | { type: 'commit'; transform: ProjectTransform }
  | { type: 'activate'; id: string }
  | { type: 'undo' }
  | { type: 'redo' };

const limit = 60;
const initial: History = {
  present: { furniture: [], floorplans: [], activeFloorplanId: null },
  past: [],
  future: [],
};

function restoreSelection(project: Project, current: Project): Project {
  const id = current.activeFloorplanId;
  if (!id || !project.floorplans.some((floorplan) => floorplan.id === id)) return project;
  return { ...project, activeFloorplanId: id };
}

function reducer(history: History, action: Action): History {
  const { present, past, future } = history;
  switch (action.type) {
    case 'restore':
      return { ...initial, present: action.project };
    case 'activate':
      if (present.activeFloorplanId === action.id || !present.floorplans.some((plan) => plan.id === action.id)) {
        return history;
      }
      return { ...history, present: { ...present, activeFloorplanId: action.id } };
    case 'commit': {
      const next = action.transform(present);
      if (next === present) return history;
      return { present: next, past: [...past.slice(1 - limit), present], future: [] };
    }
    case 'undo': {
      const previous = past.at(-1);
      if (!previous) return history;
      return { present: restoreSelection(previous, present), past: past.slice(0, -1), future: [present, ...future] };
    }
    case 'redo': {
      const next = future[0];
      if (!next) return history;
      return { present: restoreSelection(next, present), past: [...past, present], future: future.slice(1) };
    }
  }
}

export function useProject() {
  const [history, dispatch] = useReducer(reducer, initial);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [storageError, setStorageError] = useState(false);
  const lastSnapshot = useRef(initial.present);
  const writes = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    void loadProject().then((project) => {
      if (!active) return;
      if (project) {
        lastSnapshot.current = project;
        dispatch({ type: 'restore', project });
      }
      setLoadState('ready');
    }).catch(() => {
      if (active) setLoadState('unavailable');
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const snapshot = history.present;
    if (loadState !== 'ready' || lastSnapshot.current === snapshot) return;
    lastSnapshot.current = snapshot;
    writes.current = writes.current.then(async () => {
      try {
        await saveProject(snapshot);
        setStorageError(false);
      } catch {
        setStorageError(true);
      }
    });
  }, [history.present, loadState]);

  return {
    project: history.present,
    isLoading: loadState === 'loading',
    storageError: loadState === 'unavailable' || storageError,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    commit: (transform: ProjectTransform) => dispatch({ type: 'commit', transform }),
    activate: (id: string) => dispatch({ type: 'activate', id }),
    undo: () => dispatch({ type: 'undo' }),
    redo: () => dispatch({ type: 'redo' }),
  };
}
