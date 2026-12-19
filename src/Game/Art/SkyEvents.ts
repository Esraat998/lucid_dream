// Sky events over the night drive: fireworks over the bay (mirrored in the water), a meteor
// shower, a fog bank that swallows everything but the lights, and a lighthouse on the far shore
// sweeping its beam. Each is laid over a stretch of road by the Route and fades in and out at its
// ends. Painters only: none of it changes the drive.

import { Mulberry32 } from "../Rng";
import { FeatureKind, type Feature } from "../Route";
import { CarState, type Sim } from "../Sim";
import { CAM, LW, Project, SkyCoverPath, type Pt, type RoadFrame, type Row, type View } from "./Airbrush";

const FW_COLS = ["#ff5aa5", "#5ff6ff", "#ffe27a", "#b48cff", "#7dff9a", "#ffb38a"];
const FW_SHELLS = 4, FW_PERIOD = 4.4, FW_RISE = 1.4;
// Meteors in the road lines' cyan and pink, as rgb triples for the gradients.
const METEOR_COLS = ["90,235,255", "255,80,175"];
const METEOR_LIFE = 0.28;   // share of each meteor slot's period it is lit

// How far into an event the car is, 0..1 at the ends, 1 in the middle.
function Strength(f : Feature, dist : number, edge = 90) : number
{
    return Math.max(0, Math.min(1, (dist - f.start) / edge, (f.start + f.len - dist) / edge));
}

const SPRITES = new Map<string, HTMLCanvasElement>();
// A soft dot with a white core in one colour, cached; dozens are drawn a frame.
function Dot(col : string) : HTMLCanvasElement
{
    let c = SPRITES.get(col);
    if(c) return c;
    c = document.createElement("canvas"); c.width = c.height = 32;
    const x = c.getContext("2d")!, g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.22, col); g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, 32, 32);
    SPRITES.set(col, c);
    return c;
}

let FOG_PUFF : HTMLCanvasElement | null = null;
function FogPuff() : HTMLCanvasElement
{
    if(FOG_PUFF) return FOG_PUFF;
    const c = document.createElement("canvas"); c.width = 128; c.height = 32;
    const x = c.getContext("2d")!; x.scale(4, 1);
    const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, "rgba(176,166,210,0.9)"); g.addColorStop(1, "rgba(176,166,210,0)");
    x.fillStyle = g; x.fillRect(0, 0, 32, 32);
    return FOG_PUFF = c;
}

interface Burst { cx : number; cy : number; type : number; col : string; col2 : string; n : number; R : number; seed : number; }

export class SkyEvents
{
    private m_p : Pt = { x : 0, y : 0, sc : 0 };
    private m_burst : Burst = { cx : 0, cy : 0, type : 0, col : "", col2 : "", n : 0, R : 0, seed : 0 };
    // Open sky clips for meteors (index bit 1: sun, bit 2: moon), rebuilt when the view changes.
    private m_cover : (Path2D | null)[] = [null, null, null, null];
    private m_coverKey : string = "";

    // ---- the layers, in the order the night painter calls them ------------------------------

