import type { SessionInfo } from '@/types/game';

const KEY = 'bluff_session_v1';

export function saveSession(info: SessionInfo) {
  localStorage.setItem(KEY, JSON.stringify(info));
}

export function loadSession(): SessionInfo | null {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as SessionInfo; } catch { return null; }
}

export function clearSession() {
  localStorage.removeItem(KEY);
}
