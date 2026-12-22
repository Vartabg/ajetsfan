"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Board } from "@/lib/games";
import type { CurveGame } from "./SwingCurve";
import shared from "./Focus.module.css";

const SwingCurve = dynamic(() => import("./SwingCurve"), { ssr: false, loading: () => <p className={shared.caption} role="status">Loading the plays…</p> });

/** Shared links to a game in the old archive arrive here with this fragment, which asks for the interactive chart. */
export const TAPE_ID = "game-case-heading";

/** The printed win-chance chart, until the reader asks to step through it. The chart's code and plays load on that request. */
export default function GameTape({ game, board, children }: { game: CurveGame; board: Board; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const tape = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const openFromLink = () => { if (window.location.hash === `#${TAPE_ID}`) setOpen(true); };
    openFromLink();
    window.addEventListener("hashchange", openFromLink);
    return () => window.removeEventListener("hashchange", openFromLink);
  }, []);
  // The button leaves with the printed chart. Its place keeps the reader's focus while the plays load.
  const stepThrough = () => { tape.current?.focus({ preventScroll: true }); setOpen(true); };
  return <div ref={tape} id={TAPE_ID} tabIndex={-1} className={shared.shape}>
    {open ? <SwingCurve game={game} board={board} /> : <>
      {children}
      <button type="button" className={shared.button} style={{ alignSelf: "flex-start" }} onClick={stepThrough}>Step through every play</button>
    </>}
  </div>;
}
