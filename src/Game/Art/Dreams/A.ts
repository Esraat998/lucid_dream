// Dream worlds mall, play, bedroom, bath, tv. See World.ts for the layers.
//
// Ported from the owner's dream ideas page (design/night-drive/mockups/dream-ideas-1.html) with
// the owner's notes: the mall reads as a mall (shops, escalators, benches, a food court, no
// trees), the bedroom sky is full of bedroom things, and in the old TV world the sky ahead is
// one big retro TV showing the sky.

import { Mulberry32 } from "../../Rng";
import { CAM, HY, LW, Mix, Project, Quad, RoundRect, type Pt, type RoadFrame, type Row, type View } from "../Airbrush";
import type { DreamWorld, PropRow } from "./World";

// ---- shared helpers ---------------------------------------------------------------------------

// A wall slice at x between rows a (far) and b (near), from height h0 to h1.
function WallQ(c : CanvasRenderingContext2D, a : Row, b : Row, x : number, h0 : number, h1 : number) : void
{
    c.beginPath(); c.moveTo(a.cx + x * a.sc, a.y - h0 * a.sc); c.lineTo(a.cx + x * a.sc, a.y - h1 * a.sc);
    c.lineTo(b.cx + x * b.sc, b.y - h1 * b.sc); c.lineTo(b.cx + x * b.sc, b.y - h0 * b.sc); c.closePath(); c.fill();
}

// A level slice (floor or ceiling) at height h between x0 and x1.
function FlatQ(c : CanvasRenderingContext2D, a : Row, b : Row, x0 : number, x1 : number, h : number) : void
{
    c.beginPath(); c.moveTo(a.cx + x0 * a.sc, a.y - h * a.sc); c.lineTo(a.cx + x1 * a.sc, a.y - h * a.sc);
    c.lineTo(b.cx + x1 * b.sc, b.y - h * b.sc); c.lineTo(b.cx + x0 * b.sc, b.y - h * b.sc); c.closePath(); c.fill();
}

function Puff(c : CanvasRenderingContext2D, x : number, y : number, r : number, top : string, bot : string) : void
{
    if(r < 0.3) return;
    const g = c.createLinearGradient(0, y - r, 0, y + r); g.addColorStop(0, top); g.addColorStop(1, bot);
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
}

function CloudBank(c : CanvasRenderingContext2D, x : number, y : number, w : number, sc : number, seed : number, top : string, bot : string) : void
{
    const r = Mulberry32(seed);
    for(let i = 0; i < 9; i++) { const px = x + (r() - 0.5) * w, py = y - r() * sc * 0.6, pr = sc * (0.35 + r() * 0.4); Puff(c, px, py, pr, top, bot); }
}

// Fog mixes, quantised and cached: the corridor worlds mix dozens of colours a frame.
const s_fog = new Map<string, string>();
function Fog(col : string, fog : string, f : number) : string
{
    const q = Math.round(Math.max(0, Math.min(1, f)) * 24), key = col + fog + q;
    let m = s_fog.get(key);
    if(!m) { m = Mix(col, fog, q / 24); s_fog.set(key, m); }
    return m;
}
function FogK(z : number, far : number) : number { return Math.min(1, Math.pow(z / far, 1.3)); }

// The sky gradient over the whole painted width.
function SkyFill(c : CanvasRenderingContext2D, x0 : number, y0 : number, w : number, stops : [number, string][]) : void
{
    const g = c.createLinearGradient(0, 0, 0, HY);
    for(const [a, col] of stops) g.addColorStop(a, col);
    c.fillStyle = g; c.fillRect(x0, y0, w, HY + 3 - y0);
}

// Repeats a piece every `step` across x0..x0+w, the main copy at offset 0.
function Across(x0 : number, w : number, step : number, fn : (dx : number, i : number) => void) : void
{
    for(let i = Math.floor((x0 - LW) / step); i <= Math.ceil((x0 + w + LW) / step); i++) fn(i * step, i);
}

// Ground below the horizon, the full view wide.
function GroundFill(c : CanvasRenderingContext2D, v : View, top : string, bot : string) : void
{
    const g = c.createLinearGradient(0, CAM.hy, 0, CAM.h); g.addColorStop(0, top); g.addColorStop(1, bot);
    c.fillStyle = g; c.fillRect(v.x0 - 8, CAM.hy + 2, v.x1 - v.x0 + 16, v.y1 - CAM.hy + 8);
}

const alt = (a : number) => (n : number) => (n % 2 ? -a : a);

// Copies of a projected point, since Project hands back one shared object.
const s_p : Pt = { x : 0, y : 0, sc : 0 };
function At(s : RoadFrame, x : number, z : number, h : number) : [number, number, number]
{
    const p = Project(s, x, z, s_p);
    return [p.x, p.y - h * p.sc, p.sc];
}

// ---- 1. Endless mall ----------------------------------------------------------------------------

const MALL_X = 6.8, MALL_H = 9.5, MALL_FOG = "#fbe6ee";
const SHOP_COLS = ["#bfe6f2", "#ffd2e2", "#d8f2d0", "#fff0b8", "#e2d6ff"];
const SHOP_NAMES = ["SHOES", "BOOKS", "TOYS", "CAFE", "MUSIC", "CANDY", "GIFTS", "DONUTS", "PETS", "VIDEO", "JEANS", "PIZZA"];
const SIGN_COLS = ["#ff6fa8", "#4aa8d8", "#5ab87a", "#e8a030", "#9a7ad8"];

// A shop's blade sign under the gallery, facing down the corridor.
function ShopSign(c : CanvasRenderingContext2D, x : number, y : number, q : number, n : number, a : number) : void
{
    if(q < 2) return;
    const w = 1.9 * q, h = 0.6 * q;
    c.save(); c.globalAlpha = a;
    c.fillStyle = "#ffffff"; c.fillRect(x - 0.03 * q, y - 0.75 * q, 0.06 * q, 0.15 * q);
    c.fillStyle = SIGN_COLS[n % SIGN_COLS.length]; RoundRect(c, x - w / 2, y - 0.62 * q, w, h, 0.1 * q); c.fill();
    c.fillStyle = "#ffffff"; c.font = `${Math.max(4, 0.34 * q)}px Audiowide`; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(SHOP_NAMES[n % SHOP_NAMES.length], x, y - 0.31 * q);
    c.textBaseline = "alphabetic";
    c.restore();
}

