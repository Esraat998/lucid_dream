// Option B, "Airbrushed Tape Cover" (design/night-drive/mockups/art-directions.html), with the
// pieces picked from later option pages (their painters live on in mockups/dream-ideas-1.html).
// Everything is drawn in the mockup's own 360 x 640 logical space, so numbers match the mockup
// one to one; the painter context is scaled to the screen. The view can be wider or taller than
// 360 x 640 (desktop, tall phones): the core column stays where the mockup has it and the scene
// carries on into the extra space.
//
// Canvas shadow blur and filters are in device pixels and ignore the transform, so every blur
// goes through View.k to keep the mockup's look at any resolution.

import { Mulberry32 } from "../Rng";

export const LW = 360, LH = 640, PZ = 2.6, HY = LH * 0.45;
// Skies are painted this much wider on each side so turns can slide them across.
export const SKY_PAD = 260;

export interface View
{
    k : number;                // device pixels per logical unit
    x0 : number; y0 : number;  // visible logical rect (x0 <= 0, x1 >= LW, ...)
    x1 : number; y1 : number;
}

export interface Cam { w : number; h : number; hy : number; camH : number; f : number; }

export const CAM : Cam = { w : LW, h : LH, hy : HY, camH : 2.0, f : LW * 0.95 };

// The road's sideways offset at each depth ahead, from the route's curvature.
export const BEND_DZ = 0.5;
export const BEND_N = 320;

// One frame of the road as the painters see it.
export interface RoadFrame
{
    t : number;
    offset : number;
    camX : number;
    bend : Float32Array;       // bend[i] = offset at depth i * BEND_DZ
}

export function MakeFrame() : RoadFrame
{
    return { t : 0, offset : 0, camX : 0, bend : new Float32Array(BEND_N + 1) };
}

// Integrates curvature outward from the camera: the road always leaves the camera straight ahead.
export function FillBend(s : RoadFrame, curv : (d : number) => number, scale : number) : void
{
    const b = s.bend;
    let x = 0, slope = 0;
    for(let i = 0; i <= BEND_N; i++)
    {
        b[i] = x;
        slope += curv(s.offset + (i + 0.5) * BEND_DZ) * scale * BEND_DZ;
        x += slope * BEND_DZ;
    }
}

export function BendAt(s : RoadFrame, z : number) : number
{
    const f = z / BEND_DZ;
    if(f <= 0) return 0;
    if(f >= BEND_N)
    {
        // Past the table: carry on along the last slope.
        const b = s.bend, slope = (b[BEND_N] - b[BEND_N - 1]) / BEND_DZ;
        return b[BEND_N] + slope * (z - BEND_N * BEND_DZ);
    }
    const i = Math.floor(f), k = f - i;
    return s.bend[i] + (s.bend[i + 1] - s.bend[i]) * k;
}

export interface Pt { x : number; y : number; sc : number; }

const s_pt : Pt = { x : 0, y : 0, sc : 0 };

// Projects a road-space point. Returns a shared object: copy what you need before the next call.
export function Project(s : RoadFrame, x : number, z : number, out : Pt = s_pt) : Pt
{
    const sc = CAM.f / z;
    out.x = CAM.w / 2 + (x + BendAt(s, z) - s.camX) * sc;
    out.y = CAM.hy + CAM.camH * sc;
    out.sc = sc;
    return out;
}

export interface Row { z : number; idx : number; sc : number; cx : number; y : number; }

