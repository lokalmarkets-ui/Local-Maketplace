import { useEffect, useRef, useState } from 'react';
import { StitchScreenFrame } from '../components/common/StitchScreenFrame.jsx';
import { useStitchScreenBridge } from '../hooks/useStitchScreenBridge.js';

export function AdminScreenPage({ screen }) {
  const bridge = useStitchScreenBridge(screen);
  const [loadState, setLoadState] = useState('loading');
  const frameRef = useRef(null);

  useEffect(() => {
    document.title = `${screen.title} | LOKAL MARKET Admin`;
  }, [screen.title]);

  useEffect(() => {
    let intervalId;
    const attachBridge = () => {
      const frame = frameRef.current;
      const frameDocument = frame?.contentDocument;
      if (!frame || !frameDocument?.documentElement || frameDocument.URL !== frame.src) return false;

      bridge.attach(frame);
      if (frameDocument.body) {
        setLoadState('loaded');
        if (intervalId) window.clearInterval(intervalId);
        return true;
      }
      return false;
    };

    if (!attachBridge()) intervalId = window.setInterval(attachBridge, 10);
    return () => window.clearInterval(intervalId);
  }, [bridge.attach]);

  return (
    <div className="screen-page">
      <StitchScreenFrame
        ref={frameRef}
        screen={screen}
        onLoad={(event) => {
          const frame = event.currentTarget;
          const frameDocument = frame.contentDocument;
          if (!frameDocument?.documentElement || frameDocument.URL !== frame.src) return;
          setLoadState(bridge.attach(frame) ? 'loaded' : 'error');
        }}
        onError={() => setLoadState('error')}
      />
      <p className="sr-only" role="status" aria-live="polite">
        {loadState === 'loading' ? `Loading ${screen.title}.` : loadState === 'error' ? `Unable to load ${screen.title}.` : bridge.message}
      </p>
    </div>
  );
}