const MALL : DreamWorld = {
    traffic : [["#ffffff", "#8a9ab8"], ["#ffb8cc", "#a05a74"], ["#a8e0d0", "#4a8a78"], ["#ffe0a0", "#a8804a"]],
    grain : 0.05,

    sky(c, _v, x0, y0, w)
    {
        // Mostly hidden by the roof; the skylight shows a soft blue.
        SkyFill(c, x0, y0, w, [[0, "#a8d8ff"], [1, "#ffe6f0"]]);
    },

    ground(ctx, v, R, s, t)
    {
        const X = MALL_X, H = MALL_H, FOG = MALL_FOG;
        ctx.fillStyle = FOG; ctx.fillRect(v.x0 - 8, v.y0 - 8, v.x1 - v.x0 + 16, v.y1 - v.y0 + 16);
        // The far end: the corridor runs into soft light, as a mall atrium does.
        const v0 = R[0], gx = v0.cx, gy = v0.y - 4 * v0.sc;
        const gl = ctx.createRadialGradient(gx, gy, 0, gx, gy, 80); gl.addColorStop(0, "rgba(255,255,250,1)"); gl.addColorStop(1, "rgba(255,240,245,0)");
        ctx.fillStyle = gl; ctx.fillRect(gx - 90, gy - 90, 180, 180);
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i], f = FogK(a.z, 140), shop = Math.floor(b.idx / 4);
            // Terrazzo floor, beside the walkway (the road covers the middle)
            ctx.fillStyle = Fog(b.idx % 2 ? "#fde8e0" : "#fbe0da", FOG, f); FlatQ(ctx, a, b, -X, -1.9, 0); FlatQ(ctx, a, b, 1.9, X, 0);
            for(const side of [-1, 1])
            {
                // Only the wall bands the shop fronts leave bare, to keep overdraw down.
                ctx.fillStyle = Fog("#fff6ee", FOG, f); WallQ(ctx, a, b, side * X, 0, 0.2); WallQ(ctx, a, b, side * X, 3.0, 4.4); WallQ(ctx, a, b, side * X, 7.2, H);
                // Two floors of shop fronts, a shop every four rows with a pillar between.
                const pillar = b.idx % 4 === 0;
                for(let fl = 0; fl < 2; fl++)
                {
                    const h0 = fl ? 4.4 : 0.2, h1 = fl ? 7.2 : 3.0;
                    if(pillar) { ctx.fillStyle = Fog("#ffffff", FOG, f); WallQ(ctx, a, b, side * X * 0.999, h0, h1); continue; }
                    const col = SHOP_COLS[(shop + fl * 2 + (side > 0 ? 1 : 0)) % SHOP_COLS.length];
                    ctx.fillStyle = Fog(col, FOG, f); WallQ(ctx, a, b, side * X * 0.999, h0, h1);
                    // The lit shop window, and the shop's coloured fascia over it
                    ctx.fillStyle = Fog("#fffdf6", FOG, f * 0.7 + 0.12); WallQ(ctx, a, b, side * X * 0.998, h0 + 0.35, h1 - 0.9);
                    ctx.fillStyle = Fog(SIGN_COLS[(shop + fl + (side > 0 ? 2 : 0)) % SIGN_COLS.length], FOG, f); WallQ(ctx, a, b, side * X * 0.997, h1 - 0.65, h1 - 0.2);
                }
                // Gallery floor and its glass rail
                ctx.fillStyle = Fog("#ffffff", FOG, f); WallQ(ctx, a, b, side * (X - 0.9), 3.6, 4.0);
                ctx.fillStyle = `rgba(190,230,245,${0.4 * (1 - f)})`; WallQ(ctx, a, b, side * (X - 0.9), 4.0, 4.75);
                ctx.fillStyle = Fog("#e8f4fa", FOG, f); WallQ(ctx, a, b, side * (X - 0.9), 4.72, 4.8);
                ctx.fillStyle = Fog("#f4eef6", FOG, f); FlatQ(ctx, a, b, side > 0 ? X - 0.9 : -X, side > 0 ? X : -(X - 0.9), 3.6);
            }
            // Skylight: glass panes in white frames
            ctx.fillStyle = Fog(b.idx % 2 ? "#a8d8ff" : "#bfe4ff", FOG, f); FlatQ(ctx, a, b, -X, X, H);
            ctx.fillStyle = Fog("#ffffff", FOG, f);
            FlatQ(ctx, a, b, -X * 0.33 - 0.08, -X * 0.33 + 0.08, H - 0.02); FlatQ(ctx, a, b, X * 0.33 - 0.08, X * 0.33 + 0.08, H - 0.02);
        }
        // Clouds seen through the skylight
        // One plain path: gradients per puff cost too much here, under all the corridor.
        ctx.fillStyle = "rgba(255,255,255,0.45)"; ctx.beginPath();
        for(let k = Math.floor((v.x0 - 60) / 180); k <= Math.ceil((v.x1 + 60) / 180); k++)
        {
            const r = Mulberry32(3 + (k & 3)), cx = k * 180 + 90 + Math.sin(t * 0.1 + k) * 10, cy = v.y0 + 40 + (k & 1) * 30;
            for(let i = 0; i < 9; i++) { const px = cx + (r() - 0.5) * 80, py = cy - r() * 8, pr = 14 * (0.35 + r() * 0.4); ctx.moveTo(px + pr, py); ctx.arc(px, py, pr, 0, 7); }
        }
        ctx.fill();

        // What hangs on the walls and from the roof, far to near so near ones cover far.
        for(let i = 1; i < R.length; i++)
        {
            const b = R[i], z = b.z;
            if(z < 2.2) continue;
            const a = 1 - FogK(z, 140);
            // A blade sign for each shop, on both floors
            if(b.idx % 4 === 2)
            {
                const shop = Math.floor(b.idx / 4);
                for(const side of [-1, 1])
                {
                    let [x, y, q] = At(s, side * (X - 1.0), z, 3.4); ShopSign(ctx, x, y, q, shop * 2 + (side > 0 ? 1 : 0), a);
                    [x, y, q] = At(s, side * (X - 1.0), z, 7.8); ShopSign(ctx, x, y, q, shop * 2 + (side > 0 ? 7 : 4), a);
                }
            }
            // Escalators up to the gallery on the left: one up, one down
            if(b.idx % 16 === 8 && z < 110)
            {
                ctx.save(); ctx.globalAlpha = a;
                for(const [ox, flip] of [[X - 1.7, 0], [X - 2.7, 1]] as const)
                {
                    const x = -ox;
                    const [x0, y0] = At(s, x, z, flip ? 3.6 : 0), [x1, y1] = At(s, x, z + 9, flip ? 0 : 3.6);
                    const [x2, y2] = At(s, x, z + 9, flip ? 1.1 : 4.7), [x3, y3, q] = At(s, x, z, flip ? 4.7 : 1.1);
                    ctx.fillStyle = "rgba(200,230,245,0.55)"; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill();
                    ctx.strokeStyle = "#5a5a7a"; ctx.lineWidth = Math.max(1, 0.06 * q); ctx.beginPath(); ctx.moveTo(x3, y3); ctx.lineTo(x2, y2); ctx.stroke();
                    ctx.strokeStyle = "#c8c8d8"; ctx.lineWidth = Math.max(1, 0.12 * q); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
                    // Steps
                    ctx.strokeStyle = "rgba(120,120,150,0.5)"; ctx.lineWidth = 1; ctx.beginPath();
                    for(let k = 1; k < 8; k++) { const u = k / 8; ctx.moveTo(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u); ctx.lineTo(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u - 0.2 * q * (1 - u * 0.5)); }
                    ctx.stroke();
                }
                ctx.restore();
            }
            // Sale banners hanging off the gallery rail on the right
            if(b.idx % 8 === 4)
            {
                const [x, y, q] = At(s, X - 1.0, z, 4.75);
                if(q > 2)
                {
                    ctx.save(); ctx.globalAlpha = a;
                    ctx.fillStyle = "#ff6fa8"; ctx.fillRect(x - 0.32 * q, y, 0.64 * q, 1.5 * q);
                    ctx.beginPath(); ctx.moveTo(x - 0.32 * q, y + 1.5 * q); ctx.lineTo(x, y + 1.3 * q); ctx.lineTo(x + 0.32 * q, y + 1.5 * q); ctx.fill();
                    ctx.fillStyle = "#ffffff"; ctx.font = `${Math.max(4, 0.26 * q)}px Audiowide`; ctx.textAlign = "center";
                    for(let k = 0; k < 4; k++) ctx.fillText("SALE"[k], x, y + (0.36 + k * 0.3) * q);
                    ctx.restore();
                }
            }
            // The food court sign hanging over the walkway
            if(b.idx % 28 === 14 && z > 7)
            {
                const [x, y, q] = At(s, 0, z, 6.9), [, yc] = At(s, 0, z, H);
                ctx.save(); ctx.globalAlpha = a;
                ctx.strokeStyle = "#9a9ab0"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 1.2 * q, y - 0.5 * q); ctx.lineTo(x - 1.2 * q, yc); ctx.moveTo(x + 1.2 * q, y - 0.5 * q); ctx.lineTo(x + 1.2 * q, yc); ctx.stroke();
                ctx.fillStyle = "#ffffff"; RoundRect(ctx, x - 1.8 * q, y - 0.55 * q, 3.6 * q, 0.75 * q, 0.15 * q); ctx.fill();
                ctx.fillStyle = "#ff8a3a"; RoundRect(ctx, x - 1.7 * q, y - 0.47 * q, 3.4 * q, 0.59 * q, 0.12 * q); ctx.fill();
                ctx.fillStyle = "#ffffff"; ctx.font = `${Math.max(4, 0.34 * q)}px Audiowide`; ctx.textAlign = "center";
                ctx.fillText("FOOD COURT", x - 0.2 * q, y - 0.05 * q);
                ctx.beginPath(); ctx.moveTo(x + 1.25 * q, y - 0.3 * q); ctx.lineTo(x + 1.55 * q, y - 0.17 * q); ctx.lineTo(x + 1.25 * q, y - 0.04 * q); ctx.closePath(); ctx.fill();
                ctx.restore();
            }
        }
    },

    row(c, a, b)
    {
        // The walkway: polished floor with a soft border
        c.fillStyle = b.idx % 2 ? "#f6eef4" : "#efe6f0"; Quad(c, a, b, -1.9, 1.9);
        c.fillStyle = "#ffffff"; Quad(c, a, b, -2.0, -1.9); Quad(c, a, b, 1.9, 2.0);
        if(b.idx % 2 === 0) { c.fillStyle = "#e6a8c4"; Quad(c, a, b, -0.6, -0.54); Quad(c, a, b, 0.54, 0.6); }
    },

    props : [
        { prop : 0, period : 18, phase : 7, x : alt(2.7) },
        { prop : 1, period : 46, phase : 20, x : alt(-2.9) },
        { prop : 2, period : 38, phase : 30, x : alt(3.1) },
        { prop : 3, period : 54, phase : 12, x : alt(-3.1) },
    ] as PropRow[],

    prop(c, _v, prop, n, p, t)
    {
        const q = p.sc, x = p.x, y = p.y;
        switch(prop)
        {
            case 0:
            {
                // A bench
                c.fillStyle = "#c8c0d8"; c.fillRect(x - 0.6 * q, y - 0.42 * q, 0.08 * q, 0.42 * q); c.fillRect(x + 0.52 * q, y - 0.42 * q, 0.08 * q, 0.42 * q);
                c.fillStyle = "#ffffff"; RoundRect(c, x - 0.72 * q, y - 0.5 * q, 1.44 * q, 0.12 * q, 0.04 * q); c.fill();
                c.fillStyle = "#ffb8d0"; RoundRect(c, x - 0.72 * q, y - 0.92 * q, 1.44 * q, 0.26 * q, 0.06 * q); c.fill();
                c.fillStyle = "#c8c0d8"; c.fillRect(x - 0.55 * q, y - 0.68 * q, 0.06 * q, 0.2 * q); c.fillRect(x + 0.49 * q, y - 0.68 * q, 0.06 * q, 0.2 * q);
                break;
            }
            case 1:
            {
                // The directory board, with its little map and the red dot
                c.fillStyle = "#a8a0c0"; c.fillRect(x - 0.06 * q, y - 0.8 * q, 0.12 * q, 0.8 * q);
                c.fillStyle = "#ffffff"; RoundRect(c, x - 0.55 * q, y - 2.25 * q, 1.1 * q, 1.5 * q, 0.08 * q); c.fill();
                c.fillStyle = "#4a6ab8"; c.fillRect(x - 0.55 * q, y - 2.25 * q, 1.1 * q, 0.28 * q);
                if(q > 6) { c.fillStyle = "#ffffff"; c.font = `${0.16 * q}px Audiowide`; c.textAlign = "center"; c.fillText("MALL MAP", x, y - 2.06 * q); }
                const r = Mulberry32(n * 17 + 3);
                for(let k = 0; k < 6; k++) { c.fillStyle = SHOP_COLS[k % SHOP_COLS.length]; c.fillRect(x - 0.45 * q + (k % 3) * 0.31 * q, y - 1.85 * q + Math.floor(k / 3) * 0.48 * q, 0.27 * q, 0.42 * q * (0.6 + r() * 0.4)); }
                c.fillStyle = "#ff3a5a"; c.beginPath(); c.arc(x + 0.2 * q, y - 0.95 * q, Math.max(1, 0.06 * q), 0, 7); c.fill();
                break;
            }
            case 2:
            {
                // A kiosk cart with a striped canopy
                const label = n % 2 ? "PRETZELS" : "ICE CREAM";
                c.fillStyle = "#ffffff"; RoundRect(c, x - 0.7 * q, y - 0.85 * q, 1.4 * q, 0.75 * q, 0.08 * q); c.fill();
                c.fillStyle = "#a8e0d0"; c.fillRect(x - 0.7 * q, y - 0.5 * q, 1.4 * q, 0.1 * q);
                c.fillStyle = "#8a8aa8"; c.beginPath(); c.arc(x - 0.45 * q, y - 0.06 * q, 0.08 * q, 0, 7); c.arc(x + 0.45 * q, y - 0.06 * q, 0.08 * q, 0, 7); c.fill();
                c.fillRect(x - 0.65 * q, y - 1.75 * q, 0.05 * q, 0.9 * q); c.fillRect(x + 0.6 * q, y - 1.75 * q, 0.05 * q, 0.9 * q);
                for(let k = 0; k < 6; k++) { c.fillStyle = k % 2 ? "#ffffff" : "#ff8ab0"; c.beginPath(); c.moveTo(x - 0.8 * q + k * 0.27 * q, y - 1.75 * q); c.lineTo(x - 0.8 * q + (k + 1) * 0.27 * q, y - 1.75 * q); c.lineTo(x - 0.8 * q + (k + 1) * 0.27 * q, y - 1.55 * q); c.lineTo(x - 0.8 * q + k * 0.27 * q, y - 1.5 * q); c.closePath(); c.fill(); }
                if(q > 6) { c.fillStyle = "#a05a74"; c.font = `${0.17 * q}px Audiowide`; c.textAlign = "center"; c.fillText(label, x, y - 0.62 * q); }
                break;
            }
            default:
            {
                // A balloon seller: a bunch bobbing on strings over a little cart
                c.fillStyle = "#ffe0a0"; RoundRect(c, x - 0.35 * q, y - 0.6 * q, 0.7 * q, 0.6 * q, 0.06 * q); c.fill();
                const cols = ["#ff8ab0", "#8ad0ff", "#ffe066", "#b8a0ff", "#8ae0b0", "#ffffff"];
                c.strokeStyle = "rgba(90,80,110,0.5)"; c.lineWidth = 1;
                for(let k = 0; k < 6; k++)
                {
                    const bx = x + (k - 2.5) * 0.22 * q, by = y - (2.0 + (k % 3) * 0.3) * q + Math.sin(t * 1.6 + k) * 0.05 * q;
                    c.beginPath(); c.moveTo(x, y - 0.6 * q); c.lineTo(bx, by); c.stroke();
                    c.fillStyle = cols[k]; c.beginPath(); c.ellipse(bx, by, 0.17 * q, 0.21 * q, 0, 0, 7); c.fill();
                    c.fillStyle = "rgba(255,255,255,0.6)"; c.beginPath(); c.arc(bx - 0.05 * q, by - 0.07 * q, 0.04 * q, 0, 7); c.fill();
                }
                break;
            }
        }
    },
};

