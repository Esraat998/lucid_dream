// Dream worlds garden, arcade, upside, milk, hall. See World.ts for the layers. Ported from the
// dream idea pages (design/night-drive/mockups/dream-ideas-*.html), split into the day painter's
// layers. Glows come from cached sprites and repeated marks are batched into one path per colour,
// since these run every frame.

import { Mulberry32 } from "../../Rng";
import { CAM, HY, LW, Mix, Project, Quad, QuadPath, type Pt, type RoadFrame, type Row } from "../Airbrush";
import type { DreamWorld } from "./World";

// ---- shared helpers -------------------------------------------------------------------------------

// The road frame of this frame, kept by ground() so props can project points of their own (the
// far end of an arcade cabinet). ground() always runs before the props.
let FRAME : RoadFrame | null = null;
const s_q : Pt = { x : 0, y : 0, sc : 0 };

const GLOWS = new Map<string, HTMLCanvasElement>();
// A soft round glow in one colour with a bright core, cached by colour.
function Glow(col : string) : HTMLCanvasElement
{
    let c = GLOWS.get(col);
    if(c) return c;
    c = document.createElement("canvas"); c.width = c.height = 32;
    const x = c.getContext("2d")!, g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(0.2, col); g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, 32, 32);
    GLOWS.set(col, c);
    return c;
}

// A wall slice at x between rows a (far) and b (near), from height h0 to h1.
function Wall(c : CanvasRenderingContext2D, a : Row, b : Row, x : number, h0 : number, h1 : number) : void
{
    c.beginPath(); c.moveTo(a.cx + x * a.sc, a.y - h0 * a.sc); c.lineTo(a.cx + x * a.sc, a.y - h1 * a.sc);
    c.lineTo(b.cx + x * b.sc, b.y - h1 * b.sc); c.lineTo(b.cx + x * b.sc, b.y - h0 * b.sc); c.closePath(); c.fill();
}

// A flat slice at height h (0 is the floor) between x0 and x1.
function Flat(c : CanvasRenderingContext2D, a : Row, b : Row, x0 : number, x1 : number, h : number) : void
{
    c.beginPath(); c.moveTo(a.cx + x0 * a.sc, a.y - h * a.sc); c.lineTo(a.cx + x1 * a.sc, a.y - h * a.sc);
    c.lineTo(b.cx + x1 * b.sc, b.y - h * b.sc); c.lineTo(b.cx + x0 * b.sc, b.y - h * b.sc); c.closePath(); c.fill();
}

// How much fog swallows a row at depth z.
function Fog(z : number, far : number) : number { return Math.min(1, Math.pow(z / far, 1.3)); }

function Puff(c : CanvasRenderingContext2D, x : number, y : number, r : number, top : string, bot : string) : void
{
    const g = c.createLinearGradient(0, y - r, 0, y + r); g.addColorStop(0, top); g.addColorStop(1, bot);
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
}

function CloudBank(c : CanvasRenderingContext2D, x : number, y : number, w : number, sc : number, seed : number, top : string, bot : string) : void
{
    const r = Mulberry32(seed);
    for(let i = 0; i < 9; i++) { const px = x + (r() - 0.5) * w, py = y - r() * sc * 0.6, pr = sc * (0.35 + r() * 0.4); Puff(c, px, py, pr, top, bot); }
}

// The road's lane dashes, shared by every world's row.
function Dashes(c : CanvasRenderingContext2D, a : Row, b : Row, col : string) : void
{
    if(b.idx % 2) return;
    c.fillStyle = col; c.beginPath(); QuadPath(c, a, b, -0.6, -0.54); QuadPath(c, a, b, 0.54, 0.6); c.fill();
}

const alt = (a : number, b : number = -a) => (n : number) => (n % 2 ? b : a);

// ---- 6. Butterfly garden at dusk ----------------------------------------------------------------------

const FLOWER_COLS = ["rgba(150,240,255,0.55)", "rgba(255,170,220,0.55)", "rgba(255,240,160,0.55)"];
const LANTERN_COLS = ["#ffb070", "#ff9aa8", "#ffd27a"];

function Moth(c : CanvasRenderingContext2D, x : number, y : number, sz : number, flap : number, col : string) : void
{
    const w = 0.35 + 0.65 * Math.abs(Math.sin(flap));
    c.save(); c.translate(x, y);
    for(const side of [-1, 1])
    {
        c.save(); c.scale(side * w, 1);
        c.fillStyle = col; c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(sz * 0.4, -sz * 0.9, sz * 1.3, -sz * 0.7, sz * 1.1, -sz * 0.05); c.bezierCurveTo(sz * 1.2, sz * 0.4, sz * 0.5, sz * 0.8, 0, sz * 0.15); c.fill();
        c.fillStyle = "rgba(255,255,255,0.55)"; c.beginPath(); c.arc(sz * 0.7, -sz * 0.3, sz * 0.18, 0, 7); c.fill();
        c.fillStyle = "rgba(120,90,140,0.45)"; c.beginPath(); c.arc(sz * 0.7, -sz * 0.3, sz * 0.08, 0, 7); c.fill();
        c.restore();
    }
    c.fillStyle = "#8a7a9a"; c.beginPath(); c.ellipse(0, sz * 0.05, sz * 0.09, sz * 0.4, 0, 0, 7); c.fill();
    c.strokeStyle = "#8a7a9a"; c.lineWidth = 0.8; c.beginPath();
    c.moveTo(0, -sz * 0.3); c.quadraticCurveTo(-sz * 0.2, -sz * 0.7, -sz * 0.35, -sz * 0.75);
    c.moveTo(0, -sz * 0.3); c.quadraticCurveTo(sz * 0.2, -sz * 0.7, sz * 0.35, -sz * 0.75); c.stroke();
    c.restore();
}

