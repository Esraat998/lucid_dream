// Buttons, stars and text helpers in the tape cover style. Buttons reuse the mockup's "now
// playing" pill (dark translucent, rounded, Audiowide in pale pink) so nothing on screen brings in
// a new look.

import { RoundRect, type View } from "./Art/Airbrush";

export type IconKind = 'pause' | 'sound' | 'muted' | 'back' | 'prev' | 'next';

export interface Button
{
    x : number; y : number; w : number; h : number;
    label : string;
    icon? : IconKind;
    action : () => void;
    enabled? : boolean;
}

export function Hit(b : Button, x : number, y : number) : boolean
{
    const pad = b.icon ? 8 : 4;   // small icons get a forgiving touch area
    return b.enabled !== false && x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
}

export function PaintPill(ctx : CanvasRenderingContext2D, v : View, b : Button, focused : boolean, pressed : boolean) : void
{
    ctx.save();
    if(pressed) { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.scale(0.96, 0.96); ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2)); }
    ctx.fillStyle = "rgba(20,8,32,0.55)"; RoundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2); ctx.fill();
    ctx.strokeStyle = focused ? "rgba(255,240,168,0.85)" : "rgba(255,215,234,0.22)";
    ctx.lineWidth = focused ? 1.5 : 1;
    RoundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2); ctx.stroke();
    if(b.icon) PaintIcon(ctx, v, b.icon, b.x + b.w / 2, b.y + b.h / 2, b.h * 0.5);
    else
    {
        ctx.font = `${Math.round(b.h * 0.4)}px Audiowide`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = b.enabled === false ? "rgba(255,215,234,0.35)" : "#ffd7ea";
        ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
        ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
}

// Simple pale glyphs centred on (x, y), `s` across.
export function PaintIcon(ctx : CanvasRenderingContext2D, _v : View, kind : IconKind, x : number, y : number, s : number, col : string = "#ffd7ea") : void
{
    ctx.save();
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineCap = "round"; ctx.lineJoin = "round";
    const h = s / 2;
    if(kind === 'pause')
    {
        const bw = s * 0.22;
        ctx.fillRect(x - h * 0.62, y - h * 0.75, bw, h * 1.5);
        ctx.fillRect(x + h * 0.62 - bw, y - h * 0.75, bw, h * 1.5);
    }
    else if(kind === 'prev' || kind === 'next')
    {
        const d = kind === 'next' ? 1 : -1;
        ctx.beginPath(); ctx.moveTo(x - d * h * 0.6, y - h * 0.6); ctx.lineTo(x + d * h * 0.3, y); ctx.lineTo(x - d * h * 0.6, y + h * 0.6); ctx.closePath(); ctx.fill();
        ctx.fillRect(x + d * h * 0.35 - (d > 0 ? 0 : h * 0.18), y - h * 0.6, h * 0.18, h * 1.2);
    }
    else if(kind === 'back')
    {
        ctx.lineWidth = s * 0.16;
        ctx.beginPath(); ctx.moveTo(x + h * 0.3, y - h * 0.7); ctx.lineTo(x - h * 0.4, y); ctx.lineTo(x + h * 0.3, y + h * 0.7); ctx.stroke();
    }
    else
    {
        // Speaker cone, then waves or a cross.
        const ox = x - h * 0.3;
        ctx.beginPath();
        ctx.moveTo(ox - h * 0.7, y - h * 0.3); ctx.lineTo(ox - h * 0.3, y - h * 0.3); ctx.lineTo(ox + h * 0.2, y - h * 0.75);
        ctx.lineTo(ox + h * 0.2, y + h * 0.75); ctx.lineTo(ox - h * 0.3, y + h * 0.3); ctx.lineTo(ox - h * 0.7, y + h * 0.3);
        ctx.closePath(); ctx.fill();
        ctx.lineWidth = s * 0.09;
        if(kind === 'sound')
        {
            ctx.beginPath(); ctx.arc(ox + h * 0.3, y, h * 0.5, -0.8, 0.8); ctx.stroke();
            ctx.beginPath(); ctx.arc(ox + h * 0.3, y, h * 0.9, -0.8, 0.8); ctx.stroke();
        }
        else
        {
            const cx = ox + h * 0.85;
            ctx.beginPath(); ctx.moveTo(cx - h * 0.3, y - h * 0.3); ctx.lineTo(cx + h * 0.3, y + h * 0.3);
            ctx.moveTo(cx + h * 0.3, y - h * 0.3); ctx.lineTo(cx - h * 0.3, y + h * 0.3); ctx.stroke();
        }
    }
    ctx.restore();
}

function starPath(ctx : CanvasRenderingContext2D, x : number, y : number, r : number) : void
{
    ctx.beginPath();
    for(let i = 0; i < 10; i++)
    {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
        if(i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
}

// An airbrushed star: the sun's gradient with a soft glow, or an empty socket.
export function PaintStar(ctx : CanvasRenderingContext2D, v : View, x : number, y : number, r : number, filled : boolean, onCard : boolean = false) : void
{
    ctx.save();
    starPath(ctx, x, y, r);
    if(filled)
    {
        const g = ctx.createLinearGradient(0, y - r, 0, y + r);
        g.addColorStop(0, "#fff0a0"); g.addColorStop(0.55, "#ffb35c"); g.addColorStop(1, "#ff4f86");
        if(!onCard) { ctx.shadowColor = "rgba(255,140,170,0.9)"; ctx.shadowBlur = r * 0.8 * v.k; }
        ctx.fillStyle = g; ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineJoin = "round"; ctx.lineWidth = onCard ? 1 : Math.max(1, r * 0.1); ctx.strokeStyle = onCard ? "#2b2250" : "#1a0a2e"; ctx.stroke();
    }
    else
    {
        ctx.fillStyle = onCard ? "rgba(43,34,80,0.08)" : "rgba(20,8,32,0.55)"; ctx.fill();
        ctx.lineJoin = "round"; ctx.lineWidth = 1; ctx.strokeStyle = onCard ? "rgba(43,34,80,0.4)" : "rgba(255,215,234,0.4)"; ctx.stroke();
    }
    ctx.restore();
}

// Greedy word wrap with the current font.
export function Wrap(ctx : CanvasRenderingContext2D, text : string, maxW : number) : string[]
{
    const words = text.split(" "), lines : string[] = [];
    let line = "";
    for(const w of words)
    {
        const next = line ? line + " " + w : w;
        if(line && ctx.measureText(next).width > maxW) { lines.push(line); line = w; }
        else line = next;
    }
    if(line) lines.push(line);
    return lines;
}

// Shrinks a font size until `text` fits `maxW`.
export function FitFont(ctx : CanvasRenderingContext2D, text : string, family : string, size : number, maxW : number) : string
{
    let s = size;
    ctx.font = `${s}px ${family}`;
    while(s > 8 && ctx.measureText(text).width > maxW) { s -= 1; ctx.font = `${s}px ${family}`; }
    return ctx.font;
}
