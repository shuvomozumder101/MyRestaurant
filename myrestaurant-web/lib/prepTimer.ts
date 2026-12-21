export type PrepTimerState = {
  remainingSec: number;
  overdueSec: number;
  isOverdue: boolean;
  formatted: string;
  shortLabel: string;
};

function pad(n: number) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

export function computePrepTimer(
  prepMinutes: number | null | undefined,
  prepStartedAt: string | null | undefined,
  nowMs: number,
  status?: string,
): PrepTimerState | null {
  if (
    status === "Ready" ||
    status === "Served" ||
    status === "Completed" ||
    status === "Cancelled"
  ) {
    return null;
  }

  if (typeof prepMinutes !== "number" || prepMinutes <= 0) return null;

  const startedMs = prepStartedAt ? new Date(prepStartedAt).getTime() : NaN;
  const totalSec = prepMinutes * 60;

  if (Number.isNaN(startedMs)) {
    return {
      remainingSec: totalSec,
      overdueSec: 0,
      isOverdue: false,
      formatted: `${pad(prepMinutes)}:00`,
      shortLabel: `~${prepMinutes} ${prepMinutes === 1 ? "min" : "mins"}`,
    };
  }

  const elapsedSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const diffSec = totalSec - elapsedSec;

  if (diffSec >= 0) {
    const minsLeft = Math.ceil(diffSec / 60);
    return {
      remainingSec: diffSec,
      overdueSec: 0,
      isOverdue: false,
      formatted: `${pad(Math.floor(diffSec / 60))}:${pad(diffSec % 60)}`,
      shortLabel: `~${minsLeft} ${minsLeft === 1 ? "min" : "mins"} left`,
    };
  }

  const overdueSec = Math.abs(diffSec);
  const minsLate = Math.max(1, Math.ceil(overdueSec / 60));
  return {
    remainingSec: 0,
    overdueSec,
    isOverdue: true,
    formatted: `+${pad(Math.floor(overdueSec / 60))}:${pad(overdueSec % 60)}`,
    shortLabel: `${minsLate} ${minsLate === 1 ? "min" : "mins"} late`,
  };
}