const garden : DreamWorld = {
    traffic : [["#f6e6ff", "#7a6a9a"], ["#ffd8a8", "#a87a4a"], ["#a8d8e8", "#4a7a8a"], ["#ffc0d0", "#a0607a"]],
    grain : 0.08,
    sky(c, _v, x0, y0, w)
    {
        const g = c.createLinearGradient(0, 0, 0, 290); g.addColorStop(0, "#6a6ab0"); g.addColorStop(0.45, "#c6a0d0"); g.addColorStop(0.85, "#ffc8a8"); g.addColorStop(1, "#ffe0b0");
        c.fillStyle = g; c.fillRect(x0, y0, w, HY + 3 - y0);
        // A crescent moon: a pale disc with the sky's colour bitten out of it.
        c.fillStyle = "#fff4dc"; c.beginPath(); c.arc(282, 112, 15, 0, 7); c.fill();
        c.fillStyle = "#8f80bd"; c.beginPath(); c.arc(289, 107, 14, 0, 7); c.fill();
        // A soft tree line on the horizon, all the way across.
        c.fillStyle = "#7a6aa0"; c.beginPath(); c.moveTo(x0, HY + 3);
        for(let x = x0; x <= x0 + w + 10; x += 10) c.lineTo(x, HY - 26 - Math.abs(Math.sin(x * 0.05)) * 18 - Math.sin(x * 0.013) * 8);
        c.lineTo(x0 + w, HY + 3); c.closePath(); c.fill();
    },
    ground(c, v, R, s, t)
    {
        FRAME = s;
        const g = c.createLinearGradient(0, HY, 0, v.y1); g.addColorStop(0, "#5a6a88"); g.addColorStop(1, "#3e5068");
        c.fillStyle = g; c.fillRect(v.x0, HY + 2, v.x1 - v.x0, v.y1 - HY);
        // Glowing flowers in the grass, breathing slowly.
        c.save(); c.globalCompositeOperation = "lighter";
        for(const r of R)
        {
            if(r.z > 70) continue;
            const k = Mulberry32(r.idx * 23 + 1), n = Math.min(12, 3 + Math.floor(60 / r.z));
            for(let i = 0; i < n; i++)
            {
                const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.3 + k() * 8) * r.sc, y = r.y - k() * 0.3 * r.sc, rad = Math.max(3, 0.4 * r.sc);
                const col = FLOWER_COLS[Math.floor(k() * 3)];
                c.globalAlpha = 0.6 + 0.4 * Math.sin(t * 2 + i + r.idx);
                c.drawImage(Glow(col), x - rad, y - rad, rad * 2, rad * 2);
            }
        }
        c.restore();
    },
    row(c, a, b)
    {
        c.fillStyle = b.idx % 2 ? "#b8aed0" : "#b2a8ca"; Quad(c, a, b, -1.9, 1.9);
        c.fillStyle = "#7a9a88"; Quad(c, a, b, -2.05, -1.9); Quad(c, a, b, 1.9, 2.05);
        Dashes(c, a, b, "#f4eaff");
    },
    props : [{ prop : 0, period : 10, phase : 4, x : alt(2.6) }],
    prop(c, _v, _prop, n, p, _t)
    {
        // A paper lantern hanging from a crooked pole.
        const q = p.sc, lx = p.x, ly = p.y - 2.2 * q, side = n % 2 ? -1 : 1, hx = lx + side * 0.3 * q;
        c.strokeStyle = "#4a4060"; c.lineWidth = Math.max(1, 0.05 * q); c.beginPath(); c.moveTo(lx, p.y); c.lineTo(lx, ly - 0.6 * q); c.lineTo(hx, ly - 0.6 * q); c.stroke();
        c.save(); c.globalCompositeOperation = "lighter"; c.globalAlpha = 0.6;
        c.drawImage(Glow("rgba(255,190,110,0.6)"), hx - 1.4 * q, ly - 1.4 * q, 2.8 * q, 2.8 * q); c.restore();
        c.fillStyle = LANTERN_COLS[((n % 3) + 3) % 3]; c.beginPath(); c.ellipse(hx, ly, 0.28 * q, 0.34 * q, 0, 0, 7); c.fill();
        c.strokeStyle = "rgba(160,80,40,0.35)"; c.lineWidth = Math.max(0.6, 0.02 * q); c.beginPath();
        for(const dy of [-0.15, 0, 0.15]) { c.moveTo(hx + 0.28 * q, ly + dy * q); c.ellipse(hx, ly + dy * q, 0.28 * q, 0.04 * q, 0, 0, 7); }
        c.stroke();
    },
    overlay(c, v, t)
    {
        // Big soft moths circling, and petals falling through the whole view.
        const W = v.x1 - v.x0, H = v.y1 - v.y0, mr = Mulberry32(51);
        for(let i = 0; i < 4; i++)
        {
            const cx = v.x0 + 40 + mr() * (W - 80), cy = 150 + mr() * 200, rad = 20 + mr() * 30, sp = 0.4 + mr() * 0.4, sz = 9 + mr() * 6;
            Moth(c, cx + Math.cos(t * sp + i) * rad, cy + Math.sin(t * sp * 1.3 + i) * rad * 0.5, sz, t * 9 + i, ["#f4e6ff", "#ffe0c8", "#e0f0ff"][i % 3]);
        }
        const n = Math.round(22 * W / LW);
        for(let i = 0; i < n; i++)
        {
            const x = v.x0 + (mr() * W + t * 14) % (W + 20) - 10, y = v.y0 + (mr() * H + t * (20 + mr() * 18)) % H;
            c.fillStyle = i % 2 ? "rgba(255,200,220,0.85)" : "rgba(255,230,240,0.8)";
            c.beginPath(); c.ellipse(x, y, 3.2, 1.6, t * 2 + i, 0, 7); c.fill();
        }
    },
};