// ---- 2. Liminal playground ------------------------------------------------------------------------

const BALL_COLS = ["#ff8a8a", "#ffd84a", "#6ab8ff", "#7ad88a", "#ffffff"];
const PLAY_COLS = ["#ff9a9a", "#ffd86a", "#8ac8ff", "#8ad89a"];

const PLAY : DreamWorld = {
    traffic : [["#ff8a8a", "#a04040"], ["#ffd84a", "#a8801a"], ["#6ab8ff", "#2a5aa0"], ["#7ad88a", "#2a8040"]],
    grain : 0.05,

    sky(c, _v, x0, y0, w)
    {
        SkyFill(c, x0, y0, w, [[0, "#b8e8ff"], [0.6, "#e6f6ff"], [1, "#fff0f4"]]);
        Across(x0, w, LW, (ox, i) =>
        {
            CloudBank(c, ox + 70, 110, 80, 16, 11 + i * 7, "#ffffff", "#e6f0ff");
            CloudBank(c, ox + 290, 100, 90, 16, 12 + i * 7, "#ffffff", "#e6f0ff");
            // Soft play towers far off: padded blocks, then a climbing net
            const blocks : [number, number, string][] = [[20, 60, "#ff9a9a"], [70, 40, "#ffd86a"], [110, 70, "#8ac8ff"], [240, 55, "#8ad89a"], [285, 80, "#ff9a9a"], [330, 45, "#ffd86a"]];
            for(const [x, h, col] of blocks)
            {
                c.fillStyle = col; RoundRect(c, ox + x, HY + 2 - h, 36, h, 6); c.fill();
                c.fillStyle = "rgba(255,255,255,0.35)"; RoundRect(c, ox + x + 4, HY + 6 - h, 8, h - 8, 4); c.fill();
            }
            c.strokeStyle = "rgba(90,90,140,0.4)"; c.lineWidth = 1; c.beginPath();
            for(let k = 0; k <= 6; k++) { c.moveTo(ox + 146 + k * 12, HY - 62); c.lineTo(ox + 146 + k * 12, HY); c.moveTo(ox + 146, HY - 62 + k * 10); c.lineTo(ox + 218, HY - 62 + k * 10); }
            c.stroke();
        });
    },

    ground(ctx, v, R)
    {
        GroundFill(ctx, v, "#fbe8f0", "#f4dcea");
        // Ball pits either side: balls that grow with nearness
        for(const r of R)
        {
            if(r.z > 70) continue;
            const k = Mulberry32(r.idx * 13 + 5), n = Math.min(30, 8 + Math.floor(160 / r.z));
            for(let i = 0; i < n; i++)
            {
                const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.2 + k() * 9) * r.sc, rad = Math.max(1.2, 0.16 * r.sc), lift = k() * 0.25 * r.sc;
                ctx.fillStyle = BALL_COLS[Math.floor(k() * 5)]; ctx.beginPath(); ctx.arc(x, r.y - lift, rad, 0, 7); ctx.fill();
                if(rad > 3) { ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.beginPath(); ctx.arc(x - rad * 0.35, r.y - rad * 0.35 - lift, rad * 0.3, 0, 7); ctx.fill(); }
            }
        }
    },

    row(c, a, b)
    {
        // Foam mat tiles in a checker
        for(let j = 0; j < 4; j++) { c.fillStyle = PLAY_COLS[(j + b.idx) % 4]; Quad(c, a, b, -1.9 + j * 0.95, -1.9 + (j + 1) * 0.95); }
        c.fillStyle = "rgba(255,255,255,0.18)"; Quad(c, a, b, -1.9, 1.9);
        c.fillStyle = "#ffffff"; Quad(c, a, b, -2.0, -1.9); Quad(c, a, b, 1.9, 2.0);
    },

    props : [
        { prop : 0, period : 42, phase : 24, x : () => 0 },
        { prop : 1, period : 16, phase : 8, x : alt(2.9) },
    ] as PropRow[],

    prop(c, _v, prop, n, p)
    {
        const q = p.sc, cx = p.x, base = p.y;
        if(prop === 0)
        {
            // A tube slide arching right over the road
            const col = BALL_COLS[n % 3], R2 = 4.6 * q, top = 6.4 * q;
            const path = () => { c.beginPath(); c.moveTo(cx - R2, base); c.bezierCurveTo(cx - R2, base - top * 1.3, cx + R2, base - top * 1.3, cx + R2, base); };
            c.lineCap = "round";
            c.strokeStyle = "rgba(80,60,120,0.25)"; c.lineWidth = 0.95 * q; path(); c.stroke();
            c.strokeStyle = col; c.lineWidth = 0.8 * q; path(); c.stroke();
            c.save(); c.translate(0, -0.22 * q); c.strokeStyle = "rgba(255,255,255,0.45)"; c.lineWidth = 0.18 * q; path(); c.stroke(); c.restore();
            c.lineCap = "butt";
            return;
        }
        // A stack of padded soft play blocks by the road
        const r = Mulberry32(n * 29 + 1);
        let y = base;
        for(let k = 0; k < 3; k++)
        {
            const w = (0.9 - k * 0.15) * q, h = (0.55 - k * 0.08) * q, col = PLAY_COLS[Math.floor(r() * 4)];
            c.fillStyle = col; RoundRect(c, cx - w / 2 + (r() - 0.5) * 0.1 * q, y - h, w, h, 0.12 * q); c.fill();
            c.fillStyle = "rgba(255,255,255,0.35)"; RoundRect(c, cx - w / 2 + 0.08 * q, y - h + 0.06 * q, w * 0.25, h - 0.12 * q, 0.06 * q); c.fill();
            y -= h;
        }
    },
};

