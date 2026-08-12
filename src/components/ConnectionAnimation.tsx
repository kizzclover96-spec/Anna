// components/ConnectionAnimation.tsx
//
// The device-pairing payoff moment: the whole screen dims to black,
// that black collapses into a point at the center like it's being
// pulled into a singularity, the point pops into Anna's orb spinning
// gently, and a small "Anna is connected to N devices" pill holds for
// four seconds before everything fades away.
//
// Driven by a plain phase sequence rather than a single long CSS
// animation, because each phase has a very different shape (a solid
// fade, a collapsing spin, a bouncy pop-in, a held pill) and chaining
// them as separate steps keeps each one easy to retime independently.

import { useEffect, useRef, useState } from "react";
import { AnimeOrb } from "./AnimeOrb";

type Phase = "idle" | "dim" | "collapse" | "orb" | "popup" | "exit";

interface ConnectionAnimationProps {
  active: boolean;
  deviceCount: number;
  onComplete?: () => void;
}

const SEQUENCE: Exclude<Phase, "idle">[] = ["dim", "collapse", "orb", "popup", "exit"];

const DURATIONS: Record<Exclude<Phase, "idle">, number> = {
  dim: 650,
  collapse: 850,
  orb: 550,
  popup: 4000,
  exit: 500,
};

export function ConnectionAnimation({ active, deviceCount, onComplete }: ConnectionAnimationProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const runningRef = useRef(false);

  useEffect(() => {
    if (!active || runningRef.current) return;
    runningRef.current = true;

    let index = 0;
    let timeoutId: number;

    const step = () => {
      const current = SEQUENCE[index];
      setPhase(current);

      timeoutId = window.setTimeout(() => {
        index += 1;
        if (index < SEQUENCE.length) {
          step();
        } else {
          setPhase("idle");
          runningRef.current = false;
          onComplete?.();
        }
      }, DURATIONS[current]);
    };

    step();

    return () => {
      window.clearTimeout(timeoutId);
      runningRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (phase === "idle") return null;

  const showOrb = phase === "orb" || phase === "popup" || phase === "exit";
  const showPopup = phase === "popup" || phase === "exit";

  return (
    <div className={`anna-connect-overlay anna-connect-overlay--${phase}`} aria-live="polite">
      <div className="anna-connect-collapse" aria-hidden="true" />

      {showOrb && (
        <div className="anna-connect-orb-wrap">
          <AnimeOrb variant="floating" />
        </div>
      )}

      {showPopup && (
        <div className="anna-connect-popup">
          <span className="anna-connect-sparkle" aria-hidden="true">
            ✦
          </span>
          Anna is connected to {deviceCount} device{deviceCount === 1 ? "" : "s"}
          <span className="anna-connect-sparkle" aria-hidden="true">
            ✦
          </span>
        </div>
      )}
    </div>
  );
}