// Road rows, far to near. Writes into `out` (reused every frame).
export function Rows(s : RoadFrame, out : Row[]) : Row[]
{
    const seg = 3, N = 44, base = ((s.offset % seg) + seg) % seg;
    let n = 0;
    const put = (z : number, idx : number) =>
    {
        const sc = CAM.f / z;
        const r = out[n] ?? (out[n] = { z : 0, idx : 0, sc : 0, cx : 0, y : 0 });
        r.z = z; r.idx = idx; r.sc = sc;
        r.cx = CAM.w / 2 + (BendAt(s, z) - s.camX) * sc;
        r.y = CAM.hy + CAM.camH * sc;
        n++;
    };
    for(let i = N; i >= 0; i--)
    {
        const z = 1.0 + i * seg - base;
        if(z < 0.5) continue;
        put(z, Math.round((s.offset - base) / seg) + i);
    }
    // Rows are 3 apart, so the nearest can be as far as z 3.5, which leaves bare ground under it
    // on tall screens. Close the road with a partial row right in front of the camera.
    const last = out[n - 1];
    if(last && last.z > 0.45) put(0.4, last.idx - 1);
    out.length = n;
    return out;
}

export function Quad(ctx : CanvasRenderingContext2D, a : Row, b : Row, x0 : number, x1 : number) : void
{
    ctx.beginPath();
    QuadPath(ctx, a, b, x0, x1);
    ctx.fill();
}

export function QuadPath(ctx : CanvasRenderingContext2D, a : Row, b : Row, x0 : number, x1 : number) : void
{
    ctx.moveTo(a.cx + x0 * a.sc, a.y); ctx.lineTo(a.cx + x1 * a.sc, a.y);
    ctx.lineTo(b.cx + x1 * b.sc, b.y); ctx.lineTo(b.cx + x0 * b.sc, b.y);
    ctx.closePath();
}

// Fills from road-space x out to the right edge of the view.
export function ShorePoly(ctx : CanvasRenderingContext2D, R : Row[], x : number, v : View) : void
{
    const right = v.x1 + 4;
    ctx.beginPath();
    ctx.moveTo(right, CAM.hy);
    for(const r of R) ctx.lineTo(Math.min(right, r.cx + x * r.sc), r.y);
    ctx.lineTo(right, v.y1 + 4);
    ctx.closePath(); ctx.fill();
}

export function PalmPath(ctx : CanvasRenderingContext2D, x : number, y : number, sc : number, trunkW : number, frondW : number) : void
{
    const hgt = 3.0 * sc, lean = 0.55 * sc, tx = x - lean, ty = y - hgt;
    ctx.lineCap = "round";
    ctx.lineWidth = trunkW;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 0.15 * sc, y - hgt * 0.55, tx, ty); ctx.stroke();
    ctx.lineWidth = frondW;
    for(let i = 0; i < 7; i++)
    {
        const a = -Math.PI + i * Math.PI / 6;
        const len = (i === 0 || i === 6) ? 1.1 : 1.35;
        ctx.beginPath(); ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + Math.cos(a) * 0.75 * sc, ty - 0.45 * sc + Math.abs(Math.cos(a)) * 0.1 * sc, tx + Math.cos(a) * len * sc, ty + (0.35 + 0.25 * Math.abs(Math.cos(a))) * sc);
        ctx.stroke();
    }
}

export interface CarGeom { x : number; y : number; w : number; h : number; l : number; r : number; bt : number; rt : number; }

export function CarGeomAt(x : number, y : number, w : number, out? : CarGeom) : CarGeom
{
    const h = w * 0.5;
    const g = out ?? { x : 0, y : 0, w : 0, h : 0, l : 0, r : 0, bt : 0, rt : 0 };
    g.x = x; g.y = y; g.w = w; g.h = h; g.l = x - w / 2; g.r = x + w / 2; g.bt = y - h * 0.62; g.rt = y - h;
    return g;
}

export function CarBodyPath(ctx : CanvasRenderingContext2D, g : CarGeom) : void
{
    ctx.beginPath();
    ctx.moveTo(g.l + g.w * 0.02, g.y - g.h * 0.08);
    ctx.lineTo(g.l, g.bt + g.h * 0.06); ctx.lineTo(g.l + g.w * 0.04, g.bt);
    ctx.lineTo(g.r - g.w * 0.04, g.bt); ctx.lineTo(g.r, g.bt + g.h * 0.06);
    ctx.lineTo(g.r - g.w * 0.02, g.y - g.h * 0.08); ctx.closePath();
}