// ---- 3. Bedroom sky -------------------------------------------------------------------------------

function FloatingBed(c : CanvasRenderingContext2D, x : number, y : number, sc : number, quilt : string) : void
{
    c.fillStyle = "rgba(120,100,160,0.15)"; c.beginPath(); c.ellipse(x, y + 22 * sc, 40 * sc, 5 * sc, 0, 0, 7); c.fill();
    c.fillStyle = "#c9a07a"; c.fillRect(x - 38 * sc, y - 22 * sc, 6 * sc, 36 * sc); c.fillRect(x + 32 * sc, y - 8 * sc, 6 * sc, 22 * sc);
    c.fillStyle = "#ffffff"; RoundRect(c, x - 34 * sc, y - 6 * sc, 68 * sc, 12 * sc, 4 * sc); c.fill();
    c.fillStyle = quilt; RoundRect(c, x - 14 * sc, y - 9 * sc, 50 * sc, 16 * sc, 5 * sc); c.fill();
    c.strokeStyle = "rgba(255,255,255,0.6)"; c.lineWidth = 1; c.beginPath();
    for(let i = 1; i < 4; i++) { c.moveTo(x - 14 * sc + i * 12 * sc, y - 9 * sc); c.lineTo(x - 14 * sc + i * 12 * sc, y + 7 * sc); }
    c.stroke();
    c.fillStyle = "#fff6fa"; RoundRect(c, x - 31 * sc, y - 13 * sc, 16 * sc, 8 * sc, 4 * sc); c.fill();
}

function FloatingDoor(c : CanvasRenderingContext2D, x : number, y : number, sc : number, open : number) : void
{
    c.fillStyle = "#ffffff"; c.fillRect(x - 12 * sc, y - 26 * sc, 24 * sc, 46 * sc);
    const g = c.createLinearGradient(0, y - 22 * sc, 0, y + 20 * sc); g.addColorStop(0, "#fffbe0"); g.addColorStop(1, "#ffd6a8");
    c.fillStyle = g; c.fillRect(x - 9 * sc, y - 23 * sc, 18 * sc, 43 * sc);
    c.fillStyle = "#c8b8e8"; c.beginPath(); c.moveTo(x - 9 * sc, y - 23 * sc); c.lineTo(x - 9 * sc + 18 * sc * (1 - open), y - 21 * sc);
    c.lineTo(x - 9 * sc + 18 * sc * (1 - open), y + 18 * sc); c.lineTo(x - 9 * sc, y + 20 * sc); c.closePath(); c.fill();
}

function Wardrobe(c : CanvasRenderingContext2D, x : number, y : number, q : number) : void
{
    c.fillStyle = "#e8c8a8"; RoundRect(c, x - 0.65 * q, y - 2.3 * q, 1.3 * q, 2.25 * q, 0.06 * q); c.fill();
    c.fillStyle = "#d4b090"; c.fillRect(x - 0.7 * q, y - 2.38 * q, 1.4 * q, 0.12 * q); c.fillRect(x - 0.02 * q, y - 2.2 * q, 0.04 * q, 2.0 * q);
    c.fillStyle = "#f4dcc4"; c.fillRect(x - 0.55 * q, y - 2.1 * q, 0.48 * q, 1.85 * q); c.fillRect(x + 0.07 * q, y - 2.1 * q, 0.48 * q, 1.85 * q);
    c.fillStyle = "#a07a5a"; c.beginPath(); c.arc(x - 0.1 * q, y - 1.15 * q, 0.04 * q, 0, 7); c.arc(x + 0.1 * q, y - 1.15 * q, 0.04 * q, 0, 7); c.fill();
    c.fillStyle = "#c9a07a"; c.fillRect(x - 0.6 * q, y - 0.06 * q, 0.1 * q, 0.06 * q); c.fillRect(x + 0.5 * q, y - 0.06 * q, 0.1 * q, 0.06 * q);
}

function Bookshelf(c : CanvasRenderingContext2D, x : number, y : number, q : number, seed : number) : void
{
    c.fillStyle = "#d4b090"; c.fillRect(x - 0.6 * q, y - 1.8 * q, 1.2 * q, 1.8 * q);
    c.fillStyle = "#f4e6d4"; c.fillRect(x - 0.52 * q, y - 1.72 * q, 1.04 * q, 1.64 * q);
    const r = Mulberry32(seed), cols = ["#ff9ab8", "#8ab8f0", "#ffd86a", "#a8d8a8", "#c8a8f0", "#ffb88a"];
    for(let s = 0; s < 3; s++)
    {
        const sy = y - 0.1 * q - s * 0.56 * q;
        c.fillStyle = "#d4b090"; c.fillRect(x - 0.52 * q, sy, 1.04 * q, 0.05 * q);
        let bx = x - 0.5 * q;
        while(bx < x + 0.42 * q)
        {
            const bw = (0.07 + r() * 0.06) * q, bh = (0.3 + r() * 0.15) * q;
            c.fillStyle = cols[Math.floor(r() * cols.length)]; c.fillRect(bx, sy - bh, bw, bh);
            bx += bw + 0.01 * q;
        }
    }
}

function Dresser(c : CanvasRenderingContext2D, x : number, y : number, q : number) : void
{
    // A round mirror on top, then the drawers
    c.fillStyle = "#e8c8a8"; c.fillRect(x - 0.05 * q, y - 1.7 * q, 0.1 * q, 0.6 * q);
    c.fillStyle = "#ffffff"; c.beginPath(); c.ellipse(x, y - 1.65 * q, 0.42 * q, 0.5 * q, 0, 0, 7); c.fill();
    const g = c.createLinearGradient(x - 0.35 * q, y - 2.1 * q, x + 0.35 * q, y - 1.2 * q); g.addColorStop(0, "#d8ecff"); g.addColorStop(1, "#ffe6f4");
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y - 1.65 * q, 0.35 * q, 0.43 * q, 0, 0, 7); c.fill();
    c.fillStyle = "rgba(255,255,255,0.7)"; c.beginPath(); c.ellipse(x - 0.12 * q, y - 1.8 * q, 0.06 * q, 0.14 * q, -0.4, 0, 7); c.fill();
    c.fillStyle = "#f0d0b4"; RoundRect(c, x - 0.75 * q, y - 1.1 * q, 1.5 * q, 1.05 * q, 0.05 * q); c.fill();
    c.fillStyle = "#e0bc9c";
    for(let k = 0; k < 3; k++) c.fillRect(x - 0.68 * q, y - 1.02 * q + k * 0.33 * q, 1.36 * q, 0.28 * q);
    c.fillStyle = "#a07a5a";
    for(let k = 0; k < 3; k++) { c.beginPath(); c.arc(x, y - 0.88 * q + k * 0.33 * q, 0.035 * q, 0, 7); c.fill(); }
    // A little vase on top
    c.fillStyle = "#ffb8cc"; c.beginPath(); c.ellipse(x + 0.5 * q, y - 1.2 * q, 0.08 * q, 0.11 * q, 0, 0, 7); c.fill();
}