// ---- 7. Frozen arcade -----------------------------------------------------------------------------

const ARC_FOG = "#5a3a8a", ARC_H = 7;
const CAB_COLS = ["#ff6fc8", "#5ff6ff", "#ffe36a", "#9a7aff", "#7dff9a"];
const CAB_LIGHT = CAB_COLS.map(c => Mix(c, "#ffffff", 0.35));
// Cabinets stand close to the aisle so the near ones still read beside the car.
const CAB_XI = 2.3, CAB_XO = 3.15, CAB_H = 2.3, CAB_L = 1.1;
const s_shapes : number[] = [];

// Corner of a cabinet: across x, at depth z, height h.
function At(x : number, z : number, h : number) : Pt
{
    const p = Project(FRAME!, x, z, s_q);
    p.y -= h * p.sc;
    return p;
}

function Cabinet(c : CanvasRenderingContext2D, side : number, z : number, col : number, t : number, id : number) : void
{
    if(z < 0.4 || z > 72 || !FRAME) return;
    const xi = side * CAB_XI, xo = side * CAB_XO, near = z < 30, glow = z < 12;
    let p = At(xi, z, 0); const a0x = p.x, a0y = p.y;
    p = At(xi, z, CAB_H); const a1x = p.x, a1y = p.y;
    p = At(xi, z + CAB_L, CAB_H); const b1x = p.x, b1y = p.y;
    p = At(xi, z + CAB_L, 0); const b0x = p.x, b0y = p.y;
    p = At(xo, z, 0); const o0x = p.x, o0y = p.y;
    p = At(xo, z, CAB_H); const o1x = p.x, o1y = p.y;
    // Face toward the aisle
    c.fillStyle = "#3a2a5a"; c.beginPath(); c.moveTo(a0x, a0y); c.lineTo(a1x, a1y); c.lineTo(b1x, b1y); c.lineTo(b0x, b0y); c.closePath(); c.fill();
    const panel = (h0 : number, h1 : number, z0 : number, z1 : number) =>
    {
        let q = At(xi, z0, h0); c.moveTo(q.x, q.y);
        q = At(xi, z1, h0); c.lineTo(q.x, q.y);
        q = At(xi, z1, h1); c.lineTo(q.x, q.y);
        q = At(xi, z0, h1); c.lineTo(q.x, q.y); c.closePath();
    };
    // Marquee and screen
    c.fillStyle = CAB_COLS[col]; c.beginPath(); panel(1.85, 2.15, z + 0.08, z + CAB_L - 0.08); c.fill();
    c.fillStyle = CAB_LIGHT[col]; c.beginPath(); panel(1.05, 1.65, z + 0.15, z + CAB_L - 0.15); c.fill();
    if(near)
    {
        // A game playing on the screen, and its glow on the carpet.
        c.fillStyle = "rgba(20,10,40,0.5)"; c.beginPath();
        const fl = Math.floor(t * 4 + id) % 3;
        for(let i = 0; i < 3; i++) if(i !== fl) panel(1.15 + i * 0.15, 1.22 + i * 0.15, z + 0.3, z + 0.6);
        c.fill();
        if(glow)
        {
            // Only the cabinets beside the car glow; far ones would pile up into a white blur.
            p = At(xi, z + CAB_L * 0.5, 1.4); const gx = p.x, gy = p.y, gs = 1.8 * p.sc;
            c.save(); c.globalCompositeOperation = "lighter"; c.globalAlpha = 0.22;
            c.drawImage(Glow(CAB_COLS[col]), gx - gs, gy - gs, gs * 2, gs * 2); c.restore();
        }
    }
    // Front panel toward the camera, with a slash of side art
    c.fillStyle = "#2a1e48"; c.beginPath(); c.moveTo(a0x, a0y); c.lineTo(a1x, a1y); c.lineTo(o1x, o1y); c.lineTo(o0x, o0y); c.closePath(); c.fill();
    c.fillStyle = CAB_COLS[col]; c.globalAlpha = 0.55; c.beginPath();
    const lx = (k : number) => a0x + (o0x - a0x) * k, ly = (k : number) => a0y + (a1y - a0y) * k;
    c.moveTo(lx(0.2), ly(0.2)); c.lineTo(lx(0.8), ly(0.55)); c.lineTo(lx(0.8), ly(0.7)); c.lineTo(lx(0.2), ly(0.35)); c.closePath(); c.fill();
    c.globalAlpha = 1;
}

