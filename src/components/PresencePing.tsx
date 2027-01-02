'use client';

import { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/context/AuthContext';
import { PRESENCE_HEARTBEAT_MS } from '@/lib/presence/presence';

const STORAGE_KEY = 'calibrall_visitor_id';

function getVisitorId(): string | null {
  try {
    let id = localStorage.getItem(STORAGE_KEY);
    if (!id && typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      id = crypto.randomUUID();
      localStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Sends an anonymous heartbeat while the tab is open and visible. Renders nothing. */
export default function PresencePing() {
  const { isAuthenticated } = useAuth();
  const signedInRef = useRef(isAuthenticated);
  signedInRef.current = isAuthenticated;

  useEffect(() => {
    const visitorId = getVisitorId();
    if (!visitorId) return;

    const ping = () => {
      if (document.visibilityState === 'hidden') return;
      fetch('/api/presence/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId, signedIn: signedInRef.current }),
        keepalive: true,
        cache: 'no-store',
      }).catch(() => {});
    };

    ping();
    const timer = setInterval(ping, PRESENCE_HEARTBEAT_MS);
    document.addEventListener('visibilitychange', ping);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
    };
  }, []);

  return null;
}
