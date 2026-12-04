"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/bureau/fields";

const W = 600;
const H = 200;

/**
 * Signature au doigt ou au stylet (pointer events, utilisable sur tablette et téléphone).
 * `onChange` reçoit un PNG (data URL) quand une signature est tracée, null quand le cadre est vide.
 */
export function SignaturePad({ label, onChange }: { label: string; onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [inked, setInked] = useState(false);

  const reset = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#14211a";
  }, []);
  useEffect(reset, [reset]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = pos(e);
    last.current = p;
    const ctx = e.currentTarget.getContext("2d");
    ctx?.beginPath();
    ctx?.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
    ctx?.fill();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    e.preventDefault();
    const ctx = e.currentTarget.getContext("2d");
    const p = pos(e);
    if (!ctx) return;
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    setInked(true);
    onChange(e.currentTarget.toDataURL("image/png"));
  };
  const clear = () => {
    reset();
    setInked(false);
    onChange(null);
  };

  return (
    <div>
      <canvas
        ref={ref}
        role="img"
        aria-label={`${label} : cadre de signature à tracer au doigt ou au stylet`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        style={{ touchAction: "none", aspectRatio: `${W} / ${H}` }}
        className="block w-full max-w-xl cursor-crosshair rounded-xl border-2 border-dashed border-ink-subtle/60 bg-white"
      />
      <div className="mt-2 flex items-center gap-3">
        <Button type="button" variant="ghost" onClick={clear} disabled={!inked}>Effacer</Button>
        <span className="text-sm text-ink-muted">{inked ? "Signature tracée." : "Signez dans le cadre."}</span>
      </div>
    </div>
  );
}