const arcade : DreamWorld = {
    traffic : [["#ff7ac8", "#8a2a68"], ["#6ae8ff", "#1a6a8a"], ["#ffe36a", "#a8881a"], ["#b08aff", "#4a2aa0"]],
    grain : 0.06,
    sky(c, _v, x0, y0, w) { c.fillStyle = ARC_FOG; c.fillRect(x0, y0, w, HY + 3 - y0); },
    ground(c, v, R, s, _t)
    {
        FRAME = s;
        c.fillStyle = ARC_FOG; c.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        // The far end of the aisle glows.
        const v0 = R[0], gs = 120;
        c.save(); c.globalCompositeOperation = "lighter"; c.globalAlpha = 0.3;
        c.drawImage(Glow("rgba(255,160,230,0.7)"), v0.cx - gs, v0.y - 2 * v0.sc - gs, gs * 2, gs * 2); c.restore();
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i], f = Fog(a.z, 150);
            // Ceiling with soft light panels, carpet below
            c.fillStyle = Mix("#2a1a48", ARC_FOG, f); Flat(c, a, b, -40, 40, ARC_H);
            // Panels close overhead would loom over the HUD, so only the ones further down the aisle.
            if(b.idx % 3 === 0 && a.z > 14) { c.fillStyle = Mix("#cbb8ec", ARC_FOG, f * 0.8); for(const x of [-6, 0, 6]) Flat(c, a, b, x - 0.6, x + 0.6, ARC_H - 0.01); }
            c.fillStyle = Mix(b.idx % 2 ? "#3a2266" : "#36205f", ARC_FOG, f); Flat(c, a, b, -40, 40, 0);
            // The hall's back walls behind the cabinets, floor to ceiling, so no fog shows between.
            c.fillStyle = Mix("#26183f", ARC_FOG, f);
            for(const side of [-1, 1])
            {
                const x = side * (CAB_XO + 0.05);
                c.beginPath(); c.moveTo(a.cx + x * a.sc, a.y); c.lineTo(a.cx + x * a.sc, a.y - ARC_H * a.sc);
                c.lineTo(b.cx + x * b.sc, b.y - ARC_H * b.sc); c.lineTo(b.cx + x * b.sc, b.y); c.closePath(); c.fill();
            }
        }
        // Neon confetti on the carpet, one path per colour.
        const sh = s_shapes; sh.length = 0;
        for(const r of R)
        {
            if(r.z > 60) continue;
            const k = Mulberry32(r.idx * 29 + 7);
            for(let i = 0; i < 6; i++)
            {
                const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.2 + k() * 9) * r.sc, y = r.y - k() * 0.25 * r.sc, sz = Math.max(1, 0.18 * r.sc);
                sh.push(x, y, sz, Math.floor(k() * 4), k() < 0.5 ? 0 : 1);
            }
        }
        for(let col = 0; col < 4; col++)
        {
            c.strokeStyle = ["#5ff6ff", "#ff6fc8", "#ffe36a", "#9a7aff"][col]; c.lineWidth = 1.2; c.beginPath();
            for(let i = 0; i < sh.length; i += 5)
            {
                if(sh[i + 3] !== col) continue;
                const x = sh[i], y = sh[i + 1], sz = sh[i + 2];
                if(sh[i + 4] === 0) { c.moveTo(x - sz, y); c.lineTo(x, y - sz * 0.5); c.lineTo(x + sz, y); c.lineTo(x - sz, y); }
                else { c.moveTo(x - sz, y); c.quadraticCurveTo(x - sz * 0.5, y - sz * 0.5, x, y); c.quadraticCurveTo(x + sz * 0.5, y + sz * 0.3, x + sz, y); }
            }
            c.stroke();
        }
    },
    row(c, a, b)
    {
        c.fillStyle = b.idx % 2 ? "#4a3478" : "#4e387e"; Quad(c, a, b, -1.9, 1.9);
        c.fillStyle = "#ff6fc8"; Quad(c, a, b, -1.98, -1.9); Quad(c, a, b, 1.9, 1.98);
        Dashes(c, a, b, "#c8f8ff");
    },
    // A row of cabinets down each side of the aisle.
    props : [{ prop : 0, period : 1.4, phase : 0.6, x : () => -CAB_XI }, { prop : 1, period : 1.4, phase : 0.6, x : () => CAB_XI }],
    prop(c, _v, prop, n, p, t)
    {
        const side = prop ? 1 : -1, z = CAM.f / p.sc;
        Cabinet(c, side, z, ((n * 3 + (side > 0 ? 2 : 0)) % 5 + 5) % 5, t, n);
    },
    overlay(c, v, t)
    {
        // Prize tickets blowing across
        const r = Mulberry32(61), W = v.x1 - v.x0;
        c.font = "5px Audiowide"; c.textAlign = "center";
        for(let i = 0; i < 7; i++)
        {
            const sp = 30 + r() * 40, x = v.x0 + (r() * W + t * sp) % (W + 60) - 30, y = 300 + r() * 250 + Math.sin(t * 2 + i) * 10;
            c.save(); c.translate(x, y); c.rotate(Math.sin(t * 1.5 + i) * 0.6);
            c.fillStyle = "#ffb04a"; c.beginPath(); c.moveTo(-14, 0); c.quadraticCurveTo(0, -6 + Math.sin(t * 4 + i) * 4, 14, 0); c.lineTo(14, 6); c.quadraticCurveTo(0, Math.sin(t * 4 + i) * 4, -14, 6); c.closePath(); c.fill();
            c.fillStyle = "#c86a1a"; c.fillText("ADMIT ONE", 0, 4);
            c.restore();
        }
    },
};

// ---- 8. Upside down city --------------------------------------------------------------------------

// The town hangs from a lawn at the top of the sky. Its houses start below the score, so the HUD
// keeps a calm band of grass behind it.
const LAWN = 96;
const HOUSE_COLS = ["#ffd0dc", "#cfe8ff", "#fff0b8", "#d8f0d0", "#e6d8ff"];
const ROOF_COLS = ["#e8828e", "#8aa8e0", "#e0a860", "#7ab88a"];

