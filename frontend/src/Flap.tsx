import { useEffect, useRef, useState } from "react";

const GLYPHS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-/·";

/**
 * Split-flap readout, like a departure board. Each cell cycles through a few
 * glyphs before settling on the real value. Text is announced once via
 * aria-label; the animated cells are hidden from assistive technology.
 */
export default function Flap({
  text,
  size = "md",
  tone = "neutral",
  label,
}: {
  text: string;
  size?: "sm" | "md" | "lg";
  tone?: "go" | "nogo" | "hold" | "neutral" | "call";
  label?: string;
}) {
  const target = text.toUpperCase();
  const [shown, setShown] = useState(target);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduce) {
      setShown(target);
      return;
    }
    let tick = 0;
    const steps = 9;
    const run = () => {
      tick += 1;
      setShown(
        target
          .split("")
          .map((ch, i) => {
            if (ch === " " || tick >= steps + i) return ch;
            return GLYPHS[(tick * 7 + i * 13) % GLYPHS.length];
          })
          .join(""),
      );
      if (tick < steps + target.length) {
        frame.current = window.setTimeout(run, 38);
      }
    };
    run();
    return () => {
      if (frame.current) window.clearTimeout(frame.current);
    };
  }, [target]);

  return (
    <span
      className={`flap flap-${size} flap-${tone}`}
      role="img"
      aria-label={label ?? target}
    >
      {shown.split("").map((ch, i) => (
        <span
          key={i}
          className={`flap-cell ${ch === " " ? "flap-gap" : ""}`}
          aria-hidden="true"
        >
          {ch === " " ? "\u00a0" : ch}
        </span>
      ))}
    </span>
  );
}