function BedSide(c : CanvasRenderingContext2D, x : number, y : number, q : number, quilt : string) : void
{
    // A bed seen from its foot: headboard, mattress, two pillows, a quilt folded back
    c.fillStyle = "#c9a07a"; RoundRect(c, x - 0.95 * q, y - 1.45 * q, 1.9 * q, 0.95 * q, 0.25 * q); c.fill();
    c.fillStyle = "#e8c8a8"; RoundRect(c, x - 0.85 * q, y - 1.35 * q, 1.7 * q, 0.75 * q, 0.2 * q); c.fill();
    c.fillStyle = "#ffffff"; RoundRect(c, x - 0.95 * q, y - 0.7 * q, 1.9 * q, 0.5 * q, 0.08 * q); c.fill();
    c.fillStyle = "#fff6fa"; RoundRect(c, x - 0.8 * q, y - 0.92 * q, 0.7 * q, 0.3 * q, 0.12 * q); c.fill(); RoundRect(c, x + 0.1 * q, y - 0.92 * q, 0.7 * q, 0.3 * q, 0.12 * q); c.fill();
    c.fillStyle = quilt; RoundRect(c, x - 0.97 * q, y - 0.55 * q, 1.94 * q, 0.42 * q, 0.08 * q); c.fill();
    c.fillStyle = "rgba(255,255,255,0.5)"; c.fillRect(x - 0.97 * q, y - 0.55 * q, 1.94 * q, 0.07 * q);
    c.fillStyle = "#b08a6a"; c.fillRect(x - 0.92 * q, y - 0.15 * q, 0.1 * q, 0.15 * q); c.fillRect(x + 0.82 * q, y - 0.15 * q, 0.1 * q, 0.15 * q);
}

function LampGlow(c : CanvasRenderingContext2D, x : number, y : number, r : number) : void
{
    const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, "rgba(255,236,180,0.6)"); g.addColorStop(1, "rgba(255,236,180,0)");
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
}

const BEDROOM : DreamWorld = {
    traffic : [["#ffd0e0", "#a06a80"], ["#d8d0ff", "#6a60a8"], ["#fff0c8", "#a08a5a"], ["#c8ecff", "#5a88a8"]],
    grain : 0.06,

    sky(c, _v, x0, y0, w)
    {
        SkyFill(c, x0, y0, w, [[0, "#a8c4f0"], [0.55, "#e6d8f4"], [1, "#ffe0d0"]]);
        Across(x0, w, LW, (ox, i) =>
        {
            CloudBank(c, ox + 60, 160, 110, 20, 21 + i * 5, "#ffffff", "#f0dcf0");
            CloudBank(c, ox + 300, 135, 120, 20, 22 + i * 5, "#ffffff", "#f0dcf0");
            CloudBank(c, ox + 180, 268, 200, 20, 23 + i * 5, "#ffffff", "#f0dcf0");
        });
    },

    // The bedroom adrift in the sky: a bed, a wardrobe, a door left open, a window with curtains
    // blowing and only sky behind it, picture frames, a lamp, all bobbing gently.
    skyLive(ctx, v, t, shift)
    {
        const b1 = Math.sin(t * 0.6) * 5, b2 = Math.sin(t * 0.5 + 2) * 6, b3 = Math.sin(t * 0.7 + 4) * 4;
        FloatingBed(ctx, 92, 138 + b1, 1, "#ffb8cc");
        FloatingDoor(ctx, 262, 128 + b2, 0.85, 0.35);
        ctx.save(); ctx.translate(326, 196 + b3); ctx.rotate(0.06); Wardrobe(ctx, 0, 0, 26); ctx.restore();
        // Two picture frames hanging from nothing
        for(const [fx, fy, fw, fh, col] of [[168, 112 + b3, 22, 16, "#ffb8cc"], [196, 120 + b1 * 0.5, 14, 18, "#a8d0f0"]] as [number, number, number, number, string][])
        {
            ctx.fillStyle = "#e8c8a8"; ctx.fillRect(fx - fw / 2 - 2, fy - fh / 2 - 2, fw + 4, fh + 4);
            ctx.fillStyle = col; ctx.fillRect(fx - fw / 2, fy - fh / 2, fw, fh);
            ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.beginPath(); ctx.arc(fx - fw * 0.15, fy - fh * 0.1, fh * 0.18, 0, 7); ctx.fill();
        }
        // A window frame with its curtains blowing
        const wx = 200, wy = 212 + b1 * 0.6;
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.fillRect(wx - 16, wy - 22, 32, 3); ctx.fillRect(wx - 16, wy + 18, 32, 3); ctx.fillRect(wx - 16, wy - 22, 3, 43); ctx.fillRect(wx + 13, wy - 22, 3, 43); ctx.fillRect(wx - 1, wy - 22, 2, 43);
        for(const side of [-1, 1])
        {
            const sw = Math.sin(t * 1.5 + side) * 5;
            ctx.fillStyle = "rgba(255,214,230,0.85)"; ctx.beginPath(); ctx.moveTo(wx + side * 18, wy - 24);
            ctx.quadraticCurveTo(wx + side * (26 + sw), wy, wx + side * (22 + sw * 1.6), wy + 24); ctx.lineTo(wx + side * 14, wy + 24);
            ctx.quadraticCurveTo(wx + side * 12, wy, wx + side * 14, wy - 24); ctx.closePath(); ctx.fill();
        }
        // A floating lamp
        const lx = 38, ly = 236 + b2 * 0.5;
        LampGlow(ctx, lx, ly - 4, 34);
        ctx.fillStyle = "#ffd6a0"; ctx.beginPath(); ctx.moveTo(lx - 10, ly); ctx.lineTo(lx - 6, ly - 12); ctx.lineTo(lx + 6, ly - 12); ctx.lineTo(lx + 10, ly); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#c9a07a"; ctx.fillRect(lx - 1, ly, 2, 12); ctx.fillRect(lx - 6, ly + 12, 12, 3);
        // More of the room drifting in the sky past the column, on wide screens
        if(v.x1 - shift > LW + 40) { FloatingBed(ctx, LW + 110, 150 - b2, 0.8, "#c8d8ff"); FloatingDoor(ctx, LW + 230, 140 + b1, 0.8, 0.5); }
        if(v.x0 - shift < -40) { ctx.save(); ctx.translate(-90, 205 + b1); Bookshelf(ctx, 0, 0, 26, 9); ctx.restore(); FloatingDoor(ctx, -210, 135 + b3, 0.8, 0.2); }
    },

    ground(ctx, v, R)
    {
        GroundFill(ctx, v, "#f6ecfa", "#e8d8f4");
        for(const r of R)
        {
            if(r.z > 60 || r.idx % 2) continue;
            const k = Mulberry32(r.idx * 5);
            for(let i = 0; i < 4; i++)
            {
                const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.6 + k() * 7) * r.sc, rad = (0.4 + k() * 0.5) * r.sc;
                Puff(ctx, x, r.y - rad * 0.3, rad, "#ffffff", "#ecdcf2");
            }
        }
    },

    row(c, a, b)
    {
        // A long rug: soft pink with woven bands and a fringe
        c.fillStyle = b.idx % 2 ? "#f8c8d8" : "#f4c0d2"; Quad(c, a, b, -1.9, 1.9);
        if(b.idx % 4 === 0) { c.fillStyle = "#fff0f4"; Quad(c, a, b, -1.9, 1.9); }
        c.fillStyle = "#d898b4"; Quad(c, a, b, -1.9, -1.78); Quad(c, a, b, 1.78, 1.9);
        if(b.idx % 2 === 0) { c.fillStyle = "#ffffff"; Quad(c, a, b, -0.6, -0.54); Quad(c, a, b, 0.54, 0.6); }
        c.fillStyle = "#fff6fa"; Quad(c, a, b, -1.98, -1.9); Quad(c, a, b, 1.9, 1.98);
    },

    props : [
        { prop : 0, period : 14, phase : 6, x : alt(2.6) },
        { prop : 1, period : 30, phase : 12, x : alt(-3.5) },
        { prop : 2, period : 34, phase : 26, x : alt(3.6) },
        { prop : 3, period : 26, phase : 4, x : alt(-3.3) },
        { prop : 4, period : 40, phase : 18, x : alt(3.4) },
        { prop : 5, period : 22, phase : 15, x : alt(2.25) },
        { prop : 6, period : 36, phase : 31, x : alt(-4.5) },
        { prop : 7, period : 48, phase : 40, x : alt(3.1) },
        { prop : 8, period : 26, phase : 20, x : alt(4.8) },
    ] as PropRow[],

    prop(c, _v, prop, n, p, t)
    {
        const q = p.sc, x = p.x, y = p.y;
        // Furniture floats a little over the cloud floor, bobbing.
        const fy = y - (0.08 + 0.05 * Math.sin(t * 1.2 + n)) * q;
        switch(prop)
        {
            case 0:
            {
                // A nightstand with its lamp lit
                LampGlow(c, x, fy - 1.15 * q, 1.1 * q);
                c.fillStyle = "#e8c8a8"; c.fillRect(x - 0.35 * q, fy - 0.7 * q, 0.7 * q, 0.7 * q);
                c.fillStyle = "#d4b090"; c.fillRect(x - 0.3 * q, fy - 0.45 * q, 0.6 * q, 0.04 * q);
                c.fillStyle = "#a07a5a"; c.beginPath(); c.arc(x, fy - 0.28 * q, 0.03 * q, 0, 7); c.fill();
                c.fillStyle = "#c9a07a"; c.fillRect(x - 0.03 * q, fy - 1.05 * q, 0.06 * q, 0.35 * q);
                c.fillStyle = "#ffe0b0"; c.beginPath(); c.moveTo(x - 0.25 * q, fy - 1.05 * q); c.lineTo(x - 0.15 * q, fy - 1.35 * q); c.lineTo(x + 0.15 * q, fy - 1.35 * q); c.lineTo(x + 0.25 * q, fy - 1.05 * q); c.closePath(); c.fill();
                break;
            }
            case 1: BedSide(c, x, fy, q, ["#ffb8cc", "#c8d8ff", "#fff0b8"][n % 3]); break;
            case 2: Wardrobe(c, x, fy, q); break;
            case 3: Dresser(c, x, fy, q); break;
            case 4: Bookshelf(c, x, fy, q, n * 7 + 1); break;
            case 5:
            {
                // A pair of fluffy slippers by the rug
                for(const dx of [-0.13, 0.13])
                {
                    c.fillStyle = "#ffc8dc"; c.beginPath(); c.ellipse(x + dx * q, y - 0.06 * q, 0.1 * q, 0.07 * q, 0, 0, 7); c.fill();
                    c.fillStyle = "#ffffff"; c.beginPath(); c.ellipse(x + dx * q, y - 0.1 * q, 0.08 * q, 0.04 * q, 0, 0, 7); c.fill();
                }
                break;
            }
            case 6:
            {
                // A piece of bedroom wall adrift: wallpaper, a poster and two frames
                const wy = fy - 0.6 * q;
                c.fillStyle = "#fff0e0"; c.fillRect(x - 1.3 * q, wy - 2.1 * q, 2.6 * q, 2.1 * q);
                c.fillStyle = "rgba(255,170,200,0.35)";
                for(let k = 0; k < 6; k++) c.fillRect(x - 1.3 * q + k * 0.45 * q, wy - 2.1 * q, 0.18 * q, 2.1 * q);
                c.fillStyle = "#e8c8a8"; c.fillRect(x - 1.3 * q, wy - 0.1 * q, 2.6 * q, 0.1 * q);
                c.fillStyle = "#6a8ad8"; c.fillRect(x - 1.05 * q, wy - 1.85 * q, 0.75 * q, 1.0 * q);
                c.fillStyle = "#ffe066"; c.beginPath(); c.arc(x - 0.68 * q, wy - 1.45 * q, 0.18 * q, 0, 7); c.fill();
                c.fillStyle = "#ffffff"; c.fillRect(x - 0.95 * q, wy - 1.05 * q, 0.55 * q, 0.08 * q);
                c.fillStyle = "#d4b090"; c.fillRect(x + 0.1 * q, wy - 1.75 * q, 0.5 * q, 0.42 * q); c.fillRect(x + 0.7 * q, wy - 1.55 * q, 0.42 * q, 0.55 * q);
                c.fillStyle = "#ffd0e0"; c.fillRect(x + 0.15 * q, wy - 1.7 * q, 0.4 * q, 0.32 * q);
                c.fillStyle = "#c8f0d8"; c.fillRect(x + 0.75 * q, wy - 1.5 * q, 0.32 * q, 0.45 * q);
                break;
            }
            case 7:
            {
                // A desk with a bendy desk lamp
                c.fillStyle = "#e8c8a8"; c.fillRect(x - 0.7 * q, fy - 0.78 * q, 1.4 * q, 0.1 * q);
                c.fillRect(x - 0.65 * q, fy - 0.7 * q, 0.08 * q, 0.7 * q); c.fillRect(x + 0.57 * q, fy - 0.7 * q, 0.08 * q, 0.7 * q);
                c.fillStyle = "#d4b090"; c.fillRect(x + 0.05 * q, fy - 0.7 * q, 0.52 * q, 0.35 * q);
                c.strokeStyle = "#8ab8f0"; c.lineWidth = Math.max(1, 0.05 * q); c.beginPath();
                c.moveTo(x - 0.45 * q, fy - 0.8 * q); c.lineTo(x - 0.35 * q, fy - 1.25 * q); c.lineTo(x - 0.1 * q, fy - 1.4 * q); c.stroke();
                c.fillStyle = "#8ab8f0"; c.beginPath(); c.moveTo(x - 0.18 * q, fy - 1.45 * q); c.lineTo(x + 0.08 * q, fy - 1.38 * q); c.lineTo(x - 0.02 * q, fy - 1.22 * q); c.closePath(); c.fill();
                LampGlow(c, x - 0.02 * q, fy - 1.0 * q, 0.6 * q);
                c.fillStyle = "#ffffff"; c.fillRect(x - 0.25 * q, fy - 0.86 * q, 0.3 * q, 0.06 * q);
                break;
            }
            default: FloatingDoor(c, x, fy - 1.1 * q, q / 22, 0.4); break;
        }
    },
};