const upside : DreamWorld = {
    traffic : [["#ffb8a0", "#a05a4a"], ["#a8e8d8", "#3a8a78"], ["#fff0a8", "#a8904a"], ["#c8b8ff", "#5a4aa0"]],
    grain : 0.05,
    sky(c, _v, x0, y0, w)
    {
        const g = c.createLinearGradient(0, LAWN, 0, 290); g.addColorStop(0, "#d8ecff"); g.addColorStop(1, "#ffe6ee");
        c.fillStyle = g; c.fillRect(x0, y0, w, HY + 3 - y0);
        const lg = c.createLinearGradient(0, y0, 0, LAWN); lg.addColorStop(0, "#9ccf8c"); lg.addColorStop(1, "#b2dca2");
        c.fillStyle = lg; c.fillRect(x0, y0, w, LAWN - y0);
        c.fillStyle = "#94c884"; for(let x = Math.floor(x0 / 6) * 6; x < x0 + w; x += 6) c.fillRect(x, LAWN - 2, 3, 3 + (((x % 4) + 4) % 4));
        for(let i = Math.floor(x0 / 200) - 1; i <= Math.ceil((x0 + w) / 200); i++)
        {
            CloudBank(c, i * 200 + 70, 246, 90, 14, 71 + i, "#ffffff", "#ffe6f0");
            CloudBank(c, i * 200 + 170, 262, 70, 12, 172 + i, "#ffffff", "#ffe6f0");
        }
    },
    skyLive(c, v, t, shift)
    {
        // Houses hanging upside down, roofs pointing at the ground, drifting slowly past.
        const drift = (t * 6) % 92, step = Math.floor((t * 6) / 92);
        const i0 = Math.floor((v.x0 - shift - 120) / 92), i1 = Math.ceil((v.x1 - shift + 20) / 92);
        for(let i = i0; i <= i1; i++)
        {
            const r = Mulberry32((i + step) * 7 + 300), x = i * 92 - drift + 10, w = 50 + r() * 18, h = 34 + r() * 30;
            c.fillStyle = HOUSE_COLS[Math.floor(r() * 5)]; c.fillRect(x, LAWN, w, h);
            c.fillStyle = ROOF_COLS[Math.floor(r() * 4)]; c.beginPath(); c.moveTo(x - 6, LAWN + h); c.lineTo(x + w / 2, LAWN + h + 24); c.lineTo(x + w + 6, LAWN + h); c.closePath(); c.fill();
            for(const wx of [0.18, 0.6])
            {
                c.fillStyle = "#fff8e8"; c.fillRect(x + w * wx, LAWN + h * 0.45, 11, 11);
                c.fillStyle = "rgba(150,120,160,0.35)"; c.fillRect(x + w * wx + 5, LAWN + h * 0.45, 1, 11);
            }
            c.fillStyle = "#b08aa0"; c.fillRect(x + w * 0.4, LAWN, 10, 16);
            c.fillStyle = "#ffe08a"; c.beginPath(); c.arc(x + w * 0.4 + 8, LAWN + 9, 1.2, 0, 7); c.fill();
            // A tree hanging between houses
            c.strokeStyle = "#a8826a"; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x + w + 16, LAWN); c.lineTo(x + w + 16, LAWN + 20); c.stroke();
            Puff(c, x + w + 16, LAWN + 30, 11, "#c8e8b0", "#9ed08a"); Puff(c, x + w + 9, LAWN + 26, 7, "#d4eebc", "#a8d898");
        }
    },
    ground(c, v, R, s, _t)
    {
        FRAME = s;
        c.fillStyle = "#f0c8c0"; c.fillRect(v.x0, HY + 2, v.x1 - v.x0, v.y1 - HY);
        // Tiled roofs on both sides: pink on the right, mint on the left, a gap of sky between houses.
        // Batched into one path per colour.
        const cols = ["#ffb8b0", "#f4a8a2", "#a8e0d0", "#98d4c4", "#d8ecff"];
        for(let k = 0; k < cols.length; k++)
        {
            c.fillStyle = cols[k]; c.beginPath();
            for(let i = 1; i < R.length; i++)
            {
                const a = R[i - 1], b = R[i], house = Math.floor(b.idx / 5);
                for(const side of [-1, 1])
                {
                    const gap = (house + (side > 0 ? 1 : 0)) % 4 === 3;
                    const want = gap ? 4 : (side > 0 ? 0 : 2) + (b.idx % 2 ? 0 : 1);
                    if(want === k) QuadPath(c, a, b, side > 0 ? 2.1 : -40, side > 0 ? 40 : -2.1);
                }
            }
            c.fill();
        }
        c.fillStyle = "rgba(255,255,255,0.35)"; c.beginPath();
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i];
            if(a.z > 70) continue;
            for(let x = 2.6; x < 12; x += 1.1) { QuadPath(c, a, b, x - 0.04, x + 0.04); QuadPath(c, a, b, -x - 0.04, -x + 0.04); }
        }
        c.fill();
    },
    row(c, a, b)
    {
        // A plank walkway across the rooftops
        c.fillStyle = "#c8ac94"; Quad(c, a, b, -1.95, 1.95);
        c.fillStyle = b.idx % 2 ? "#f6e6ce" : "#f0dcc4"; Quad(c, a, b, -1.93, 1.93);
        c.fillStyle = "#ffffff"; Quad(c, a, b, -2.05, -1.95); Quad(c, a, b, 1.95, 2.05);
        Dashes(c, a, b, "#c8a0b8");
    },
    props : [{ prop : 0, period : 12, phase : 6, x : alt(3.4, -3.6) }, { prop : 1, period : 12, phase : 10, x : alt(-3.0, 3.0) }],
    prop(c, _v, prop, _n, p, t)
    {
        const q = p.sc;
        if(prop === 0)
        {
            // A chimney, its smoke rising toward the town above.
            c.fillStyle = "#c87a6a"; c.fillRect(p.x - 0.25 * q, p.y - 1.1 * q, 0.5 * q, 1.1 * q);
            c.fillStyle = "#b06a5a"; c.fillRect(p.x - 0.3 * q, p.y - 1.2 * q, 0.6 * q, 0.15 * q);
            for(let j = 0; j < 4; j++)
            {
                const u = (t * 0.4 + j / 4) % 1;
                c.globalAlpha = 0.6 * (1 - u);
                Puff(c, p.x + Math.sin(u * 6 + j) * 0.2 * q, p.y - (1.4 + u * 2.4) * q, (0.18 + u * 0.3) * q, "#ffffff", "#f0e4f0");
            }
            c.globalAlpha = 1;
        }
        else
        {
            // A TV aerial
            c.strokeStyle = "#8a7a90"; c.lineWidth = Math.max(1, 0.05 * q); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y - 1.6 * q);
            for(const h of [1.2, 1.4, 1.6]) { c.moveTo(p.x - 0.4 * q, p.y - h * q); c.lineTo(p.x + 0.4 * q, p.y - h * q); }
            c.stroke();
        }
    },
};