export function CarRoofPath(ctx : CanvasRenderingContext2D, g : CarGeom) : void
{
    ctx.beginPath();
    ctx.moveTo(g.l + g.w * 0.1, g.bt); ctx.lineTo(g.l + g.w * 0.24, g.rt);
    ctx.lineTo(g.r - g.w * 0.24, g.rt); ctx.lineTo(g.r - g.w * 0.1, g.bt); ctx.closePath();
}

// abCar from the mockup. `glow` scales the tail light halo (brighter while boosting); day cars pass
// pale glass and a softer tail light.
export function PaintCar(ctx : CanvasRenderingContext2D, v : View, g : CarGeom, body : string, dark : string, glow : number = 1, glass? : [string, string], tail? : string) : void
{
    const bg = ctx.createLinearGradient(0, g.rt, 0, g.y);
    bg.addColorStop(0, dark); bg.addColorStop(0.35, body); bg.addColorStop(0.62, "#ffffff"); bg.addColorStop(0.66, body); bg.addColorStop(1, dark);
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.beginPath(); ctx.ellipse(g.x, g.y, g.w * 0.56, g.h * 0.1, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#0e0716"; ctx.fillRect(g.l + g.w * 0.05, g.y - g.h * 0.12, g.w * 0.17, g.h * 0.14); ctx.fillRect(g.r - g.w * 0.22, g.y - g.h * 0.12, g.w * 0.17, g.h * 0.14);
    ctx.fillStyle = bg; CarBodyPath(ctx, g); ctx.fill();
    const wg = ctx.createLinearGradient(0, g.rt, 0, g.bt); wg.addColorStop(0, glass ? glass[0] : "#2a1a44"); wg.addColorStop(1, glass ? glass[1] : "#ff8fb8");
    ctx.fillStyle = dark; CarRoofPath(ctx, g); ctx.fill();
    ctx.fillStyle = wg; ctx.beginPath();
    ctx.moveTo(g.l + g.w * 0.15, g.bt - 1); ctx.lineTo(g.l + g.w * 0.26, g.rt + g.h * 0.06); ctx.lineTo(g.r - g.w * 0.26, g.rt + g.h * 0.06); ctx.lineTo(g.r - g.w * 0.15, g.bt - 1); ctx.fill();
    ctx.save(); ctx.shadowColor = tail ?? "#ff2050"; ctx.shadowBlur = g.w * 0.25 * glow * v.k;
    ctx.fillStyle = tail ?? "#ff3a5a"; ctx.fillRect(g.l + g.w * 0.07, g.y - g.h * 0.44, g.w * 0.86, g.h * 0.1);
    ctx.restore();
    ctx.fillStyle = "rgba(255,230,240,0.85)"; ctx.fillRect(g.x - g.w * 0.1, g.y - g.h * 0.26, g.w * 0.2, g.h * 0.09);
}

export function WithTilt(ctx : CanvasRenderingContext2D, g : CarGeom, tilt : number, fn : () => void) : void
{
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(tilt); ctx.translate(-g.x, -g.y); fn(); ctx.restore();
}

// Chrome lettering: split gradient fill with a dark outline.
export function ChromeText(ctx : CanvasRenderingContext2D, text : string, x : number, y : number, font : string) : void
{
    ctx.font = font;
    const m = ctx.measureText(text), top = y - m.actualBoundingBoxAscent, bot = y + m.actualBoundingBoxDescent;
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, "#ffffff"); g.addColorStop(0.45, "#9fd8ff"); g.addColorStop(0.5, "#2b2150"); g.addColorStop(0.62, "#ff9fd0"); g.addColorStop(1, "#ffffff");
    ctx.save(); ctx.lineJoin = "round"; ctx.lineWidth = 4; ctx.strokeStyle = "#1a0a2e"; ctx.strokeText(text, x, y);
    ctx.fillStyle = g; ctx.fillText(text, x, y); ctx.restore();
}