// ---- 4. Bubble bath ocean -----------------------------------------------------------------------

function SoapBubble(c : CanvasRenderingContext2D, x : number, y : number, r : number, t : number) : void
{
    const g = c.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.35)"); g.addColorStop(0.7, "rgba(255,255,255,0.05)"); g.addColorStop(0.9, "rgba(190,160,255,0.3)"); g.addColorStop(1, "rgba(120,220,255,0.45)");
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.strokeStyle = `hsla(${Math.round((t * 40 + x) % 360)},80%,80%,0.55)`; c.lineWidth = Math.max(1, r * 0.05); c.stroke();
    c.fillStyle = "rgba(255,255,255,0.8)"; c.beginPath(); c.ellipse(x - r * 0.4, y - r * 0.45, r * 0.2, r * 0.1, -0.6, 0, 7); c.fill();
}

function Duck(c : CanvasRenderingContext2D, x : number, y : number, sz : number) : void
{
    c.fillStyle = "rgba(120,150,190,0.18)"; c.beginPath(); c.ellipse(x, y + 0.05 * sz, 0.9 * sz, 0.18 * sz, 0, 0, 7); c.fill();
    c.fillStyle = "#ffd94a"; c.beginPath(); c.ellipse(x, y - 0.35 * sz, 0.85 * sz, 0.42 * sz, 0, 0, 7); c.fill();
    c.beginPath(); c.moveTo(x + 0.6 * sz, y - 0.5 * sz); c.quadraticCurveTo(x + 1.05 * sz, y - 0.75 * sz, x + 0.75 * sz, y - 0.25 * sz); c.fill();
    c.beginPath(); c.arc(x - 0.45 * sz, y - 0.95 * sz, 0.38 * sz, 0, 7); c.fill();
    c.fillStyle = "#ff9a3a"; c.beginPath(); c.ellipse(x - 0.88 * sz, y - 0.9 * sz, 0.2 * sz, 0.08 * sz, 0.1, 0, 7); c.fill();
    c.fillStyle = "#3a2a4a"; c.beginPath(); c.arc(x - 0.55 * sz, y - 1.05 * sz, 0.05 * sz, 0, 7); c.fill();
    c.fillStyle = "rgba(255,255,255,0.55)"; c.beginPath(); c.ellipse(x - 0.3 * sz, y - 1.1 * sz, 0.1 * sz, 0.05 * sz, -0.5, 0, 7); c.fill();
    c.fillStyle = "rgba(230,170,20,0.5)"; c.beginPath(); c.ellipse(x + 0.1 * sz, y - 0.4 * sz, 0.35 * sz, 0.14 * sz, 0.2, 0, Math.PI); c.fill();
}