// ---- 9. Strawberry milk lake ----------------------------------------------------------------------

function Strawberry(c : CanvasRenderingContext2D, x : number, y : number, sz : number, seed : number) : void
{
    c.fillStyle = "rgba(200,90,130,0.2)"; c.beginPath(); c.ellipse(x, y, sz * 0.6, sz * 0.12, 0, 0, 7); c.fill();
    c.fillStyle = "#ff5a7a"; c.beginPath(); c.moveTo(x, y + sz * 0.05);
    c.bezierCurveTo(x - sz * 0.75, y - sz * 0.25, x - sz * 0.55, y - sz * 1.0, x, y - sz * 0.95);
    c.bezierCurveTo(x + sz * 0.55, y - sz * 1.0, x + sz * 0.75, y - sz * 0.25, x, y + sz * 0.05); c.fill();
    c.fillStyle = "#ffe8a0"; c.beginPath();
    const r = Mulberry32(seed);
    for(let i = 0; i < 9; i++) { const sx = x + (r() - 0.5) * sz * 0.7, sy = y - sz * (0.2 + r() * 0.6); c.moveTo(sx + sz * 0.03, sy); c.ellipse(sx, sy, sz * 0.03, sz * 0.05, 0, 0, 7); }
    c.fill();
    c.fillStyle = "#6ac86a"; c.beginPath();
    for(let i = -2; i <= 2; i++) { const lx = x + i * sz * 0.12, ly = y - sz * 0.98; c.moveTo(lx + sz * 0.14, ly); c.ellipse(lx, ly, sz * 0.14, sz * 0.06, i * 0.5, 0, 7); }
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.5)"; c.beginPath(); c.ellipse(x - sz * 0.2, y - sz * 0.65, sz * 0.08, sz * 0.15, 0.3, 0, 7); c.fill();
}

function BlossomTree(c : CanvasRenderingContext2D, x : number, y : number, sc : number, seed : number) : void
{
    c.strokeStyle = "#8a5a6a"; c.lineWidth = Math.max(1, 0.15 * sc); c.lineCap = "round";
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 0.2 * sc, y - 1.2 * sc, x - 0.1 * sc, y - 2.2 * sc);
    c.moveTo(x + 0.05 * sc, y - 1.2 * sc); c.lineTo(x + 0.7 * sc, y - 1.9 * sc); c.stroke();
    const r = Mulberry32(seed);
    for(let i = 0; i < 9; i++) Puff(c, x + (r() - 0.45) * 1.8 * sc, y - (2.0 + r() * 1.1) * sc, (0.45 + r() * 0.35) * sc, "#ffe0ec", "#ffb4cc");
}