// Brush script shout with a soft drop shadow, as the mockup's "x4" and "Near miss!".
export function BrushText(ctx : CanvasRenderingContext2D, v : View, text : string, x : number, y : number, size : number, color : string) : void
{
    ctx.save();
    ctx.font = `${size}px 'Kaushan Script'`;
    ctx.fillStyle = color;
    ctx.shadowColor = "rgba(40,0,30,0.8)"; ctx.shadowBlur = 4 * v.k; ctx.shadowOffsetY = 2 * v.k;
    ctx.fillText(text, x, y);
    ctx.restore();
}

// Big brush script with a dark stroke, as the title's '86.
export function BrushStroked(ctx : CanvasRenderingContext2D, text : string, x : number, y : number, size : number, rot : number, color : string) : void
{
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.font = `${size}px 'Kaushan Script'`; ctx.lineWidth = size * 5 / 44; ctx.lineJoin = "round"; ctx.strokeStyle = "#2a0a24"; ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color; ctx.fillText(text, 0, 0); ctx.restore();
}

// A neon tube word: coloured glow with a pale core.
export function Neon(ctx : CanvasRenderingContext2D, v : View, text : string, x : number, y : number, size : number, col : string, off : boolean = false) : void
{
    if(off || size < 1.5) return;
    ctx.save(); ctx.font = `${size}px Audiowide`; ctx.textAlign = "center";
    ctx.shadowColor = col; ctx.shadowBlur = size * 0.8 * v.k; ctx.fillStyle = col; ctx.fillText(text, x, y);
    ctx.shadowBlur = size * 0.25 * v.k; ctx.fillStyle = "#fff"; ctx.globalAlpha = 0.6; ctx.fillText(text, x, y);
    ctx.restore();
}


// ---------------------------------------------------------------------------------------------
// Painted once per view size: the night skies (dusk with the sun, late with the moon) and grain.

export interface SkyArt
{
    canvas : HTMLCanvasElement;
    x0 : number; y0 : number; w : number; h : number;   // logical rect it covers, before sliding
}

export type NightSky = 'dusk' | 'late';

