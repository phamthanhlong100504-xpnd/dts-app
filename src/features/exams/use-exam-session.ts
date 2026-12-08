import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ExamSessionModel } from './exam-session-model';
import { createExamBackgroundMonitor } from './exam-background-monitor';
export function useExamSession(id: string, license: string) {
  const model = useMemo(() => new ExamSessionModel(id, license), [id, license]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { focused.current = true; void model.load(); return () => { focused.current = false; model.invalidate(); }; }, [model]));
  useEffect(() => {
    const monitor = createExamBackgroundMonitor(
      () => { if (focused.current) model.reportDeparture(); },
      () => { if (focused.current) void model.load(); },
      AppState.currentState,
    );
    const sub = AppState.addEventListener('change', monitor);
    return () => sub.remove();
  }, [model]);
  return { state, model };
}