const milk : DreamWorld = {
    traffic : [["#ffffff", "#c07a9a"], ["#ff8aa8", "#a03a5a"], ["#fff0c0", "#a88a5a"], ["#c8f0c0", "#5a9a5a"]],
    grain : 0.05,
    sky(c, _v, x0, y0, w)
    {
        const g = c.createLinearGradient(0, 0, 0, 290); g.addColorStop(0, "#ffd4e4"); g.addColorStop(0.6, "#fff0ea"); g.addColorStop(1, "#ffe4ec");
        c.fillStyle = g; c.fillRect(x0, y0, w, HY + 3 - y0);
        for(let i = Math.floor(x0 / 200) - 1; i <= Math.ceil((x0 + w) / 200); i++)
        {
            CloudBank(c, i * 200 + 80, 120, 90, 15, 81 + i, "#ffffff", "#ffe0ec");
            CloudBank(c, i * 200 + 180, 100, 80, 15, 182 + i, "#ffffff", "#ffe0ec");
        }
        // The far shore: soft hills with blossom trees.
        const hill = (x : number) => HY - 18 - Math.sin(x * 0.02 + 1) * 10;
        c.fillStyle = "#f6c8d8"; c.beginPath(); c.moveTo(x0, HY + 3);
        for(let x = x0; x <= x0 + w + 8; x += 8) c.lineTo(x, hill(x));
        c.lineTo(x0 + w, HY + 3); c.closePath(); c.fill();
        for(let x = Math.floor(x0 / 42) * 42 + 12; x < x0 + w; x += 42) BlossomTree(c, x, hill(x), 6 + ((((x / 42) | 0) % 3) + 3) % 3 * 2, Math.round(x * 3));
    },
    ground(c, v, R, s, _t)
    {
        FRAME = s;
        const g = c.createLinearGradient(0, HY, 0, v.y1); g.addColorStop(0, "#ffd8e6"); g.addColorStop(1, "#ffbcd4");
        c.fillStyle = g; c.fillRect(v.x0, HY + 2, v.x1 - v.x0, v.y1 - HY);
        // Creamy swirls on the lake, one path.
        c.strokeStyle = "rgba(255,255,255,0.6)"; c.lineWidth = 1.2; c.beginPath();
        for(const r of R)
        {
            if(r.z > 60) continue;
            const k = Mulberry32(r.idx * 19);
            for(let i = 0; i < 3; i++)
            {
                const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.5 + k() * 7) * r.sc, w = (0.4 + k() * 0.5) * r.sc;
                const a0 = Math.PI * (0.1 + k() * 0.2), a1 = Math.PI * (1.3 + k() * 0.5);
                c.moveTo(x + Math.cos(a0) * w, r.y + Math.sin(a0) * w * 0.18);
                c.ellipse(x, r.y, w, w * 0.18, 0, a0, a1);
            }
        }
        c.stroke();
    },
    row(c, a, b)
    {
        // A wafer bridge: a golden grid with cream at the edges and a shadow on the milk.
        c.fillStyle = "rgba(200,110,150,0.35)"; Quad(c, a, b, -2.15, 2.25);
        c.fillStyle = "#f0c890"; Quad(c, a, b, -2.0, 2.0);
        c.fillStyle = "#d8a868"; c.beginPath();
        for(let x = -1.75; x <= 1.8; x += 0.35) QuadPath(c, a, b, x - 0.025, x + 0.025);
        c.fill();
        c.fillRect(b.cx - 2 * b.sc, b.y - Math.max(0.6, 0.02 * b.sc), 4 * b.sc, Math.max(0.6, 0.02 * b.sc));
        c.fillStyle = "#fff6ee"; Quad(c, a, b, -2.1, -2.0); Quad(c, a, b, 2.0, 2.1);
        Dashes(c, a, b, "#ff8aa8");
    },
    props : [{ prop : 0, period : 13, phase : 5, x : alt(3.4, -3.6) }, { prop : 1, period : 24, phase : 14, x : alt(6, -6) }],
    prop(c, _v, prop, n, p, t)
    {
        if(prop === 0) Strawberry(c, p.x, p.y + Math.sin(t * 1.6 + n) * 0.05 * p.sc, 0.9 * p.sc, n * 13 + 5);
        else
        {
            // A little island of blossom
            c.fillStyle = "#e8b8c8"; c.beginPath(); c.ellipse(p.x, p.y, 1.6 * p.sc, 0.35 * p.sc, 0, 0, 7); c.fill();
            BlossomTree(c, p.x, p.y, p.sc, n * 7 + 3);
        }
    },
    overlay(c, v, t)
    {
        const pr = Mulberry32(91), W = v.x1 - v.x0, H = v.y1 - v.y0, n = Math.round(18 * W / LW);
        c.fillStyle = "rgba(255,190,214,0.9)";
        for(let i = 0; i < n; i++)
        {
            const x = v.x0 + (pr() * W - t * 12 + 2000) % (W + 20) - 10, y = v.y0 + (pr() * H + t * (18 + pr() * 14)) % H;
            c.beginPath(); c.ellipse(x, y, 3, 1.6, t * 2 + i, 0, 7); c.fill();
        }
    },
};

// ---- 12. Childhood hallway ------------------------------------------------------------------------

const HALL_X = 3.4, HALL_H = 4.4, HALL_FOG = "#f4e4d8";
const DOOR_COLS = ["#a8c8f0", "#f0b8c8", "#f8e0a0", "#c8e8b8"];
const BLOCK_COLS = ["#ff8a8a", "#8ac8ff", "#ffd86a"], LETTERS = ["A", "B", "C"];

// A toy parked by the wall like a car: letter blocks, a teddy bear or a wind up robot.
function Toy(c : CanvasRenderingContext2D, p : Pt, kind : number, k : number, t : number) : void
{
    const q = p.sc * 1.3, x = p.x, y = p.y;
    c.fillStyle = "rgba(80,40,40,0.18)"; c.beginPath(); c.ellipse(x, y, 0.55 * q, 0.12 * q, 0, 0, 7); c.fill();
    if(kind === 0)
    {
        c.font = `${0.4 * q}px Audiowide`; c.textAlign = "center";
        for(let i = 0; i < 3; i++)
        {
            const bx = x - 0.32 * q + (i === 2 ? 0.16 * q : 0) + (i === 1 ? 0.66 * q : 0), by = y - (i < 2 ? 0 : 0.64) * q - 0.64 * q;
            c.fillStyle = BLOCK_COLS[i]; c.fillRect(bx - 0.3 * q, by, 0.62 * q, 0.62 * q);
            c.fillStyle = "rgba(255,255,255,0.85)"; c.fillText(LETTERS[(i + k) % 3], bx + 0.01 * q, by + 0.45 * q);
        }
    }
    else if(kind === 1)
    {
        c.fillStyle = "#c8946a"; c.beginPath(); c.ellipse(x, y - 0.5 * q, 0.5 * q, 0.55 * q, 0, 0, 7); c.fill();
        c.beginPath(); c.arc(x, y - 1.25 * q, 0.38 * q, 0, 7); c.fill();
        c.beginPath(); c.arc(x - 0.3 * q, y - 1.55 * q, 0.13 * q, 0, 7); c.arc(x + 0.3 * q, y - 1.55 * q, 0.13 * q, 0, 7); c.fill();
        c.fillStyle = "#f0d0b0"; c.beginPath(); c.ellipse(x, y - 1.15 * q, 0.16 * q, 0.12 * q, 0, 0, 7); c.fill();
        c.beginPath(); c.ellipse(x, y - 0.45 * q, 0.3 * q, 0.33 * q, 0, 0, 7); c.fill();
        c.fillStyle = "#3a2a2a"; c.beginPath(); c.arc(x - 0.13 * q, y - 1.33 * q, 0.04 * q, 0, 7); c.arc(x + 0.13 * q, y - 1.33 * q, 0.04 * q, 0, 7); c.arc(x, y - 1.18 * q, 0.05 * q, 0, 7); c.fill();
        c.fillStyle = "#ff8aa8"; c.fillRect(x - 0.22 * q, y - 0.95 * q, 0.44 * q, 0.08 * q);
    }
    else
    {
        c.fillStyle = "#b8c8e0"; c.fillRect(x - 0.32 * q, y - 1.05 * q, 0.64 * q, 0.7 * q); c.fillRect(x - 0.22 * q, y - 1.5 * q, 0.44 * q, 0.42 * q);
        c.fillStyle = "#8a9ab8"; c.fillRect(x - 0.26 * q, y - 0.35 * q, 0.18 * q, 0.35 * q); c.fillRect(x + 0.08 * q, y - 0.35 * q, 0.18 * q, 0.35 * q);
        c.fillStyle = "#ffe36a"; c.beginPath(); c.arc(x - 0.09 * q, y - 1.3 * q, 0.05 * q, 0, 7); c.arc(x + 0.09 * q, y - 1.3 * q, 0.05 * q, 0, 7); c.fill();
        c.fillStyle = "#ff8a8a"; c.fillRect(x - 0.15 * q, y - 0.85 * q, 0.3 * q, 0.2 * q);
        // The wind up key turning
        const kw = Math.cos(t * 4) * 0.2 * q;
        c.fillStyle = "#e0b860"; c.fillRect(x + 0.32 * q, y - 0.75 * q, 0.15 * q, 0.06 * q); c.fillRect(x + 0.45 * q, y - 0.72 * q - Math.abs(kw), 0.06 * q, Math.abs(kw) * 2 + 0.02 * q);
    }
}