export function PaintNightSky(v : View, kind : NightSky) : SkyArt
{
    const hy = HY, late = kind === 'late';
    const x0 = v.x0 - SKY_PAD, y0 = v.y0, w = v.x1 - v.x0 + SKY_PAD * 2, h = hy + 2 - v.y0;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * v.k); canvas.height = Math.ceil(h * v.k);
    const x = canvas.getContext("2d")!;
    x.scale(v.k, v.k); x.translate(-x0, -y0);
    const g = x.createLinearGradient(0, 0, 0, hy);
    if(late) { g.addColorStop(0, "#070a26"); g.addColorStop(0.55, "#1d1a5a"); g.addColorStop(0.85, "#4a2a7a"); g.addColorStop(1, "#7a3a8a"); }
    else { g.addColorStop(0, "#160a33"); g.addColorStop(0.45, "#4a1767"); g.addColorStop(0.78, "#c23a7c"); g.addColorStop(1, "#ff9a57"); }
    x.fillStyle = g; x.fillRect(x0, y0, w, h);
    // Stars at the mockup's density across the whole painted width, and up into any extra sky.
    const rs = Mulberry32(11), perW = (late ? 110 : 60) / (LW + SKY_PAD * 2);
    const n = Math.round(perW * w * (hy - y0) / hy);
    for(let i = 0; i < n; i++)
    {
        x.fillStyle = `rgba(255,235,255,${0.2 + rs() * 0.5})`;
        const sy = y0 + rs() * ((hy * (late ? 0.8 : 0.5)) - y0);
        x.fillRect(x0 + rs() * w, sy, 1.2, 1.2);
    }
    const sx = LW * 0.3, sr = 70;
    if(late)
    {
        const mx = LW * 0.72, my = 110, mr = 26;
        const halo = x.createRadialGradient(mx, my, mr, mx, my, mr * 4); halo.addColorStop(0, "rgba(200,190,255,0.35)"); halo.addColorStop(1, "rgba(120,100,200,0)");
        x.fillStyle = halo; x.fillRect(mx - mr * 4, my - mr * 4, mr * 8, mr * 8);
        const mg = x.createLinearGradient(0, my - mr, 0, my + mr); mg.addColorStop(0, "#ffffff"); mg.addColorStop(1, "#d8ccff");
        x.fillStyle = mg; x.beginPath(); x.arc(mx, my, mr, 0, 7); x.fill();
        x.fillStyle = "rgba(170,150,230,0.35)"; x.beginPath(); x.arc(mx - 7, my - 5, 6, 0, 7); x.fill(); x.beginPath(); x.arc(mx + 8, my + 7, 4, 0, 7); x.fill();
    }
    else
    {
        // Overspray halo, then the stencilled disc with taped-off bands cut back to sky.
        const halo = x.createRadialGradient(sx, hy - 10, sr * 0.6, sx, hy - 10, sr * 2.4); halo.addColorStop(0, "rgba(255,170,120,0.55)"); halo.addColorStop(1, "rgba(255,120,160,0)");
        x.fillStyle = halo; x.fillRect(x0, y0, w, hy - y0);
        const sg = x.createLinearGradient(0, hy - sr, 0, hy); sg.addColorStop(0, "#fff0a0"); sg.addColorStop(0.55, "#ffb35c"); sg.addColorStop(1, "#ff4f86");
        x.fillStyle = sg; x.beginPath(); x.arc(sx, hy, sr, Math.PI, 2 * Math.PI); x.fill();
        x.fillStyle = g;
        for(let i = 0; i < 6; i++) { const y = hy - sr * 0.42 + i * (sr * 0.085) - (5 - i) * 0.6, th = 1.4 + i * 0.9; x.fillRect(sx - sr - 2, y, sr * 2 + 4, th); }
    }
    // Mountains on the right: hard stencil edge with a soft sprayed rim light.
    const right = x0 + w + 20, ridge = SkyRidge(right);
    x.save(); x.shadowColor = late ? "rgba(150,140,255,0.8)" : "rgba(255,120,190,0.9)"; x.shadowBlur = 14 * v.k;
    const mg = x.createLinearGradient(0, hy - 80, 0, hy); mg.addColorStop(0, late ? "#1c1650" : "#3a1356"); mg.addColorStop(1, late ? "#0c0a26" : "#1c0a2f");
    x.fillStyle = mg; x.beginPath(); x.moveTo(LW * 0.5, hy);
    for(let i = 0; i < ridge.length; i += 2) x.lineTo(ridge[i], ridge[i + 1]);
    x.lineTo(right, hy); x.closePath(); x.fill();
    x.restore();
    return { canvas, x0, y0, w, h };
}

// The mountain ridge's outline as x, y pairs, from mid screen out to `right`.
function SkyRidge(right : number) : number[]
{
    const ridge : number[] = [], rr = Mulberry32(5);
    for(let px = LW * 0.5; px <= right; px += 12) ridge.push(px, HY - 8 - Math.pow(Math.sin((px - LW * 0.5) / 60), 2) * 42 - rr() * 10 - Math.min(90, (px - LW * 0.5) * 0.1));
    return ridge;
}