const BATH : DreamWorld = {
    traffic : [["#ffffff", "#7aa0c0"], ["#ffe066", "#b08a20"], ["#ffb0c8", "#a05a78"], ["#9ee0f0", "#3a8aa0"]],
    grain : 0.04,

    sky(c, _v, x0, y0, w)
    {
        SkyFill(c, x0, y0, w, [[0, "#9edcf0"], [0.6, "#d8f2fa"], [1, "#ffe6f0"]]);
        // A giant tap far off, pouring into the foam
        c.fillStyle = "#dfe8f0"; RoundRect(c, 46, 160, 12, 112, 4); c.fill(); RoundRect(c, 30, 150, 70, 16, 8); c.fill(); RoundRect(c, 84, 160, 16, 26, 4); c.fill();
        c.fillStyle = "rgba(255,255,255,0.7)"; c.fillRect(48, 164, 3, 100); c.fillRect(34, 153, 60, 3);
        c.fillStyle = "rgba(190,235,255,0.7)"; c.fillRect(87, 186, 10, 100);
        c.fillStyle = "#c8a8e0"; RoundRect(c, 40, 140, 26, 10, 5); c.fill();
        // The foam bank on the horizon, all the way across
        Across(x0, w, 22, (ox, i) => { const k = ((i % 12) + 12) % 12; Puff(c, ox + 4, HY - 4 - (k % 3) * 3, 14 + (k % 4) * 3, "#ffffff", "#f2e0f0"); });
    },

    skyLive(ctx, v, t, shift)
    {
        // Soap bubbles drifting up the sky
        const bb = Mulberry32(31), w = v.x1 - v.x0;
        for(let i = 0; i < 8; i++)
        {
            const x = v.x0 - shift + bb() * w, base = 60 + bb() * 200, sp = 8 + bb() * 8, r = 10 + bb() * 22;
            let y = (base - t * sp) % 220; if(y < 0) y += 220;
            SoapBubble(ctx, x + Math.sin(t + i) * 8, y + 70, r, t);
        }
    },

    ground(ctx, v, R)
    {
        GroundFill(ctx, v, "#fff4fa", "#f4e2f2");
        // Foam: soft heaps, bigger close by, with little bubbles in them
        ctx.strokeStyle = "rgba(170,200,255,0.6)"; ctx.lineWidth = 1;
        for(const r of R)
        {
            if(r.z > 80) continue;
            const k = Mulberry32(r.idx * 9 + 2);
            for(let i = 0; i < 5; i++)
            {
                const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.3 + k() * 8) * r.sc, rad = (0.3 + k() * 0.45) * r.sc;
                Puff(ctx, x, r.y - rad * 0.4, rad, "#ffffff", "#ecd6ec");
                if(rad > 6 && k() < 0.5) { ctx.beginPath(); ctx.arc(x + rad * 0.3, r.y - rad * 0.7, rad * 0.18, 0, 7); ctx.stroke(); }
            }
        }
    },

    row(c, a, b)
    {
        // Bath tiles, white with pale blue grout
        for(let j = 0; j < 6; j++) { c.fillStyle = (j + b.idx) % 2 ? "#ffffff" : "#e2f4fa"; Quad(c, a, b, -1.95 + j * 0.65, -1.95 + (j + 1) * 0.65); }
        c.fillStyle = "#a8d4ea";
        for(let x = -1.95; x <= 1.96; x += 0.65) Quad(c, a, b, x - 0.015, x + 0.015);
        c.fillStyle = "#9ad0e8"; Quad(c, a, b, -0.6, -0.54); Quad(c, a, b, 0.54, 0.6);
    },

    props : [
        { prop : 0, period : 16, phase : 7, x : alt(3.5) },
        { prop : 1, period : 23, phase : 15, x : alt(-5.2) },
    ] as PropRow[],

    prop(c, _v, prop, n, p, t)
    {
        const q = p.sc;
        if(prop === 0) Duck(c, p.x, p.y + Math.sin(t * 2 + n) * 0.06 * q, 0.95 * q);
        else
        {
            // A little duck further out, and a bar of soap on the foam
            Duck(c, p.x, p.y + Math.sin(t * 2.4 + n) * 0.05 * q, 0.55 * q);
            c.fillStyle = "#ffc8dc"; RoundRect(c, p.x + 0.8 * q, p.y - 0.25 * q, 0.6 * q, 0.25 * q, 0.1 * q); c.fill();
            c.fillStyle = "rgba(255,255,255,0.6)"; c.fillRect(p.x + 0.9 * q, p.y - 0.22 * q, 0.35 * q, 0.05 * q);
        }
    },
};

// ---- 5. Old TV world ------------------------------------------------------------------------------

const TV_COLS = ["#e8dcc4", "#d8e8e0", "#f0d4dc", "#dcd4f4"];

// A small television: sky or static on the screen, knobs, rabbit ears.
function TvSet(c : CanvasRenderingContext2D, x : number, y : number, w : number, h : number, col : string, stat : boolean, t : number, seed : number) : void
{
    c.fillStyle = "rgba(60,40,80,0.18)"; c.fillRect(x - w * 0.48, y - 1, w * 0.96, 2);
    c.fillStyle = col; RoundRect(c, x - w / 2, y - h, w, h, w * 0.08); c.fill();
    c.fillStyle = "rgba(0,0,0,0.12)"; c.fillRect(x + w * 0.3, y - h * 0.85, w * 0.12, h * 0.7);
    const sx = x - w * 0.42, sy = y - h * 0.88, sw = w * 0.68, sh = h * 0.76;
    c.save(); RoundRect(c, sx, sy, sw, sh, w * 0.1); c.clip();
    if(!stat)
    {
        const g = c.createLinearGradient(0, sy, 0, sy + sh); g.addColorStop(0, "#5aa8f0"); g.addColorStop(1, "#cfeaff");
        c.fillStyle = g; c.fillRect(sx, sy, sw, sh);
        c.fillStyle = "rgba(255,255,255,0.9)"; const cx = sx + sw * (0.3 + 0.4 * ((t * 0.05 + seed * 0.37) % 1));
        c.beginPath(); c.arc(cx, sy + sh * 0.4, sh * 0.12, 0, 7); c.arc(cx + sh * 0.14, sy + sh * 0.36, sh * 0.15, 0, 7); c.arc(cx + sh * 0.3, sy + sh * 0.42, sh * 0.1, 0, 7); c.fill();
    }
    else
    {
        c.fillStyle = "#b8b4c8"; c.fillRect(sx, sy, sw, sh);
        const r = Mulberry32(Math.floor(t * 12) + seed * 101);
        for(let i = 0; i < 14; i++) { c.fillStyle = r() < 0.5 ? "#f4f2ff" : "#6a6680"; c.fillRect(sx + r() * sw, sy + r() * sh, sw * 0.3 * r(), Math.max(1, sh * 0.05)); }
    }
    c.restore();
    c.fillStyle = "rgba(255,255,255,0.35)"; c.beginPath(); c.ellipse(sx + sw * 0.25, sy + sh * 0.2, sw * 0.12, sh * 0.06, -0.4, 0, 7); c.fill();
    c.fillStyle = "#6a5a7a"; c.beginPath(); c.arc(x + w * 0.36, y - h * 0.6, w * 0.035, 0, 7); c.arc(x + w * 0.36, y - h * 0.4, w * 0.035, 0, 7); c.fill();
    c.strokeStyle = "#6a5a7a"; c.lineWidth = Math.max(1, w * 0.02); c.beginPath(); c.moveTo(x, y - h); c.lineTo(x - w * 0.22, y - h * 1.45); c.moveTo(x, y - h); c.lineTo(x + w * 0.18, y - h * 1.5); c.stroke();
}

// The big set in the sky. Cabinet in column coordinates; the screen is drawn live.
const BIG = { x0 : 24, x1 : 336, top : 104, sx0 : 44, sx1 : 262, sy0 : 122, sy1 : HY - 10, r : 26 };

function BigScreenPath(c : CanvasRenderingContext2D) : void
{
    // Rounded CRT glass: the corners bulge a little more than a plain rounded rectangle.
    const { sx0, sx1, sy0, sy1 } = BIG, b = 10;
    c.beginPath();
    c.moveTo(sx0 + 24, sy0);
    c.quadraticCurveTo((sx0 + sx1) / 2, sy0 - b, sx1 - 24, sy0);
    c.quadraticCurveTo(sx1, sy0, sx1, sy0 + 24);
    c.quadraticCurveTo(sx1 + b * 0.6, (sy0 + sy1) / 2, sx1, sy1 - 24);
    c.quadraticCurveTo(sx1, sy1, sx1 - 24, sy1);
    c.quadraticCurveTo((sx0 + sx1) / 2, sy1 + b, sx0 + 24, sy1);
    c.quadraticCurveTo(sx0, sy1, sx0, sy1 - 24);
    c.quadraticCurveTo(sx0 - b * 0.6, (sy0 + sy1) / 2, sx0, sy0 + 24);
    c.quadraticCurveTo(sx0, sy0, sx0 + 24, sy0);
    c.closePath();
}

