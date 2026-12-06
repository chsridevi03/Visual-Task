import { useEffect, useState } from 'react';
import type { PipelineProgressEvent } from '../types/factory';

export function useEventStream(onEvent?: (event: PipelineProgressEvent) => void) {
  const [connected, setConnected] = useState(false);
  const [activeStages, setActiveStages] = useState<Record<string, PipelineProgressEvent>>({});
  const [recentEvents, setRecentEvents] = useState<PipelineProgressEvent[]>([]);

  useEffect(() => {
    const source = new EventSource('/api/events');

    source.onopen = () => {
      setConnected(true);
    };

    source.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as PipelineProgressEvent;
        if (parsed.type === 'connected') {
          setConnected(true);
          return;
        }
        setActiveStages((prev) => ({
          ...prev,
          [parsed.type]: parsed,
        }));
        setRecentEvents((prev) => [parsed, ...prev].slice(0, 30));
        onEvent?.(parsed);
      } catch {
        // ignore malformed event frames
      }
    };

    source.onerror = () => {
      setConnected(false);
    };

    return () => {
      source.close();
    };
  }, [onEvent]);

  return { connected, activeStages, recentEvents };
}
