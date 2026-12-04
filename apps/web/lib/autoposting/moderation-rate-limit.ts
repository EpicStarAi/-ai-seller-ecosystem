/**
 * Sliding-window guard for moderation actions that take a draft out of the queue
 * (approve / publish / reject).
 *
 * The queue can be emptied by whoever drives the moderation UI: an automated browser
 * session clicks every card within a minute. This per-operator (organization + user)
 * budget turns that burst into 429 responses instead of an empty queue.
 *
 * State lives in process memory on purpose: the app runs as a single Next.js server,
 * the limits only need to cover minutes, and a restart resetting them is acceptable.
 *
 * Tune with MODERATION_ACTIONS_PER_MINUTE (default 3) and
 * MODERATION_ACTIONS_PER_HOUR (default 10) in the service environment.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

type Window = { minuteHits: number[]; hourHits: number[] };
const windows = new Map<string, Window>();

function limitFromEnv(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

export type ModerationLimit =
  | { allowed: true; remainingMinute: number; remainingHour: number }
  | { allowed: false; retryAfterSeconds: number; message: string };

export function consumeModerationAction(organizationId: string, userId: string): ModerationLimit {
  const perMinute = limitFromEnv("MODERATION_ACTIONS_PER_MINUTE", 3);
  const perHour = limitFromEnv("MODERATION_ACTIONS_PER_HOUR", 10);
  const now = Date.now();
  const key = `${organizationId}:${userId}`;
  const window = windows.get(key) ?? { minuteHits: [], hourHits: [] };
  window.minuteHits = window.minuteHits.filter((at) => now - at < MINUTE_MS);
  window.hourHits = window.hourHits.filter((at) => now - at < HOUR_MS);

  if (window.minuteHits.length >= perMinute) {
    windows.set(key, window);
    const retryAfterSeconds = Math.max(1, Math.ceil((window.minuteHits[0] + MINUTE_MS - now) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      message: `Слишком много действий с модерацией подряд: лимит ${perMinute} в минуту. Повторите через ${retryAfterSeconds} с.`,
    };
  }
  if (window.hourHits.length >= perHour) {
    windows.set(key, window);
    const retryAfterSeconds = Math.max(1, Math.ceil((window.hourHits[0] + HOUR_MS - now) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      message: `Достигнут часовой лимит модерации: ${perHour} действий в час. Следующее действие через ${Math.ceil(retryAfterSeconds / 60)} мин.`,
    };
  }

  window.minuteHits.push(now);
  window.hourHits.push(now);
  windows.set(key, window);

  // Drop idle keys so the map does not grow without bound.
  if (windows.size > 500) {
    for (const [otherKey, other] of windows) {
      if (otherKey !== key && other.hourHits.length === 0) windows.delete(otherKey);
    }
  }

  return {
    allowed: true,
    remainingMinute: perMinute - window.minuteHits.length,
    remainingHour: perHour - window.hourHits.length,
  };
}