    // Right after the sky, before the far skyline: meteors, behind the sun, moon and hills.
    // `late` is how far the sky has slid from dusk (sun) to late night (moon).
    public PaintSkyBack(ctx : CanvasRenderingContext2D, v : View, sim : Sim, shift : number, t : number, late : number) : void
    {
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Meteors) continue;
            const k = Strength(f, sim.dist);
            if(k > 0) this.meteors(ctx, v, f, k, shift, t, late);
        }
    }

    // In the sky, after the far skyline.
    public PaintSky(ctx : CanvasRenderingContext2D, v : View, sim : Sim, shift : number, t : number) : void
    {
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Fireworks) continue;
            const k = Strength(f, sim.dist);
            if(k > 0) this.fireworks(ctx, v, f, k, shift, t, false, null);
        }
    }

    // On the water, after the sea.
    public PaintSea(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, R : Row[], shift : number, t : number) : void
    {
        for(const f of sim.route.features)
        {
            if(f.kind === FeatureKind.Fireworks)
            {
                const k = Strength(f, sim.dist);
                if(k > 0) this.fireworks(ctx, v, f, k, shift, t, true, R);
            }
            else if(f.kind === FeatureKind.Lighthouse) this.lighthouse(ctx, v, sim, s, f, t, false);
        }
    }

    // Over the whole scene, after the road and everything on it.
    public PaintOver(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, t : number) : void
    {
        for(const f of sim.route.features)
        {
            if(f.kind === FeatureKind.Fog) { const k = Strength(f, sim.dist, 70); if(k > 0) this.fog(ctx, v, sim, s, k, t); }
            else if(f.kind === FeatureKind.Lighthouse) this.lighthouse(ctx, v, sim, s, f, t, true);
        }
    }

    // ---- fireworks ----------------------------------------------------------------------------

    // Shells go up one after another with a sparkling tail, slow down as they climb and burst into
    // one of four shapes: a round peony that changes colour, a golden willow that droops, a ring,
    // or a crackling chrysanthemum. Air drag slows the stars, gravity pulls them down, they
    // twinkle out. The water left of the road mirrors it all as soft streaks.
    private fireworks(ctx : CanvasRenderingContext2D, v : View, f : Feature, k : number, shift : number, t : number, mirror : boolean, R : Row[] | null) : void
    {
        const hy = CAM.hy;
        ctx.save();
        if(mirror)
        {
            // Only the open water, left of the road, down to where the reflections fade.
            ctx.beginPath(); ctx.moveTo(v.x0, hy);
            let last = hy;
            for(const r of R!) { if(r.y > hy + 170) break; ctx.lineTo(Math.max(v.x0, r.cx - 2.3 * r.sc), r.y); last = r.y; }
            ctx.lineTo(v.x0, last); ctx.closePath(); ctx.clip();
        }
        else { ctx.beginPath(); ctx.rect(v.x0, v.y0, v.x1 - v.x0, hy - v.y0); ctx.clip(); }
        ctx.globalCompositeOperation = "lighter";
        const Y = (y : number) => mirror ? hy + (hy - y) * 0.32 : y;
        const seed0 = Math.floor(f.start);
        for(let i = 0; i < FW_SHELLS; i++)
        {
            const tt = t + i * (FW_PERIOD / FW_SHELLS), cycle = Math.floor(tt / FW_PERIOD), ph = tt - cycle * FW_PERIOD;
            const b = this.shell(seed0 + i * 131 + cycle * 977, v, shift);
            if(ph < FW_RISE)
            {
                // The climb: fast off the water, slowing near the top, a trail of sparks behind.
                const u = ph / FW_RISE, e = 1 - (1 - u) * (1 - u), y = hy + (b.cy - hy) * e, x = b.cx + Math.sin(u * 9 + i) * 1.5;
                const dot = Dot("#ffe0a8");
                ctx.globalAlpha = k * (mirror ? 0.3 : 0.9);
                const sz = mirror ? 7 : 6;
                ctx.drawImage(dot, x - sz / 2, Y(y) - sz / 2, sz, sz);
                for(let j = 1; j < 6; j++)
                {
                    const uj = Math.max(0, u - j * 0.03), ej = 1 - (1 - uj) * (1 - uj), yj = hy + (b.cy - hy) * ej + j * 1.5;
                    ctx.globalAlpha = k * (mirror ? 0.15 : 0.5) * (1 - j / 6);
                    ctx.drawImage(dot, x - 2, Y(yj) - 2, 4, 4);
                }
                continue;
            }
            const age = ph - FW_RISE, life = b.type === 1 ? FW_PERIOD - FW_RISE : 2.1;
            if(age > life) continue;
            this.burst(ctx, b, age, life, k, mirror, Y, t);
        }
        ctx.restore();
    }

    private shell(seed : number, v : View, shift : number) : Burst
    {
        const r = Mulberry32(seed), b = this.m_burst;
        b.cx = v.x0 + 40 + r() * Math.min(260, v.x1 - v.x0 - 80) + shift * 0.4;
        b.cy = CAM.hy - 105 - r() * 45;
        b.type = Math.floor(r() * 4);
        const c = Math.floor(r() * FW_COLS.length);
        b.col = b.type === 1 ? "#ffd27a" : FW_COLS[c];
        b.col2 = b.type === 0 ? FW_COLS[(c + 2) % FW_COLS.length] : b.col;
        b.n = b.type === 2 ? 40 : b.type === 1 ? 50 : 64;
        b.R = 54 + r() * 20;
        b.seed = seed;
        return b;
    }

    private burst(ctx : CanvasRenderingContext2D, b : Burst, age : number, life : number, k : number, mirror : boolean, Y : (y : number) => number, t : number) : void
    {
        const r = Mulberry32(b.seed * 7 + 3);
        const fade = 1 - age / life;
        // Drag: stars race out and slow to a drift; gravity grows with time.
        const spread = 1 - Math.exp(-age * (b.type === 1 ? 1.6 : 2.4));
        const sag = (b.type === 1 ? 16 : 9) * age * age;
        const spreadOld = 1 - Math.exp(-Math.max(0, age - (b.type === 1 ? 0.5 : 0.22)) * (b.type === 1 ? 1.6 : 2.4));
        const sagOld = (b.type === 1 ? 16 : 9) * Math.max(0, age - (b.type === 1 ? 0.5 : 0.22)) ** 2;
        const col = age < 0.9 || b.type !== 0 ? b.col : b.col2;
        const dot = Dot(col), white = Dot("#ffffff");
        const tilt = 0.35 + r() * 0.4, rot = r() * Math.PI;
        // The flash lights the sky for a moment.
        if(age < 0.3 && !mirror)
        {
            ctx.globalAlpha = (0.3 - age) * 0.9 * k;
            const big = 220;
            ctx.drawImage(Dot(b.col), b.cx - big / 2, b.cy - big / 2, big, big);
        }
        ctx.lineCap = "round";
        ctx.strokeStyle = col; ctx.lineWidth = mirror ? 2.2 : b.type === 1 ? 1.3 : 1.6;
        ctx.globalAlpha = k * fade * (mirror ? 0.4 : 0.75);
        ctx.beginPath();
        const pts : number[] = this.m_pts; pts.length = 0;
        for(let i = 0; i < b.n; i++)
        {
            let ax : number, ay : number;
            const a = (i / b.n) * Math.PI * 2 + r() * 0.12, sp = b.R * (0.78 + r() * 0.3);
            if(b.type === 2)
            {
                // A tilted ring
                const ex = Math.cos(a), ey = Math.sin(a) * tilt;
                ax = ex * Math.cos(rot) - ey * Math.sin(rot); ay = ex * Math.sin(rot) + ey * Math.cos(rot);
            }
            else { ax = Math.cos(a); ay = Math.sin(a); }
            const x = b.cx + ax * sp * spread, y = b.cy + ay * sp * spread + sag;
            const x0 = b.cx + ax * sp * spreadOld, y0 = b.cy + ay * sp * spreadOld + sagOld;
            ctx.moveTo(x0, Y(y0)); ctx.lineTo(x, Y(y));
            pts.push(x, y, r());
        }
        ctx.stroke();
        // The stars themselves; crackle and the willow's last moments twinkle.
        for(let i = 0; i < pts.length; i += 3)
        {
            const x = pts[i], y = pts[i + 1], tw = pts[i + 2];
            const twinkle = (b.type === 3 || fade < 0.35) ? (Math.sin(t * 40 + tw * 50) > 0 ? 1 : 0.25) : 1;
            ctx.globalAlpha = k * fade * twinkle * (mirror ? 0.5 : 1);
            if(mirror) ctx.drawImage(dot, x - 3, Y(y) - 9, 6, 18);
            else
            {
                const sz = b.type === 3 && age > 0.6 ? 6 : 8;
                ctx.drawImage(twinkle === 1 && b.type === 3 && age > 0.6 ? white : dot, x - sz / 2, y - sz / 2, sz, sz);
            }
        }
    }
    private m_pts : number[] = [];

    // ---- meteor shower ------------------------------------------------------------------------

    // Neon streaks in the road lines' cyan and pink with a white hot core, all falling the same
    // way, quick. They pass behind the sun, the moon and the hills.
    private meteors(ctx : CanvasRenderingContext2D, v : View, f : Feature, k : number, shift : number, t : number, late : number) : void
    {
        const hy = CAM.hy, w = v.x1 - v.x0;
        const key = `${v.x0},${v.x1},${v.y0}`;
        if(key !== this.m_coverKey) { this.m_cover.fill(null); this.m_coverKey = key; }
        const ci = (late < 0.85 ? 1 : 0) + (late > 0.15 ? 2 : 0);
        const cover = this.m_cover[ci] ??= SkyCoverPath(v, (ci & 1) !== 0, (ci & 2) !== 0);
        ctx.save();
        ctx.translate(shift, 0); ctx.clip(cover, "evenodd"); ctx.translate(-shift, 0);
        ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
        const dl = Math.hypot(1, 0.6), dx = -1 / dl, dy = 0.6 / dl;
        const n = Math.min(30, Math.round(12 * w / LW));
        for(let i = 0; i < n; i++)
        {
            const period = 2.2 + (i % 4) * 0.55, tt = t + i * 0.71, cycle = Math.floor(tt / period), ph = (tt - cycle * period) / period;
            if(ph > METEOR_LIFE) continue;
            const r = Mulberry32(i * 59 + cycle * 877 + Math.floor(f.start)), u = ph / METEOR_LIFE;
            const sx = v.x0 + 30 + r() * (w + 40) + shift * 0.3, sy = v.y0 + 9 + r() * (hy - v.y0 - 120);
            const travel = 110 + r() * 74, tl = (65 + r() * 46) * Math.min(1, 0.3 + u * 2), col = METEOR_COLS[i % 2];
            const a = Math.min(1, u * 5) * (1 - u * u) * k;
            const hx = sx + dx * u * travel, hy2 = sy + dy * u * travel, ex = hx - dx * tl, ey = hy2 - dy * tl;
            const g = ctx.createLinearGradient(hx, hy2, ex, ey);
            g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.35, `rgba(${col},${0.45 * a})`); g.addColorStop(1, `rgba(${col},0)`);
            ctx.strokeStyle = g;
            ctx.globalAlpha = 0.28; ctx.lineWidth = 6.5; ctx.beginPath(); ctx.moveTo(hx, hy2); ctx.lineTo(ex, ey); ctx.stroke();
            ctx.globalAlpha = 1; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(hx, hy2); ctx.lineTo(ex, ey); ctx.stroke();
            ctx.globalAlpha = a; ctx.drawImage(Dot(i % 2 ? "#ff50af" : "#5aebff"), hx - 4.6, hy2 - 4.6, 9.2, 9.2); ctx.globalAlpha = 1;
        }
        ctx.restore();
    }

    // ---- fog bank -----------------------------------------------------------------------------

    private fog(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, k : number, t : number) : void
    {
        const hy = CAM.hy, w = v.x1 - v.x0;
        ctx.save();
        ctx.globalAlpha = k;
        const g = ctx.createLinearGradient(0, hy - 80, 0, hy + 240);
        g.addColorStop(0, "rgba(120,110,160,0.35)"); g.addColorStop(0.25, "rgba(130,120,170,0.96)"); g.addColorStop(0.5, "rgba(110,100,150,0.72)"); g.addColorStop(1, "rgba(90,80,130,0)");
        ctx.fillStyle = g; ctx.fillRect(v.x0, hy - 80, w, 320);
        const puff = FogPuff();
        for(let i = 0; i < 9; i++)
        {
            const y = hy - 30 + i * 26, span = w + 400, drift = ((t * (8 + i * 3) + i * 70) % span) - 200;
            ctx.globalAlpha = k * (0.55 - i * 0.04);
            ctx.drawImage(puff, v.x0 + drift - 150, y - 14 - i, 300, 28 + i * 3);
            ctx.drawImage(puff, v.x0 + ((drift + 460) % span) - 320, y - 6 - i, 240, 24 + i * 3);
        }
        // Only the lights cut through: tail lights of the cars ahead and the lamps along the sea.
        ctx.globalCompositeOperation = "lighter";
        const red = Dot("#ff3a5a"), warm = Dot("#ffd9a0");
        for(const c of sim.cars)
        {
            if(c.z < 6 || c.z > 44 || c.state !== CarState.Live) continue;
            const p = Project(s, c.x, c.z, this.m_p), gw = 0.9 * p.sc, y = p.y - gw * 0.22, a = Math.min(1, 14 / c.z);
            const sz = Math.max(10, p.sc * 1.0);
            ctx.globalAlpha = k * (0.7 * a + 0.25);
            ctx.drawImage(red, p.x - gw * 0.36 - sz / 2, y - sz / 2, sz, sz); ctx.drawImage(red, p.x + gw * 0.36 - sz / 2, y - sz / 2, sz, sz);
        }
        for(let d = Math.ceil((sim.dist + 6 - 4) / 8) * 8 + 4; d < sim.dist + 46; d += 8)
        {
            const z = d - sim.dist, p = Project(s, -2.25 + 0.45, z, this.m_p), y = p.y - 2.35 * p.sc, sz = Math.max(14, 1.8 * p.sc);
            ctx.globalAlpha = k * Math.min(0.6, 4 / z + 0.1);
            ctx.drawImage(warm, p.x - sz / 2, y - sz / 2, sz, sz);
        }
        ctx.restore();
    }

    // ---- lighthouse ---------------------------------------------------------------------------

    // A lighthouse on a cliff across the water, coming up like the pier fair does: small and near
    // the middle first, then off to the left. Its beam turns; facing the road it flares and
    // washes the sea and the road with light.
    private lighthouse(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, f : Feature, t : number, beam : boolean) : void
    {
        const z = f.start + f.len * 0.55 - sim.dist;
        if(z < 140 || z > 520) return;
        const p = Project(s, -24, z, this.m_p), m = Math.min(p.sc * 0.75, 1.5), x = p.x, base = CAM.hy + 1;
        if(x + 80 * m < v.x0 || x - 80 * m > v.x1) return;
        const a = Math.min(1, (520 - z) / 80, (z - 140) / 60);
        const ly = base - 74 * m;
        ctx.save(); ctx.globalAlpha = a;
        if(!beam)
        {
            const cg = ctx.createLinearGradient(0, base - 46 * m, 0, base); cg.addColorStop(0, "#2a1a4a"); cg.addColorStop(1, "#120a24");
            ctx.fillStyle = cg; ctx.beginPath(); ctx.moveTo(x - 76 * m, base); ctx.lineTo(x - 76 * m, base - 40 * m); ctx.lineTo(x - 36 * m, base - 46 * m);
            ctx.lineTo(x - 10 * m, base - 42 * m); ctx.lineTo(x + 26 * m, base - 38 * m); ctx.lineTo(x + 52 * m, base - 20 * m); ctx.lineTo(x + 74 * m, base - 8 * m); ctx.lineTo(x + 94 * m, base); ctx.closePath(); ctx.fill();
            const bw = 12 * m, tw = 8 * m, top = ly + 8 * m, foot = base - 42 * m;
            for(let i = 0; i < 4; i++)
            {
                const y0 = foot - (i + 1) * ((foot - top) / 4), y1 = foot - i * ((foot - top) / 4);
                const w0 = bw + (tw - bw) * ((i + 1) / 4), w1 = bw + (tw - bw) * (i / 4);
                ctx.fillStyle = i % 2 ? "#e8dcf0" : "#c8406a";
                ctx.beginPath(); ctx.moveTo(x - w1 / 2, y1); ctx.lineTo(x - w0 / 2, y0); ctx.lineTo(x + w0 / 2, y0); ctx.lineTo(x + w1 / 2, y1); ctx.closePath(); ctx.fill();
            }
            ctx.fillStyle = "#1a1030"; ctx.fillRect(x - 7 * m, top - 2 * m, 14 * m, 3 * m);
            ctx.fillStyle = "#ffe8b0"; ctx.fillRect(x - 4 * m, ly - 2 * m, 8 * m, 9 * m);
            ctx.fillStyle = "#1a1030"; ctx.beginPath(); ctx.moveTo(x - 6 * m, ly - 2 * m); ctx.lineTo(x, ly - 9 * m); ctx.lineTo(x + 6 * m, ly - 2 * m); ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#1a1030"; ctx.fillRect(x + 10 * m, base - 52 * m, 18 * m, 10 * m);
            ctx.fillStyle = "rgba(255,214,150,0.9)"; ctx.fillRect(x + 14 * m, base - 49 * m, 3 * m, 3 * m); ctx.fillRect(x + 21 * m, base - 49 * m, 3 * m, 3 * m);
        }
        else
        {
            const th = t * 1.1, c = Math.cos(th), sn = Math.sin(th);
            ctx.globalCompositeOperation = "lighter";
            const ex = x + c * 360, ey = ly + Math.max(0, sn) * 240 * (0.3 + 0.7 * Math.sqrt(Math.abs(c)));
            const spread = 18 + 54 * Math.max(0, sn);
            const nx = -(ey - ly), ny = ex - x, nl = Math.hypot(nx, ny) || 1;
            const bg = ctx.createLinearGradient(x, ly, ex, ey); bg.addColorStop(0, "rgba(255,240,200,0.5)"); bg.addColorStop(1, "rgba(255,230,190,0)");
            ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(x, ly + 2 * m);
            ctx.lineTo(ex + nx / nl * spread, ey + ny / nl * spread); ctx.lineTo(ex - nx / nl * spread, ey - ny / nl * spread); ctx.closePath(); ctx.fill();
            const face = Math.pow(Math.max(0, sn), 6), sz = (20 + 100 * face) * Math.max(0.6, m);
            ctx.globalAlpha = a * (0.6 + 0.4 * face);
            ctx.drawImage(Dot("#fff4dc"), x - sz / 2, ly + 2 * m - sz / 2, sz, sz);
            if(face > 0.05) { ctx.globalAlpha = a; ctx.fillStyle = `rgba(255,236,200,${0.13 * face})`; ctx.fillRect(v.x0, CAM.hy, v.x1 - v.x0, v.y1 - CAM.hy); }
        }
        ctx.restore();
    }
}
