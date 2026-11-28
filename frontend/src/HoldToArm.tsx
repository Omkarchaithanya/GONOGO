import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

const HOLD_MS = 1400;

/**
 * A deliberate approval control: press and hold (pointer, Space or Enter)
 * until the ring closes. Releasing early cancels. This makes the human
 * checkpoint a physical act instead of a reflexive click.
 */
export default function HoldToArm({
  onArm,
  disabled,
  busy,
  label = "Hold to authorize",
  icon,
}: {
  onArm: () => void;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
  icon?: ReactNode;
}) {
  const [progress, setProgress] = useState(0);
  const [armed, setArmed] = useState(false);
  const start = useRef<number | null>(null);
  const raf = useRef<number | null>(null);
  const fired = useRef(false);

  const stop = useCallback(() => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
    start.current = null;
    if (!fired.current) setProgress(0);
  }, []);

  const step = useCallback(
    (now: number) => {
      if (start.current === null) start.current = now;
      const value = Math.min(1, (now - start.current) / HOLD_MS);
      setProgress(value);
      if (value >= 1) {
        fired.current = true;
        setArmed(true);
        raf.current = null;
        if (navigator.vibrate) navigator.vibrate(30);
        onArm();
        return;
      }
      raf.current = requestAnimationFrame(step);
    },
    [onArm],
  );

  const begin = () => {
    if (disabled || busy || raf.current) return;
    fired.current = false;
    setArmed(false);
    raf.current = requestAnimationFrame(step);
  };

  useEffect(() => () => stop(), [stop]);
  useEffect(() => {
    if (!busy && armed) {
      const reset = window.setTimeout(() => {
        setArmed(false);
        setProgress(0);
        fired.current = false;
      }, 900);
      return () => window.clearTimeout(reset);
    }
  }, [busy, armed]);

  return (
    <button
      type="button"
      className={`arm-key ${progress > 0 && !armed ? "arming" : ""} ${armed ? "armed" : ""}`}
      style={{ "--arm": progress } as CSSProperties}
      disabled={disabled || busy}
      aria-label={`${label}. Press and hold for about one and a half seconds.`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        begin();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onKeyDown={(event) => {
        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
          event.preventDefault();
          begin();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === " " || event.key === "Enter") stop();
      }}
      onClick={(event) => event.preventDefault()}
    >
      <span className="arm-ring" aria-hidden="true">
        <span className="arm-core">{icon}</span>
      </span>
      <span className="arm-copy">
        <strong>
          {busy
            ? "Executing…"
            : armed
              ? "Authorized"
              : progress > 0
                ? "Keep holding…"
                : label}
        </strong>
        <small>Press and hold to turn the key</small>
      </span>
    </button>
  );
}