const hall : DreamWorld = {
    traffic : [["#ff9a8a", "#a04a3a"], ["#8ac8ff", "#3a6aa0"], ["#ffe08a", "#a8802a"], ["#b8e8a8", "#4a8a3a"]],
    grain : 0.08,
    sky(c, _v, x0, y0, w) { c.fillStyle = HALL_FOG; c.fillRect(x0, y0, w, HY + 3 - y0); },
    ground(c, v, R, s, _t)
    {
        FRAME = s;
        c.fillStyle = HALL_FOG; c.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        // The doorway at the end, glowing
        const v0 = R[0], dx = v0.cx, dy = v0.y, q = v0.sc, gs = 100;
        c.drawImage(Glow("rgba(255,248,225,0.9)"), dx - gs, dy - 1.2 * q - gs, gs * 2, gs * 2);
        c.fillStyle = "#fffdf4"; c.fillRect(dx - 0.8 * q, dy - 2.6 * q, 1.6 * q, 2.6 * q);
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i], f = Fog(a.z, 150), mix = (col : string) => Mix(col, HALL_FOG, f);
            c.fillStyle = mix(b.idx % 2 ? "#d8a878" : "#d0a070"); Flat(c, a, b, -HALL_X, HALL_X, 0);
            for(const side of [-1, 1])
            {
                // Striped wallpaper over a painted dado rail
                c.fillStyle = mix(b.idx % 2 ? "#cfe8dc" : "#f6d8e0"); Wall(c, a, b, side * HALL_X, 0, HALL_H);
                c.fillStyle = mix("#f4ece0"); Wall(c, a, b, side * HALL_X * 0.999, 0, 1.1);
                c.fillStyle = mix("#ffffff"); Wall(c, a, b, side * HALL_X * 0.998, 1.05, 1.15);
                // A door now and then, each a different colour
                if((b.idx + (side > 0 ? 2 : 0)) % 5 === 0)
                {
                    c.fillStyle = mix("#ffffff"); Wall(c, a, b, side * HALL_X * 0.997, 0, 2.8);
                    c.fillStyle = mix(DOOR_COLS[(((Math.floor(b.idx / 5) + (side > 0 ? 1 : 0)) % 4) + 4) % 4]); Wall(c, a, b, side * HALL_X * 0.996, 0.05, 2.65);
                }
            }
            c.fillStyle = mix("#fff8ee"); Flat(c, a, b, -HALL_X, HALL_X, HALL_H);
            if(b.idx % 6 === 0) { c.fillStyle = mix("#fff4c0"); Flat(c, a, b, -0.5, 0.5, HALL_H - 0.01); }
        }
    },
    row(c, a, b)
    {
        // A rose runner with little gold diamonds
        c.fillStyle = "#c86a7a"; Quad(c, a, b, -2.0, 2.0);
        c.fillStyle = "#e8c070"; Quad(c, a, b, -2.0, -1.88); Quad(c, a, b, 1.88, 2.0);
        if(b.idx % 2 === 0)
        {
            c.fillStyle = "#f0c88a"; c.beginPath();
            const sc = (a.sc + b.sc) / 2, my = (a.y + b.y) / 2, w = 0.22 * sc, h = Math.max(1, Math.min((b.y - a.y) * 0.4, w * 0.6));
            for(const xx of [-1.15, 0, 1.15]) { const mx = (a.cx + b.cx) / 2 + xx * sc; c.moveTo(mx - w, my); c.lineTo(mx, my - h); c.lineTo(mx + w, my); c.lineTo(mx, my + h); c.closePath(); }
            c.fill();
        }
        else { c.fillStyle = "rgba(255,230,200,0.5)"; c.beginPath(); QuadPath(c, a, b, -0.6, -0.54); QuadPath(c, a, b, 0.54, 0.6); c.fill(); }
    },
    props : [{ prop : 0, period : 11, phase : 5, x : alt(2.7) }],
    prop(c, _v, _prop, n, p, t) { Toy(c, p, ((n % 3) + 3) % 3, n, t); },
};

export const DREAMS_B : Record<string, DreamWorld> = { garden, arcade, upside, milk, hall };