// The open sky minus the sun, the moon and the mountains, for things that fly behind them (clip
// with "evenodd"; the shapes never overlap). Same unshifted coordinates as the painted sky.
export function SkyCoverPath(v : View, sun : boolean, moon : boolean) : Path2D
{
    const x0 = v.x0 - SKY_PAD, w = v.x1 - v.x0 + SKY_PAD * 2, right = x0 + w + 20, p = new Path2D();
    p.rect(x0 - SKY_PAD, v.y0 - 10, w + SKY_PAD * 2, HY + 10 - v.y0);
    if(sun) { p.moveTo(LW * 0.3 + 70, HY); p.arc(LW * 0.3, HY, 70, 0, Math.PI, true); p.closePath(); }
    if(moon) { p.moveTo(LW * 0.72 + 26, 110); p.arc(LW * 0.72, 110, 26, 0, Math.PI * 2); p.closePath(); }
    const ridge = SkyRidge(right);
    p.moveTo(LW * 0.5, HY);
    for(let i = 0; i < ridge.length; i += 2) p.lineTo(ridge[i], ridge[i + 1]);
    p.lineTo(right, HY); p.closePath();
    return p;
}

export function DrawSky(ctx : CanvasRenderingContext2D, sky : SkyArt, shift : number) : void
{
    ctx.drawImage(sky.canvas, sky.x0 + shift, sky.y0, sky.w, sky.h);
}

// Fine paint speckle, tiled with an overlay blend.
export function PaintGrain() : HTMLCanvasElement
{
    const grain = document.createElement("canvas"); grain.width = 256; grain.height = 256;
    const gx = grain.getContext("2d")!, id = gx.createImageData(256, 256), gr = Mulberry32(3);
    for(let i = 0; i < id.data.length; i += 4) { const val = 128 + (gr() - 0.5) * 120; id.data[i] = id.data[i + 1] = id.data[i + 2] = val; id.data[i + 3] = 255; }
    gx.putImageData(id, 0, 0);
    return grain;
}

let s_grainPattern : CanvasPattern | null = null;
let s_grainCtx : CanvasRenderingContext2D | null = null;
let s_grainK = -1;

// The mockup's grain is about one screen pixel per speck; keep it that fine on dense screens.
export function DrawGrain(ctx : CanvasRenderingContext2D, v : View, grain : HTMLCanvasElement, alpha : number = 0.09) : void
{
    if(s_grainCtx !== ctx || s_grainK !== v.k || !s_grainPattern)
    {
        s_grainPattern = ctx.createPattern(grain, "repeat");
        const cell = Math.max(1, Math.round(v.k / 1.6));
        s_grainPattern?.setTransform(new DOMMatrix().scaleSelf(cell / v.k, cell / v.k));
        s_grainCtx = ctx; s_grainK = v.k;
    }
    if(!s_grainPattern) return;
    ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = "overlay";
    ctx.fillStyle = s_grainPattern; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0); ctx.restore();
}

// Rounded rectangle path (roundRect is missing on older WebViews).
export function RoundRect(ctx : CanvasRenderingContext2D, x : number, y : number, w : number, h : number, r : number) : void
{
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// Mixes two #rrggbb colours.
const s_rgb = new Map<string, number[]>();
function rgb(hex : string) : number[]
{
    let c = s_rgb.get(hex);
    if(!c)
    {
        const n = parseInt(hex.slice(1), 16);
        c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        s_rgb.set(hex, c);
    }
    return c;
}

export function Mix(a : string, b : string, k : number) : string
{
    if(k <= 0) return a;
    if(k >= 1) return b;
    const p = rgb(a), q = rgb(b);
    return `rgb(${Math.round(p[0] + (q[0] - p[0]) * k)},${Math.round(p[1] + (q[1] - p[1]) * k)},${Math.round(p[2] + (q[2] - p[2]) * k)})`;
}

// A darker shade of a pastel, for clay and candy shading.
export function Shade(hex : string) : string
{
    const [r, g, b] = rgb(hex);
    return `rgb(${Math.round(r * 0.72)},${Math.round(g * 0.66)},${Math.round(b * 0.8)})`;
}
