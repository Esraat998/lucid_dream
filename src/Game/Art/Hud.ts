// The drive's HUD pieces from the v2 pages: the car stereo bar at night (the owner's pick), the
// pill bar by day (a stereo looks wrong in a dream), the fuel gauge, and the driver's thought
// bubble for low fuel, kept a little see-through as asked.

import { PaintIcon, type IconKind } from "../Ui";
import { LW, RoundRect, type View } from "./Airbrush";

export const BAR_X = 24, BAR_W = LW - 48, BAR_H = 34;

export function BarY(v : View) : number { return v.y1 - 54; }

// Button boxes in the stereo, left to right: prev, next, sound.
export function StereoButton(i : number, v : View) : { x : number; y : number; w : number; h : number }
{
    return { x : BAR_X + BAR_W - 96 + i * 32, y : BarY(v) + 6, w : 26, h : BAR_H - 12 };
}

// Pill buttons: next, sound (centres, radius 13).
export function PillButton(i : number, v : View) : { x : number; y : number; w : number; h : number }
{
    const cx = BAR_X + BAR_W - (i === 0 ? 52 : 22), cy = BarY(v) + 15;
    return { x : cx - 14, y : cy - 14, w : 28, h : 28 };
}

export function PaintStereo(ctx : CanvasRenderingContext2D, v : View, t : number, text : string, warn : boolean, muted : boolean, pressed : number) : void
{
    const x = BAR_X, y = BarY(v), w = BAR_W, h = BAR_H;
    const col = warn ? "#ffb347" : "#8affd0";
    const bg = ctx.createLinearGradient(0, y, 0, y + h); bg.addColorStop(0, "#3a3346"); bg.addColorStop(1, "#16121c");
    ctx.fillStyle = bg; RoundRect(ctx, x, y, w, h, 6); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = 1; RoundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6); ctx.stroke();
    const lw = w - 110;
    ctx.fillStyle = warn ? "#1c1206" : "#0a1a16"; RoundRect(ctx, x + 8, y + 6, lw, h - 12, 3); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(x + 10, y + 6, lw - 4, h - 12); ctx.clip();
    ctx.font = "20px VT323"; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 6 * v.k;
    const msg = text + "     ", tw = ctx.measureText(msg).width, off = (t * 30) % tw;
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(msg + msg + msg, x + 12 - off, y + h / 2 + 6);
    ctx.restore();
    const kinds : IconKind[] = ['prev', 'next', muted ? 'muted' : 'sound'];
    for(let i = 0; i < 3; i++)
    {
        const b = StereoButton(i, v);
        ctx.fillStyle = pressed === i ? "#3a3446" : "#24202c"; RoundRect(ctx, b.x, b.y, b.w, b.h, 4); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.fillRect(b.x + 2, b.y + 1, b.w - 4, 2);
        PaintIcon(ctx, v, kinds[i], b.x + b.w / 2, b.y + b.h / 2, 13, "#cfc6dd");
    }
}

function levels(ctx : CanvasRenderingContext2D, x : number, y : number, w : number, h : number, t : number, col : string) : void
{
    ctx.fillStyle = col;
    for(let i = 0; i < 4; i++) { const k = 0.35 + 0.65 * Math.abs(Math.sin(t * (3.1 + i * 1.7) + i)); ctx.fillRect(x + i * w / 4, y + h * (1 - k), w / 4 - 1.5, h * k); }
}

export function PaintPillBar(ctx : CanvasRenderingContext2D, v : View, t : number, song : string, muted : boolean, pressed : number) : void
{
    const x = BAR_X, y = BarY(v), w = BAR_W, h = BAR_H;
    ctx.fillStyle = "rgba(20,8,32,0.55)"; RoundRect(ctx, x, y, w, h - 4, 15); ctx.fill();
    ctx.strokeStyle = "rgba(255,215,234,0.22)"; ctx.lineWidth = 1; RoundRect(ctx, x, y, w, h - 4, 15); ctx.stroke();
    levels(ctx, x + 14, y + 9, 14, 12, t, "#ff6fae");
    ctx.save(); ctx.beginPath(); ctx.rect(x + 36, y, w - 112, h); ctx.clip();
    ctx.font = "13px Audiowide"; ctx.fillStyle = "#ffd7ea"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    const tw = ctx.measureText(song).width, room = w - 116;
    const off = tw > room ? ((t * 22) % (tw + 40)) : 0;
    ctx.fillText(song, x + 38 - off, y + 20);
    if(off > 0) ctx.fillText(song, x + 38 - off + tw + 40, y + 20);
    ctx.restore();
    ctx.fillStyle = "rgba(255,215,234,0.25)"; ctx.fillRect(x + w - 72, y + 7, 1, h - 18);
    const kinds : IconKind[] = ['next', muted ? 'muted' : 'sound'];
    for(let i = 0; i < 2; i++)
    {
        const b = PillButton(i, v);
        if(pressed === i) { ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + b.h / 2, 13, 0, 7); ctx.fill(); }
        PaintIcon(ctx, v, kinds[i], b.x + b.w / 2, b.y + b.h / 2, 13);
    }
}

// The fuel gauge: a little arc with the level, blinking amber while low.
export function PaintFuel(ctx : CanvasRenderingContext2D, gx : number, gy : number, f : number, t : number, day : boolean) : void
{
    ctx.save(); ctx.lineCap = "round"; ctx.lineWidth = 4;
    ctx.strokeStyle = day ? "rgba(60,40,90,0.35)" : "rgba(20,8,32,0.6)";
    ctx.beginPath(); ctx.arc(gx, gy, 18, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    ctx.strokeStyle = f < 0.25 ? (Math.floor(t * 2.5) % 2 ? "#ff5a7a" : "#ffb347") : "#fff0a8";
    if(f > 0.002) { ctx.beginPath(); ctx.arc(gx, gy, 18, Math.PI * 1.1, Math.PI * (1.1 + 0.8 * Math.min(1, f))); ctx.stroke(); }
    ctx.font = "9px Audiowide"; ctx.textAlign = "center"; ctx.fillStyle = day ? "#5a3a7a" : "#ffe6c4"; ctx.fillText("FUEL", gx, gy + 2);
    ctx.restore();
}

// "hmm... fuel's getting low", floating up from the car and fading.
export function PaintThought(ctx : CanvasRenderingContext2D, carX : number, carY : number, text : string, age : number, life : number) : void
{
    const k = age / life;
    const a = (k < 0.1 ? k / 0.1 : k > 0.8 ? Math.max(0, (1 - k) / 0.2) : 1) * 0.72;
    if(a <= 0) return;
    ctx.save(); ctx.globalAlpha = a;
    ctx.font = "16px 'Kaushan Script'";
    const half = Math.max(70, ctx.measureText(text).width / 2 + 22);
    const bx = Math.min(LW - half - 8, Math.max(half + 8, carX + 40)), by = carY - 120 - k * 10;
    ctx.fillStyle = "#fffaf0"; ctx.strokeStyle = "#2b2250"; ctx.lineWidth = 1.5;
    for(const [cx, cy, r] of [[carX + 6, carY - 46, 4], [carX + 16, carY - 62, 6]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.stroke(); }
    ctx.beginPath(); ctx.ellipse(bx, by, half, 28, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2b2250"; ctx.textAlign = "center"; ctx.fillText(text, bx, by + 5);
    ctx.restore();
}