const TV : DreamWorld = {
    traffic : [["#f0e6d0", "#8a7a60"], ["#b8d8ff", "#4a6a9a"], ["#ffb8a8", "#a0584a"], ["#c8f0d8", "#5a9a70"]],
    grain : 0.07,

    sky(c, _v, x0, y0, w)
    {
        SkyFill(c, x0, y0, w, [[0, "#c8c0e0"], [1, "#f2e6ee"]]);
        // Stacks of small sets either side of the big one
        const wr = Mulberry32(41);
        Across(x0, w, LW, (ox, i) =>
        {
            for(let row = 0; row < 3; row++)
            {
                for(let k = 0; k < 16; k++)
                {
                    const x = ox + k * 23 + 6 + (row % 2) * 10, y = HY - row * 19;
                    if(i === 0 && x > BIG.x0 - 8 && x < BIG.x1 + 8) continue;
                    TvSet(c, x, y, 22, 18, TV_COLS[(k + row) % 3], wr() < 0.18, 0, k + row * 16);
                }
            }
        });
        // The big cabinet: wood grain, a speaker grille, two knobs, rabbit ears on top
        const { x0 : bx0, x1 : bx1, top } = BIG, bh = HY + 2 - top;
        c.fillStyle = "rgba(60,40,60,0.2)"; c.fillRect(bx0 + 6, HY - 2, bx1 - bx0 - 12, 5);
        const wood = c.createLinearGradient(0, top, 0, HY); wood.addColorStop(0, "#b8805a"); wood.addColorStop(1, "#8a5a3a");
        c.fillStyle = wood; RoundRect(c, bx0, top, bx1 - bx0, bh, 18); c.fill();
        c.save(); RoundRect(c, bx0, top, bx1 - bx0, bh, 18); c.clip();
        const gr = Mulberry32(77);
        c.lineWidth = 1.2;
        for(let k = 0; k < 26; k++)
        {
            const y = top + 4 + k * (bh / 26) + gr() * 3, amp = 2 + gr() * 4, ph = gr() * 6;
            c.strokeStyle = k % 3 ? "rgba(90,50,30,0.22)" : "rgba(230,180,130,0.18)";
            c.beginPath(); c.moveTo(bx0, y);
            for(let x = bx0; x <= bx1; x += 12) c.lineTo(x, y + Math.sin(x * 0.03 + ph) * amp);
            c.stroke();
        }
        c.restore();
        c.strokeStyle = "rgba(255,230,200,0.35)"; c.lineWidth = 2; RoundRect(c, bx0 + 2, top + 2, bx1 - bx0 - 4, bh - 4, 16); c.stroke();
        // Screen bezel
        c.fillStyle = "#3a2a2a"; c.save(); c.translate((BIG.sx0 + BIG.sx1) / 2, (BIG.sy0 + BIG.sy1) / 2); c.scale(1.05, 1.07); c.translate(-(BIG.sx0 + BIG.sx1) / 2, -(BIG.sy0 + BIG.sy1) / 2); BigScreenPath(c); c.fill(); c.restore();
        // Side panel: grille and knobs
        const px = BIG.sx1 + 14, pw = bx1 - px - 14;
        c.fillStyle = "#6a4430"; RoundRect(c, px, BIG.sy0, pw, BIG.sy1 - BIG.sy0, 8); c.fill();
        c.strokeStyle = "rgba(30,15,10,0.5)"; c.lineWidth = 2; c.beginPath();
        for(let y = BIG.sy0 + 74; y < BIG.sy1 - 8; y += 6) { c.moveTo(px + 8, y); c.lineTo(px + pw - 8, y); }
        c.stroke();
        for(const [ky, kr] of [[BIG.sy0 + 22, 11], [BIG.sy0 + 52, 9]])
        {
            c.fillStyle = "#e8dcc4"; c.beginPath(); c.arc(px + pw / 2, ky, kr, 0, 7); c.fill();
            c.fillStyle = "#c8b8a0"; c.beginPath(); c.arc(px + pw / 2, ky, kr * 0.7, 0, 7); c.fill();
            c.strokeStyle = "#5a4a3a"; c.lineWidth = 2; c.beginPath(); c.moveTo(px + pw / 2, ky); c.lineTo(px + pw / 2 + kr * 0.6, ky - kr * 0.5); c.stroke();
        }
        // Little feet and the rabbit ears
        c.fillStyle = "#5a3a2a"; c.fillRect(bx0 + 30, HY - 2, 14, 5); c.fillRect(bx1 - 44, HY - 2, 14, 5);
        const ex = (bx0 + bx1) / 2;
        c.fillStyle = "#4a3a3a"; c.beginPath(); c.ellipse(ex, top, 18, 7, 0, Math.PI, 2 * Math.PI); c.fill();
        c.strokeStyle = "#5a4a5a"; c.lineWidth = 2.2; c.lineCap = "round"; c.beginPath(); c.moveTo(ex - 4, top - 5); c.lineTo(ex - 52, top - 44); c.moveTo(ex + 4, top - 5); c.lineTo(ex + 46, top - 50); c.stroke();
        c.fillStyle = "#c8c0d8"; c.beginPath(); c.arc(ex - 52, top - 44, 3, 0, 7); c.arc(ex + 46, top - 50, 3, 0, 7); c.fill();
        c.lineCap = "butt";
    },

    // The big screen shows the sky: clouds sliding by, a pastel sun, scanlines, the glass glare.
    skyLive(ctx, _v, t)
    {
        const { sx0, sx1, sy0, sy1 } = BIG, sw = sx1 - sx0, sh = sy1 - sy0;
        ctx.save(); BigScreenPath(ctx); ctx.clip();
        const g = ctx.createLinearGradient(0, sy0, 0, sy1); g.addColorStop(0, "#5aa8f0"); g.addColorStop(0.7, "#a8d4f8"); g.addColorStop(1, "#e6f2ff");
        ctx.fillStyle = g; ctx.fillRect(sx0 - 8, sy0 - 12, sw + 16, sh + 24);
        const sun = ctx.createRadialGradient(sx0 + sw * 0.75, sy0 + sh * 0.3, 0, sx0 + sw * 0.75, sy0 + sh * 0.3, 60);
        sun.addColorStop(0, "rgba(255,250,220,0.95)"); sun.addColorStop(0.3, "rgba(255,240,200,0.6)"); sun.addColorStop(1, "rgba(255,240,200,0)");
        ctx.fillStyle = sun; ctx.fillRect(sx0, sy0, sw, sh);
        for(let k = 0; k < 4; k++)
        {
            const span = sw + 160, x = sx0 - 80 + (((t * (6 + k * 2) + k * 97) % span) + span) % span, y = sy0 + 30 + k * 26;
            CloudBank(ctx, x, y, 60 - k * 6, 14 - k, 60 + k, "#ffffff", "#e6eeff");
        }
        // Scanlines and a soft vignette at the curved edges
        ctx.fillStyle = "rgba(0,0,40,0.07)";
        for(let y = sy0; y < sy1; y += 3) ctx.fillRect(sx0 - 8, y, sw + 16, 1);
        const vg = ctx.createRadialGradient((sx0 + sx1) / 2, (sy0 + sy1) / 2, sh * 0.35, (sx0 + sx1) / 2, (sy0 + sy1) / 2, sw * 0.7);
        vg.addColorStop(0, "rgba(20,10,40,0)"); vg.addColorStop(1, "rgba(20,10,40,0.35)");
        ctx.fillStyle = vg; ctx.fillRect(sx0 - 8, sy0 - 12, sw + 16, sh + 24);
        // Now and then the picture rolls, like an old set losing hold
        const roll = (t % 9) / 9;
        if(roll > 0.9) { ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(sx0, sy0 + sh * ((roll - 0.9) * 10), sw, 10); }
        ctx.restore();
        ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.beginPath(); ctx.ellipse(sx0 + sw * 0.24, sy0 + sh * 0.18, sw * 0.16, sh * 0.06, -0.3, 0, 7); ctx.fill();
    },

    ground(ctx, v, R)
    {
        GroundFill(ctx, v, "#e2d6ea", "#cbbcdc");
        ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1; ctx.beginPath();
        for(const r of R) { if(r.idx % 2) continue; ctx.moveTo(v.x0, r.y); ctx.lineTo(v.x1, r.y); }
        ctx.stroke();
    },

    row(c, a, b)
    {
        // The road is a long screen: dark glass with an RGB split on the lines
        c.fillStyle = b.idx % 2 ? "#2a3a6a" : "#2e3e70"; Quad(c, a, b, -1.95, 1.95);
        c.fillStyle = "rgba(120,180,255,0.25)"; Quad(c, a, b, -1.95, -1.85); Quad(c, a, b, 1.85, 1.95);
        if(b.idx % 2 === 0)
        {
            c.fillStyle = "rgba(255,80,120,0.6)"; Quad(c, a, b, -0.63, -0.57); Quad(c, a, b, 0.51, 0.57);
            c.fillStyle = "rgba(80,230,255,0.6)"; Quad(c, a, b, -0.57, -0.51); Quad(c, a, b, 0.57, 0.63);
            c.fillStyle = "#ffffff"; Quad(c, a, b, -0.585, -0.555); Quad(c, a, b, 0.555, 0.585);
        }
    },

    props : [
        { prop : 0, period : 7, phase : 3, x : (n : number) => (n % 2 ? 2.8 : -2.8) },
        { prop : 1, period : 7, phase : 3, x : (n : number) => (n % 2 ? -4.8 : 4.8) },
    ] as PropRow[],

    prop(c, _v, prop, n, p, t)
    {
        const id = n * 2 + prop, stat = Mulberry32(id * 3 + 1)() < 0.2;
        TvSet(c, p.x, p.y, 1.5 * p.sc, 1.2 * p.sc, TV_COLS[id % 4], stat, t, id);
    },

    // Static creeping in at the very edges, and a faint rolling bar
    overlay(ctx, v, t)
    {
        const r = Mulberry32(Math.floor(t * 15)), w = v.x1 - v.x0;
        for(let i = 0; i < 30; i++)
        {
            ctx.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.35)" : "rgba(80,70,110,0.3)";
            ctx.fillRect(v.x0 + r() * w, v.y0 + r() * 8, 4 + r() * 18, 1.2);
        }
        const h = v.y1 - v.y0, by = v.y0 + ((t * 60) % (h + 120)) - 60;
        const bg = ctx.createLinearGradient(0, by - 40, 0, by + 40);
        bg.addColorStop(0, "rgba(255,255,255,0)"); bg.addColorStop(0.5, "rgba(255,255,255,0.05)"); bg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = bg; ctx.fillRect(v.x0, by - 40, w, 80);
    },
};

export const DREAMS_A : Record<string, DreamWorld> = { mall : MALL, play : PLAY, bedroom : BEDROOM, bath : BATH, tv : TV };
