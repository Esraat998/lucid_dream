// The dream days: every look from the v2 pages (cloud road and candy land from round 1, the pool
// daydream, flower hills and the sky aquarium from round 2), fed by the Sim. Each motel stay wakes
// up in the next look. The still part of each sky is painted once per screen size and slid with
// the bends; what moves (balloons, jellyfish, koi, light rays) is painted live on top.

import { Mulberry32 } from "../Rng";
import { CarState, DAY_LENGTH, PZ, type Sim } from "../Sim";
import {
    CAM, CarBodyPath, CarGeomAt, CarRoofPath, DrawGrain, HY, LW, PaintCar, Project, Quad, Rows, Shade, SKY_PAD, WithTilt,
    type CarGeom, type Pt, type RoadFrame, type Row, type View,
} from "./Airbrush";
import type { DriveCam } from "./DriveCam";
import type { DriveFx } from "./Night";
import type { DreamWorld } from "./Dreams/World";
import { DREAMS_A } from "./Dreams/A";
import { DREAMS_B } from "./Dreams/B";

// The order dreams come in, one per motel stay: the first five looks and the later dream worlds
// (Dreams/A.ts and B.ts) taking turns.
export const DAY_LOOKS = ['cloud', 'mall', 'pool', 'play', 'flower', 'bedroom', 'candy', 'bath', 'aqua', 'tv', 'garden', 'arcade', 'upside', 'milk', 'hall'] as const;
export type DayLook = typeof DAY_LOOKS[number];
type FirstLook = 'cloud' | 'pool' | 'flower' | 'candy' | 'aqua';

const WORLDS : Partial<Record<DayLook, DreamWorld>> = { ...DREAMS_A, ...DREAMS_B };
// A world not ported yet falls back to the cloud road.
const worldOf = (look : DayLook) : DreamWorld | null => WORLDS[look] ?? null;

const TRAFFIC : Record<FirstLook, [string, string][]> = {
    cloud : [["#8ec9ff", "#4a6aa8"], ["#ffc2e0", "#a0587e"], ["#c6b2ff", "#6a54a8"], ["#ffe08a", "#a8804a"]],
    pool : [["#ffffff", "#6aa0b8"], ["#ff9ab0", "#a05068"], ["#ffd76a", "#a07a30"], ["#7ad0ff", "#2e6a90"]],
    flower : [["#ffe7a0", "#a08850"], ["#a8d8ff", "#507aa0"], ["#ffb8c8", "#a06078"], ["#c8f0b8", "#6a9858"]],
    candy : [["#ff7fb0", "#a03a68"], ["#7fe0ff", "#2a7ea0"], ["#ffe06a", "#b08a20"], ["#b48aff", "#5a3aa8"]],
    aqua : [["#8ec9ff", "#4a6aa8"], ["#ffc2e0", "#a0587e"], ["#c6b2ff", "#6a54a8"], ["#ffe08a", "#a8804a"]],
};

const enum K { Car, Player, Bubble, Prop }

interface Drawable { kind : K; x : number; z : number; n : number; prop : number; paint : number; alpha : number; rot : number; }

interface Backdrop { canvas : HTMLCanvasElement; x0 : number; y0 : number; w : number; h : number; }

export class DayPainter
{
    private m_rows : Row[] = [];
    private m_list : Drawable[] = [];
    private m_pool : Drawable[] = [];
    private m_g : CarGeom = CarGeomAt(0, 0, 1);
    private m_p : Pt = { x : 0, y : 0, sc : 0 };
    private m_back = new Map<DayLook, Backdrop>();
    private m_backView : View | null = null;

    // Drops cached skies after a resize.
    public SetView(v : View) : void
    {
        if(this.m_backView && this.m_backView.k === v.k && this.m_backView.x0 === v.x0 && this.m_backView.y0 === v.y0) return;
        this.m_back.clear();
        this.m_backView = { ...v };
    }

    public Paint(ctx : CanvasRenderingContext2D, v : View, grain : HTMLCanvasElement, sim : Sim, cam : DriveCam, t : number, fx : DriveFx, look : DayLook) : void
    {
        this.SetView(v);
        const s = cam.frame, shift = cam.shift - 14;
        const R = Rows(s, this.m_rows);

        ctx.save();
        if(fx.shake > 0)
        {
            const j = Mulberry32(Math.floor(t * 60));
            ctx.translate((j() - 0.5) * fx.shake, (j() - 0.5) * fx.shake);
        }

        const w = worldOf(look), first = (w ? 'cloud' : look) as FirstLook;
        let back = this.m_back.get(look);
        if(!back) { back = w ? paintWorldBackdrop(v, w) : paintBackdrop(v, first); this.m_back.set(look, back); }
        ctx.drawImage(back.canvas, back.x0 + shift, back.y0, back.w, back.h);
        if(w)
        {
            if(w.skyLive) { ctx.save(); ctx.translate(shift, 0); w.skyLive(ctx, v, t, shift); ctx.restore(); }
            w.ground(ctx, v, R, s, t);
            for(let i = 1; i < R.length; i++) w.row(ctx, R[i - 1], R[i]);
        }
        else
        {
            this.paintSkyLive(ctx, v, first, t, shift);
            this.paintGround(ctx, v, first, R, t);
            for(let i = 1; i < R.length; i++) this.paintRow(ctx, first, R[i - 1], R[i]);
        }

        const list = this.collect(sim, first, w);
        for(const o of list) this.paintObject(ctx, v, sim, s, cam, first, w, o, t);

        if(w) { if(w.overlay) w.overlay(ctx, v, t); }
        else this.paintOverlay(ctx, v, first, t);
        DrawGrain(ctx, v, grain, w ? w.grain : first === 'flower' ? 0.1 : 0.05);
        // The last part of the day warms toward sunset.
        const warm = Math.max(0, Math.min(1, (sim.worldT - (DAY_LENGTH - 18)) / 16));
        if(warm > 0) { ctx.fillStyle = `rgba(255,150,120,${0.22 * warm})`; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0); }
        ctx.restore();
    }

    // ---- objects --------------------------------------------------------------------------------

    private collect(sim : Sim, look : FirstLook, w : DreamWorld | null) : Drawable[]
    {
        const list = this.m_list, pool = this.m_pool, dist = sim.dist;
        for(const d of list) pool.push(d);
        list.length = 0;
        const add = (kind : K, x : number, z : number, n = 0, prop = 0, paint = 0, alpha = 1, rot = 0) =>
        {
            // Props beside the road stay until behind the camera, so wide screens don't see them vanish.
            if(z < (kind === K.Prop && Math.abs(x) >= 2 ? 0.4 : 1.7) || z > 110) return;
            const d = pool.pop() ?? { kind, x, z, n, prop, paint, alpha, rot };
            d.kind = kind; d.x = x; d.z = z; d.n = n; d.prop = prop; d.paint = paint; d.alpha = alpha; d.rot = rot;
            list.push(d);
        };
        // World-anchored props: the n-th one of a row sits at phase + period * n.
        const props = (prop : number, period : number, phase : number, x : (n : number) => number) =>
        {
            for(let n = Math.ceil((dist + 0.4 - phase) / period); ; n++)
            {
                const z = phase + period * n - dist;
                if(z > 110) break;
                add(K.Prop, x(n), z, n, prop);
            }
        };
        const alt = (a : number) => (n : number) => (n % 2 ? -a : a);
        if(w) for(const r of w.props) props(r.prop, r.period, r.phase, r.x);
        else switch(look)
        {
            case 'cloud': props(0, 14, 9, alt(3.3)); break;
            case 'pool': props(0, 13, 6, alt(3.3)); props(1, 17, 12, alt(5.2)); break;
            case 'flower': props(0, 6, 3, n => 2.6 + Mulberry32(n * 7)() * 0.8); break;
            case 'candy': props(0, 10, 3, () => 3.1); props(0, 12, 8, () => -3.1); break;
            case 'aqua': props(0, 8, 4, alt(3.2)); break;
        }
        for(const b of sim.bubbles) add(K.Bubble, b.x, b.d - dist, b.id, 0, 0, b.taken < 0 ? 1 : 0, b.taken < 0 ? 0 : sim.elapsed - b.taken);
        for(const c of sim.cars)
        {
            if(c.z < 1.6 || c.z > 66) continue;
            if(c.state === CarState.Knocked) add(K.Car, c.x, c.z, 0, 0, c.paint, Math.max(0, 1 - c.knockT / 0.7), c.knockV * 0.05 * c.knockT * 6);
            else add(K.Car, c.x, c.z, 0, 0, c.paint);
        }
        add(K.Player, sim.x, PZ);
        list.sort((a, b) => b.z - a.z || (a.kind === K.Player ? 1 : -1));
        return list;
    }

    private paintObject(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, cam : DriveCam, look : FirstLook, w : DreamWorld | null, o : Drawable, t : number) : void
    {
        const p = Project(s, o.x, o.z, this.m_p);
        switch(o.kind)
        {
            case K.Car:
            {
                const g = CarGeomAt(p.x, p.y, 0.9 * p.sc, this.m_g), col = w ? w.traffic[o.paint % w.traffic.length] : TRAFFIC[look][o.paint];
                ctx.save(); ctx.globalAlpha = o.alpha;
                WithTilt(ctx, g, o.rot, () => DayCar(ctx, v, g, look, col, false));
                ctx.restore();
                break;
            }
            case K.Player:
            {
                const g = CarGeomAt(p.x, p.y, 0.9 * p.sc, this.m_g);
                const blink = sim.invuln > 0 && Math.floor(sim.invuln * 12) % 2 === 0;
                ctx.save(); if(blink) ctx.globalAlpha = 0.4;
                WithTilt(ctx, g, cam.tilt, () => DayCar(ctx, v, g, look, ["#ff4f7e", "#8a2a4e"], true, sim.boostT > 0 ? 1.9 : 1));
                ctx.restore();
                break;
            }
            case K.Bubble: DreamBubble(ctx, p, o.alpha > 0, o.rot, t + o.n); break;
            case K.Prop: if(w) w.prop(ctx, v, o.prop, o.n, p, t); else paintProp(ctx, look, o.prop, o.n, p, t); break;
        }
    }

    // ---- sky, ground and road -----------------------------------------------------------------------

    private paintSkyLive(ctx : CanvasRenderingContext2D, v : View, look : FirstLook, t : number, shift : number) : void
    {
        ctx.save(); ctx.translate(shift, 0);
        if(look === 'flower')
        {
            const by = Math.sin(t * 0.5) * 6;
            Balloon(ctx, 70, 120 + by, 18, ["#ffb3c7", "#fff2a8", "#b8dcff"]);
            Balloon(ctx, 196, 70 - by, 11, ["#c8f5c0", "#ffffff", "#ffb3c7"]);
            Balloon(ctx, 320, 150 + by * 0.5, 8, ["#d8c4ff", "#fff2a8"]);
            if(v.x1 - shift > LW + 40) Balloon(ctx, LW + 90, 96 - by * 0.7, 13, ["#fff2a8", "#ffb3c7", "#ffffff"]);
            if(v.x0 - shift < -40) Balloon(ctx, -80, 140 + by * 0.6, 12, ["#b8dcff", "#ffffff", "#c8f5c0"]);
        }
        else if(look === 'aqua')
        {
            // Light falling in soft rays.
            ctx.save(); ctx.globalCompositeOperation = "screen";
            const r0 = Math.floor((v.x0 - shift - 30) / 80), r1 = Math.ceil((v.x1 - shift) / 80);
            for(let i = r0; i <= r1; i++)
            {
                const x = 30 + i * 80 + Math.sin(t * 0.4 + i) * 10;
                const g = ctx.createLinearGradient(x, 0, x + 60, 290); g.addColorStop(0, "rgba(255,255,255,0.28)"); g.addColorStop(1, "rgba(255,255,255,0)");
                ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, Math.min(0, v.y0)); ctx.lineTo(x + 26, Math.min(0, v.y0)); ctx.lineTo(x + 90, 290); ctx.lineTo(x + 40, 290); ctx.closePath(); ctx.fill();
            }
            ctx.restore();
            Jelly(ctx, 70, 120 + Math.sin(t) * 8, 20, "rgba(255,170,215,0.7)", t);
            Jelly(ctx, 290, 80 + Math.sin(t * 0.8 + 1) * 8, 14, "rgba(200,170,255,0.7)", t);
            Jelly(ctx, 220, 190 + Math.sin(t * 1.2 + 2) * 6, 9, "rgba(170,220,255,0.75)", t);
            const span = v.x1 - v.x0 + 200;
            Koi(ctx, v.x0 - 50 - shift + ((t * 18) % span), 160, 22, 1, "#ff9a5a", t);
            Koi(ctx, v.x1 + 50 - shift - ((t * 12 + 200) % span), 54, 15, -1, "#ff6a6a", t);
        }
        ctx.restore();
    }

    private paintGround(ctx : CanvasRenderingContext2D, v : View, look : FirstLook, R : Row[], t : number) : void
    {
        const top = CAM.hy + 2, gx = v.x0 - 8, gw = v.x1 - v.x0 + 16, gh = v.y1 - top + 8;
        switch(look)
        {
            case 'cloud':
            {
                const g = ctx.createLinearGradient(0, CAM.hy, 0, CAM.h); g.addColorStop(0, "#fdeaf6"); g.addColorStop(1, "#d8c8f4");
                ctx.fillStyle = g; ctx.fillRect(gx, top, gw, gh);
                // Puffs drift past on both sides.
                for(const r of R)
                {
                    if(r.z > 60) continue;
                    const k = Mulberry32(r.idx * 31);
                    for(const side of [-1, 1]) { const x = r.cx + side * (3.2 + k() * 3) * r.sc; Puff(ctx, x, r.y - 0.2 * r.sc, (0.5 + k() * 0.5) * r.sc, "#ffffff", "#e6d2f2"); }
                }
                break;
            }
            case 'pool':
            {
                ctx.fillStyle = "#fff1f6"; ctx.fillRect(gx, top, gw, gh);
                for(const side of [-1, 1])
                {
                    for(let i = 1; i < R.length; i++)
                    {
                        const a = R[i - 1], b = R[i];
                        ctx.fillStyle = b.idx % 2 ? "#52c4e4" : "#5acbe9";
                        ctx.beginPath(); ctx.moveTo(a.cx + side * 2.15 * a.sc, a.y); ctx.lineTo(a.cx + side * 4.6 * a.sc, a.y); ctx.lineTo(b.cx + side * 4.6 * b.sc, b.y); ctx.lineTo(b.cx + side * 2.15 * b.sc, b.y); ctx.closePath(); ctx.fill();
                    }
                }
                ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 1;
                ctx.beginPath();
                for(const r of R)
                {
                    if(r.z > 45) continue;
                    const k = Mulberry32(r.idx * 7);
                    for(const side of [-1, 1]) { const x0 = r.cx + side * (2.4 + k() * 1.8) * r.sc; ctx.moveTo(x0, r.y); ctx.quadraticCurveTo(x0 + side * 0.25 * r.sc, r.y - 0.07 * r.sc, x0 + side * 0.55 * r.sc, r.y); }
                }
                ctx.stroke();
                // Sparkles on the water
                const sp = Mulberry32(Math.floor(t * 3));
                ctx.fillStyle = "#ffffff";
                for(let i = 0; i < 14; i++)
                {
                    const r = R[Math.floor(sp() * R.length)]; if(!r || r.z > 50) continue;
                    const side = sp() < 0.5 ? -1 : 1, x = r.cx + side * (2.4 + sp() * 2) * r.sc, y = r.y - 2, l = 2 + r.sc * 0.08;
                    ctx.fillRect(x - l, y - 0.6, l * 2, 1.2); ctx.fillRect(x - 0.6, y - l, 1.2, l * 2);
                }
                break;
            }
            case 'flower':
            {
                const g = ctx.createLinearGradient(0, CAM.hy, 0, CAM.h); g.addColorStop(0, "#b6dca2"); g.addColorStop(1, "#93c882");
                ctx.fillStyle = g; ctx.fillRect(gx, top, gw, gh);
                // Flower carpet: dots that grow with nearness.
                const cols = ["#ffffff", "#ffb6cf", "#fff09a", "#e2ccff"];
                for(const r of R)
                {
                    if(r.z > 60) continue;
                    const k = Mulberry32(r.idx * 17 + 3), n = Math.min(24, 6 + Math.floor(120 / r.z));
                    for(let i = 0; i < n; i++)
                    {
                        const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.3 + k() * 9) * r.sc, sz = Math.max(1, 0.12 * r.sc), y = r.y - k() * 0.2 * r.sc;
                        ctx.fillStyle = cols[Math.floor(k() * 4)];
                        if(sz < 2) ctx.fillRect(x - sz, y - sz, sz * 2, sz * 2);
                        else { ctx.beginPath(); ctx.arc(x, y, sz, 0, 7); ctx.fill(); }
                    }
                }
                break;
            }
            case 'candy':
            {
                const g = ctx.createLinearGradient(0, CAM.hy, 0, CAM.h); g.addColorStop(0, "#c8f2d6"); g.addColorStop(1, "#9ee2b8");
                ctx.fillStyle = g; ctx.fillRect(gx, top, gw, gh);
                // Sprinkles on the lawn.
                const cols = ["#ff7fb0", "#ffe06a", "#7fe0ff", "#ffffff"];
                for(const r of R)
                {
                    if(r.z > 40) continue;
                    const k = Mulberry32(r.idx * 3);
                    for(let i = 0; i < 4; i++)
                    {
                        const side = i % 2 ? 1 : -1, x = r.cx + side * (2.4 + k() * 5) * r.sc;
                        ctx.save(); ctx.translate(x, r.y); ctx.rotate(k() * 3); ctx.fillStyle = cols[i]; ctx.fillRect(-0.12 * r.sc, -0.03 * r.sc, 0.24 * r.sc, 0.06 * r.sc); ctx.restore();
                    }
                }
                break;
            }
            case 'aqua':
            {
                const g = ctx.createLinearGradient(0, CAM.hy, 0, CAM.h); g.addColorStop(0, "#bfe8f6"); g.addColorStop(1, "#7fc6e2");
                ctx.fillStyle = g; ctx.fillRect(gx, top, gw, gh);
                ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1;
                ctx.beginPath();
                for(const r of R)
                {
                    if(r.z > 50) continue;
                    const k = Mulberry32(r.idx * 11);
                    for(let i = 0; i < 3; i++) { const side = k() < 0.5 ? -1 : 1, x = r.cx + side * (2.4 + k() * 6) * r.sc; ctx.moveTo(x, r.y); ctx.quadraticCurveTo(x + 0.3 * r.sc, r.y - 0.06 * r.sc, x + 0.6 * r.sc, r.y); }
                }
                ctx.stroke();
                break;
            }
        }
    }

    private paintRow(c : CanvasRenderingContext2D, look : FirstLook, a : Row, b : Row) : void
    {
        switch(look)
        {
            case 'cloud':
                c.fillStyle = b.idx % 2 ? "#fff8fd" : "#fbeefa"; Quad(c, a, b, -1.9, 1.9);
                // Soft fluffy edges.
                if(b.z < 70) for(const side of [-1, 1]) Puff(c, b.cx + side * 1.95 * b.sc, b.y - 0.05 * b.sc, 0.3 * b.sc, "#ffffff", "#f0dcf4");
                if(b.idx % 2 === 0) { c.fillStyle = ["#ffb3c7", "#b8dcff", "#c8f5c0", "#fff2a8"][((b.idx % 4) + 4) % 4]; Quad(c, a, b, -0.62, -0.52); Quad(c, a, b, 0.52, 0.62); }
                break;
            case 'pool':
            {
                c.fillStyle = "rgba(170,150,210,0.35)"; Quad(c, a, b, -2.1, 2.1);
                c.fillStyle = b.idx % 2 ? "#e9f8fc" : "#e2f4fa"; Quad(c, a, b, -2.08, 2.08);
                c.fillStyle = "rgba(170,150,210,0.35)";
                for(let x = -2; x <= 2; x += 0.5) Quad(c, a, b, x - 0.01, x + 0.01);
                // Lane ropes: floats in pastel pink, white and blue.
                const col = ["#ff8fb0", "#ffffff", "#7fc8ff"][((b.idx % 3) + 3) % 3];
                for(const lx of [-0.575, 0.575])
                {
                    const x = (a.cx + b.cx) / 2 + lx * (a.sc + b.sc) / 2, y = (a.y + b.y) / 2, r = Math.max(1, 0.09 * (a.sc + b.sc) / 2);
                    c.fillStyle = col; c.beginPath(); c.ellipse(x, y - r * 0.5, r * 1.1, r, 0, 0, 7); c.fill();
                    c.fillStyle = "rgba(255,255,255,0.7)"; c.beginPath(); c.arc(x - r * 0.3, y - r * 0.9, r * 0.35, 0, 7); c.fill();
                }
                break;
            }
            case 'flower':
            {
                c.fillStyle = b.idx % 2 ? "#f0d4e6" : "#ebcde0"; Quad(c, a, b, -1.9, 1.9);
                c.fillStyle = "#ffffff"; Quad(c, a, b, -2.0, -1.9); Quad(c, a, b, 1.9, 2.0);
                if(b.idx % 2 === 0) { c.fillStyle = "#fff6d8"; Quad(c, a, b, -0.6, -0.54); Quad(c, a, b, 0.54, 0.6); }
                // Picket fence along the left: two rails, posts every other row.
                c.fillStyle = "#ffffff";
                for(const h of [0.45, 0.8]) { c.beginPath(); c.moveTo(a.cx - 2.5 * a.sc, a.y - h * a.sc); c.lineTo(a.cx - 2.5 * a.sc, a.y - (h + 0.07) * a.sc); c.lineTo(b.cx - 2.5 * b.sc, b.y - (h + 0.07) * b.sc); c.lineTo(b.cx - 2.5 * b.sc, b.y - h * b.sc); c.closePath(); c.fill(); }
                if(b.idx % 2 === 0 && b.z < 80) { const x = b.cx - 2.5 * b.sc, w = Math.max(1, 0.1 * b.sc); c.beginPath(); c.moveTo(x - w, b.y); c.lineTo(x - w, b.y - 0.95 * b.sc); c.lineTo(x, b.y - 1.05 * b.sc); c.lineTo(x + w, b.y - 0.95 * b.sc); c.lineTo(x + w, b.y); c.fill(); }
                break;
            }
            case 'candy':
                // Candy stripe road.
                c.fillStyle = "#fff6fa"; Quad(c, a, b, -1.9, 1.9);
                c.fillStyle = b.idx % 2 ? "#ff7fb0" : "#ffffff"; Quad(c, a, b, -2.05, -1.85); Quad(c, a, b, 1.85, 2.05);
                if(b.idx % 2 === 0) { c.fillStyle = "#ffb8d4"; Quad(c, a, b, -1.9, 1.9); c.fillStyle = "#fff6fa"; Quad(c, a, b, -1.7, 1.7); c.fillStyle = "#ff7fb0"; Quad(c, a, b, -0.62, -0.52); Quad(c, a, b, 0.52, 0.62); }
                break;
            case 'aqua':
                // Glass road: pale, see through, glowing edges.
                c.fillStyle = b.idx % 2 ? "rgba(235,250,255,0.75)" : "rgba(220,244,255,0.75)"; Quad(c, a, b, -1.9, 1.9);
                c.fillStyle = "rgba(255,255,255,0.95)"; Quad(c, a, b, -1.98, -1.9); Quad(c, a, b, 1.9, 1.98);
                if(b.idx % 2 === 0) { c.fillStyle = "#b8a6ff"; Quad(c, a, b, -0.6, -0.54); Quad(c, a, b, 0.54, 0.6); }
                break;
        }
    }

    private paintOverlay(ctx : CanvasRenderingContext2D, v : View, look : FirstLook, t : number) : void
    {
        const W = v.x1 - v.x0, H = v.y1 - v.y0;
        if(look === 'pool')
        {
            const vg = ctx.createRadialGradient(LW / 2, 300, 160, LW / 2, 300, 440 + Math.max(0, W - LW) * 0.5);
            vg.addColorStop(0, "rgba(255,200,230,0)"); vg.addColorStop(1, "rgba(255,190,225,0.35)");
            ctx.fillStyle = vg; ctx.fillRect(v.x0, v.y0, W, H);
        }
        else if(look === 'flower')
        {
            ctx.save(); ctx.globalCompositeOperation = "screen";
            const leak = ctx.createRadialGradient(v.x1, 40, 0, v.x1, 40, 240); leak.addColorStop(0, "rgba(255,170,110,0.45)"); leak.addColorStop(1, "rgba(255,140,100,0)");
            ctx.fillStyle = leak; ctx.fillRect(v.x0, v.y0, W, H); ctx.restore();
        }
        else if(look === 'candy' || look === 'aqua')
        {
            // Bubbles rising through the whole picture.
            const br = Mulberry32(look === 'candy' ? 77 : 21), span = H + 60, n = Math.round(12 * W / LW);
            for(let i = 0; i < n; i++)
            {
                const x = v.x0 + br() * W, sp = (look === 'candy' ? 30 : 26) * (0.5 + br());
                const y0 = br() * span, r = look === 'candy' ? 5 + br() * 9 : 3 + br() * 6;
                const yy = v.y0 - 30 + ((((y0 - t * sp) % span) + span) % span);
                if(look === 'candy')
                {
                    const g = ctx.createRadialGradient(x - r * 0.3, yy - r * 0.3, 0, x, yy, r);
                    g.addColorStop(0, "rgba(255,255,255,0.9)"); g.addColorStop(0.6, "rgba(210,240,255,0.15)"); g.addColorStop(1, "rgba(255,170,230,0.55)");
                    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, yy, r, 0, 7); ctx.fill();
                }
                else
                {
                    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, yy, r, 0, 7); ctx.stroke();
                    ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.beginPath(); ctx.arc(x - r * 0.35, yy - r * 0.35, r * 0.25, 0, 7); ctx.fill();
                }
            }
        }
    }
}


// ---------------------------------------------------------------------------------------------
// Still skies, painted once per look and screen size, wide enough to slide with the bends.

// A dream world's still sky, the same way.
function paintWorldBackdrop(v : View, w : DreamWorld) : Backdrop
{
    const x0 = v.x0 - SKY_PAD, y0 = v.y0, width = v.x1 - v.x0 + SKY_PAD * 2, h = HY + 3 - v.y0;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * v.k); canvas.height = Math.ceil(h * v.k);
    const c = canvas.getContext("2d")!;
    c.scale(v.k, v.k); c.translate(-x0, -y0);
    w.sky(c, v, x0, y0, width);
    return { canvas, x0, y0, w : width, h };
}

function paintBackdrop(v : View, look : FirstLook) : Backdrop
{
    const x0 = v.x0 - SKY_PAD, y0 = v.y0, w = v.x1 - v.x0 + SKY_PAD * 2, h = HY + 3 - v.y0;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * v.k); canvas.height = Math.ceil(h * v.k);
    const c = canvas.getContext("2d")!;
    c.scale(v.k, v.k); c.translate(-x0, -y0);
    const x1 = x0 + w;
    const sky = (stops : [number, string][]) => { const g = c.createLinearGradient(0, 0, 0, 290); for(const [a, col] of stops) g.addColorStop(a, col); c.fillStyle = g; c.fillRect(x0, y0, w, h); };
    // Repeats a piece every `step` across the painted width, the mockup's copy at offset 0.
    const across = (step : number, fn : (dx : number, i : number) => void) =>
    {
        for(let i = Math.floor((x0 - LW) / step); i <= Math.ceil((x1 + LW) / step); i++) fn(i * step, i);
    };

    switch(look)
    {
        case 'cloud':
        {
            sky([[0, "#7cc4ff"], [0.55, "#bfe2ff"], [1, "#ffd8ef"]]);
            // Rainbow, then a pastel sun.
            c.globalAlpha = 0.7; c.lineWidth = 7;
            ["#ffb3c7", "#ffd3a8", "#fff2a8", "#c8f5c0", "#b8dcff", "#d8c4ff"].forEach((col, i) => { c.strokeStyle = col; c.beginPath(); c.arc(250, 300, 150 - i * 7, Math.PI, 2 * Math.PI); c.stroke(); });
            c.globalAlpha = 1;
            const sx = 110, sy = 150, sr = 34;
            const halo = c.createRadialGradient(sx, sy, sr * 0.8, sx, sy, sr * 3); halo.addColorStop(0, "rgba(255,255,235,0.8)"); halo.addColorStop(1, "rgba(255,255,255,0)");
            c.fillStyle = halo; c.fillRect(sx - sr * 3, sy - sr * 3, sr * 6, sr * 6);
            c.fillStyle = "#fffbe0"; c.beginPath(); c.arc(sx, sy, sr, 0, 7); c.fill();
            // Floating door and stairs to nowhere.
            const dx = 292, dy = 120;
            c.fillStyle = "#ffffff"; c.fillRect(dx - 15, dy - 34, 30, 52); c.fillStyle = "#ff9ec8"; c.fillRect(dx - 11, dy - 30, 22, 44); c.fillStyle = "#fff0a8"; c.beginPath(); c.arc(dx + 6, dy - 7, 2, 0, 7); c.fill();
            CloudBank(c, dx, dy + 22, 70, 22, 4, "#ffffff", "#f3d8f0");
            for(let i = 0; i < 9; i++) { c.fillStyle = i % 2 ? "#ffffff" : "#f6ecff"; c.fillRect(30 + i * 9, 230 - i * 11, 16, 5); }
            CloudBank(c, 40, 238, 60, 18, 9, "#ffffff", "#ead6f5");
            // Little clouds in any extra sky, then the bank on the horizon.
            across(LW, (ox, i) => { if(i !== 0) { CloudBank(c, ox + 90, 70 + (i & 1) * 40, 70, 16, 30 + i, "#ffffff", "#f6d8ec"); CloudBank(c, ox + 260, 170, 60, 14, 50 + i, "#ffffff", "#f3d8f0"); } });
            if(y0 < -20) for(let y = -60; y > y0 - 40; y -= 110) across(LW, (ox, i) => CloudBank(c, ox + 80 + (i & 1) * 140, y, 80, 18, 70 + i + y, "#ffffff", "#e8f0ff"));
            across(46, (ox, i) => CloudBank(c, ox, 292, 60, 24, 20 + ((i % 9) + 9) % 9, "#ffffff", "#f6cfe6"));
            break;
        }
        case 'pool':
        {
            sky([[0, "#8ec8ff"], [0.55, "#c8e2ff"], [1, "#ffd2e6"]]);
            across(LW, (ox, i) => { for(const [x, y, cw, seed] of [[60, 70, 90, 1], [280, 110, 110, 2], [170, 40, 70, 3]]) CloudBank(c, ox + x, y, cw, 20, seed + i * 5, "#ffffff", "#ffd6ea"); });
            if(y0 < -20) for(let y = -50; y > y0 - 40; y -= 100) across(LW, (ox, i) => CloudBank(c, ox + 120 + (i & 1) * 120, y, 90, 18, 90 + i + y, "#ffffff", "#ffe0f0"));
            // Stairs out of the water up to a door in the air.
            for(let i = 0; i < 11; i++) { const x = 40 + i * 8, y = 270 - i * 12; c.fillStyle = i % 2 ? "#ffe0ec" : "#ffffff"; c.fillRect(x, y, 18, 6); c.fillStyle = "rgba(230,150,190,0.5)"; c.fillRect(x, y + 6, 18, 2); }
            c.fillStyle = "#ffffff"; c.fillRect(116, 104, 30, 48); c.fillStyle = "#9fd4ff"; c.fillRect(120, 108, 22, 44); c.fillStyle = "#fff0a8"; c.beginPath(); c.arc(137, 131, 2, 0, 7); c.fill();
            const dg = c.createRadialGradient(131, 130, 4, 131, 130, 50); dg.addColorStop(0, "rgba(255,255,255,0.6)"); dg.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = dg; c.fillRect(80, 80, 110, 100);
            // Pink arcade from the middle out to the right edge, and a low wall to the left.
            c.fillStyle = "#ffc4d8"; c.fillRect(160, 236, x1 - 160, 54);
            c.fillStyle = "#e89ab8";
            for(let x = 168; x < x1; x += 28) { c.beginPath(); c.moveTo(x, 290); c.lineTo(x, 258); c.arc(x + 9, 258, 9, Math.PI, 0); c.lineTo(x + 18, 290); c.fill(); }
            c.fillStyle = "#ffffff"; c.fillRect(160, 230, x1 - 160, 7);
            c.fillStyle = "#ffe4ee"; c.fillRect(x0, 270, 30 - x0, 20); c.fillStyle = "#ffffff"; c.fillRect(x0, 266, 30 - x0, 5);
            break;
        }
        case 'flower':
        {
            sky([[0, "#a9bdf5"], [0.5, "#efd2ef"], [1, "#ffe2c6"]]);
            const sun = c.createRadialGradient(250, 230, 10, 250, 230, 120); sun.addColorStop(0, "rgba(255,250,220,0.95)"); sun.addColorStop(0.25, "rgba(255,235,200,0.6)"); sun.addColorStop(1, "rgba(255,220,200,0)");
            c.fillStyle = sun; c.fillRect(100, 100, 300, 200);
            c.fillStyle = "#fffbe8"; c.beginPath(); c.arc(250, 236, 26, 0, 7); c.fill();
            across(LW, (ox, i) => { for(const [x, y, cw, seed] of [[90, 80, 80, 5], [300, 60, 70, 6]]) CloudBank(c, ox + x, y, cw, 16, seed + i * 7, "#ffffff", "#f6d8ec"); });
            if(y0 < -20) for(let y = -50; y > y0 - 40; y -= 100) across(LW, (ox, i) => CloudBank(c, ox + 60 + (i & 1) * 160, y, 80, 16, 110 + i + y, "#ffffff", "#f3e0f6"));
            // Hills with flower speckles
            const hills : [string, number, number, number][] = [["#cfe8c0", 262, 0.018, 1], ["#bfe0ae", 274, 0.026, 2], ["#b2d8a0", 284, 0.034, 3]];
            for(const [col, y, a, seed] of hills)
            {
                c.fillStyle = col; c.beginPath(); c.moveTo(x0, 292);
                for(let x = x0; x <= x1; x += 6) c.lineTo(x, y - Math.sin(x * a + seed * 2) * 9);
                c.lineTo(x1, 292); c.fill();
                const r = Mulberry32(seed * 99), n = Math.round(160 * w / LW);
                for(let i = 0; i < n; i++) { const x = x0 + r() * w, top = y - Math.sin(x * a + seed * 2) * 9, yy = top + 2 + r() * (292 - top); c.fillStyle = ["#ffffff", "#ffc2d6", "#fff2a0", "#e6d0ff"][i % 4]; c.fillRect(x, yy, 1.3, 1.3); }
            }
            break;
        }
        case 'candy':
        {
            sky([[0, "#ffc8e8"], [0.6, "#ffe2f0"], [1, "#fff4d8"]]);
            // Glossy clay clouds with a highlight and a soft shadow.
            const clay = (x : number, y : number, r : number, col : string) => { const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, "#ffffff"); g.addColorStop(0.35, col); g.addColorStop(1, Shade(col)); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
            across(LW, ox => { for(const [x, y] of [[60, 90], [86, 82], [110, 94], [250, 60], [276, 52], [298, 64]]) clay(ox + x, y, 18, "#ffffff"); });
            if(y0 < -20) for(let y = -40; y > y0 - 30; y -= 90) across(LW, (ox, i) => { const x = ox + 150 + (i & 1) * 100; clay(x, y, 16, "#ffffff"); clay(x + 22, y - 6, 16, "#ffffff"); clay(x + 44, y + 2, 14, "#ffffff"); });
            // Gumdrop hills.
            const cols = ["#ff8ac0", "#8ad8ff", "#ffe07a", "#b89aff", "#8af0b8"];
            across(64, (ox, i) =>
            {
                const x = 30 + ox, col = cols[((i % 5) + 5) % 5];
                const g = c.createRadialGradient(x - 12, 250, 4, x, 280, 50); g.addColorStop(0, "#ffffff"); g.addColorStop(0.3, col); g.addColorStop(1, Shade(col));
                c.fillStyle = g; c.beginPath(); c.ellipse(x, 292, 42, 50, 0, Math.PI, 2 * Math.PI); c.fill();
            });
            break;
        }
        case 'aqua':
            sky([[0, "#6f98e6"], [0.5, "#a9cdfb"], [1, "#ffdff0"]]);
            // A far reef of soft coral domes on the horizon.
            across(54, (ox, i) => { const r = Mulberry32(i * 13 + 400); c.fillStyle = ["#ffd6ea", "#d6e6ff", "#e6dcff"][((i % 3) + 3) % 3]; c.beginPath(); c.ellipse(ox + 20, 291, 26 + r() * 14, 10 + r() * 8, 0, Math.PI, 2 * Math.PI); c.fill(); });
            break;
    }
    return { canvas, x0, y0, w, h };
}


// ---------------------------------------------------------------------------------------------
// Pieces

function Puff(ctx : CanvasRenderingContext2D, x : number, y : number, r : number, top : string, bot : string) : void
{
    if(r < 0.3) return;
    const g = ctx.createLinearGradient(0, y - r, 0, y + r); g.addColorStop(0, top); g.addColorStop(1, bot);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
}

function CloudBank(ctx : CanvasRenderingContext2D, x : number, y : number, w : number, sc : number, seed : number, top : string, bot : string) : void
{
    const r = Mulberry32(seed);
    for(let i = 0; i < 9; i++) { const px = x + (r() - 0.5) * w, py = y - r() * sc * 0.6, pr = sc * (0.35 + r() * 0.4); Puff(ctx, px, py, pr, top, bot); }
}

// Day cars keep the same shape, with a dark outline so they read on pale ground.
function DayCar(ctx : CanvasRenderingContext2D, v : View, g : CarGeom, look : FirstLook, col : [string, string], player : boolean, glow = 1) : void
{
    ctx.save();
    ctx.lineJoin = "round"; ctx.lineWidth = Math.max(1, g.w * 0.035); ctx.strokeStyle = look === 'flower' ? "#6a5a6a" : "#3a2a4a";
    CarBodyPath(ctx, g); ctx.stroke(); CarRoofPath(ctx, g); ctx.stroke();
    PaintCar(ctx, v, g, col[0], col[1], glow, ["#bfe8ff", "#ffffff"], player ? "#ff3a5a" : "#ff6a7a");
    if(look === 'candy') { ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.beginPath(); ctx.ellipse(g.l + g.w * 0.25, g.bt + g.h * 0.12, g.w * 0.12, g.h * 0.05, 0, 0, 7); ctx.fill(); }
    ctx.restore();
}

// A floating dream bubble over a lane; popped ones burst into a ring of sparkles.
function DreamBubble(ctx : CanvasRenderingContext2D, p : Pt, whole : boolean, age : number, t : number) : void
{
    const r = 0.42 * p.sc, x = p.x, y = p.y - (1.0 + Math.sin(t * 2.2) * 0.08) * p.sc;
    if(whole)
    {
        ctx.save();
        // A soft halo so it reads from far off on pale ground.
        const halo = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.9);
        halo.addColorStop(0, "rgba(255,150,220,0.35)"); halo.addColorStop(1, "rgba(255,150,220,0)");
        ctx.fillStyle = halo; ctx.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
        ctx.fillStyle = "rgba(60,40,90,0.12)"; ctx.beginPath(); ctx.ellipse(x, p.y, r * 0.9, r * 0.2, 0, 0, 7); ctx.fill();
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r);
        g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(0.45, "rgba(200,235,255,0.25)"); g.addColorStop(0.8, "rgba(255,170,230,0.45)"); g.addColorStop(1, "rgba(180,150,255,0.8)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = Math.max(0.8, r * 0.06); ctx.beginPath(); ctx.arc(x, y, r * 0.98, 0, 7); ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.beginPath(); ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.18, r * 0.1, -0.6, 0, 7); ctx.fill();
        ctx.restore();
        return;
    }
    const k = Math.min(1, age / 0.6);
    ctx.save(); ctx.globalAlpha = 1 - k; ctx.fillStyle = "#ffffff";
    for(let i = 0; i < 8; i++)
    {
        const a = i * Math.PI / 4, d = r * (0.8 + k * 1.6), l = Math.max(1, r * 0.18);
        const sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d;
        ctx.fillRect(sx - l, sy - l * 0.2, l * 2, l * 0.4); ctx.fillRect(sx - l * 0.2, sy - l, l * 0.4, l * 2);
    }
    ctx.restore();
}

function paintProp(c : CanvasRenderingContext2D, look : FirstLook, prop : number, n : number, p : Pt, t : number) : void
{
    const q = p.sc;
    switch(look)
    {
        case 'cloud':
        {
            // A little cluster of floating bubbles.
            const r = Mulberry32(n + 40);
            for(let b = 0; b < 3; b++)
            {
                const bx = p.x + (r() - 0.5) * q, by = p.y - (1.2 + r() * 1.6) * q + Math.sin(t * 1.5 + b + n) * 0.06 * q, br = (0.18 + r() * 0.12) * q;
                const g = c.createRadialGradient(bx - br * 0.3, by - br * 0.3, 0, bx, by, br); g.addColorStop(0, "rgba(255,255,255,0.9)"); g.addColorStop(0.6, "rgba(200,230,255,0.25)"); g.addColorStop(1, "rgba(255,190,230,0.5)");
                c.fillStyle = g; c.beginPath(); c.arc(bx, by, br, 0, 7); c.fill();
            }
            break;
        }
        case 'pool':
            if(prop === 0)
            {
                // Pool rings floating by the road.
                c.save(); c.lineWidth = 0.18 * q; c.strokeStyle = ["#ff8fb0", "#ffd36a", "#8fd8ff"][((n % 3) + 3) % 3];
                c.beginPath(); c.ellipse(p.x, p.y - 0.05 * q, 0.45 * q, 0.16 * q, 0, 0, 7); c.stroke();
                c.strokeStyle = "rgba(255,255,255,0.8)"; c.lineWidth = 0.05 * q; c.beginPath(); c.ellipse(p.x, p.y - 0.1 * q, 0.45 * q, 0.16 * q, 0, Math.PI * 1.1, Math.PI * 1.5); c.stroke();
                c.restore();
            }
            else
            {
                // Umbrellas on the deck.
                c.fillStyle = "#ffffff"; c.fillRect(p.x - 0.35 * q, p.y - 0.5 * q, 0.7 * q, 0.5 * q);
                c.strokeStyle = "#e89ab8"; c.lineWidth = 0.05 * q; c.beginPath(); c.moveTo(p.x, p.y - 0.5 * q); c.lineTo(p.x, p.y - 2.2 * q); c.stroke();
                c.fillStyle = ["#ffd6e4", "#d6ecff"][((n % 2) + 2) % 2]; c.beginPath(); c.moveTo(p.x - 1 * q, p.y - 1.9 * q); c.quadraticCurveTo(p.x, p.y - 2.7 * q, p.x + 1 * q, p.y - 1.9 * q); c.closePath(); c.fill();
            }
            break;
        case 'flower':
            // Tulip clumps by the road.
            for(let i = 0; i < 3; i++)
            {
                const x = p.x + (i - 1) * 0.25 * q, h = (0.6 + i * 0.15) * q;
                c.strokeStyle = "#5e9a52"; c.lineWidth = Math.max(1, 0.05 * q); c.beginPath(); c.moveTo(x, p.y); c.lineTo(x, p.y - h); c.stroke();
                c.fillStyle = ["#ff8fb0", "#ffd36a", "#ffffff"][(((i + n) % 3) + 3) % 3];
                c.beginPath(); c.moveTo(x - 0.12 * q, p.y - h); c.lineTo(x - 0.12 * q, p.y - h - 0.22 * q); c.lineTo(x - 0.04 * q, p.y - h - 0.14 * q); c.lineTo(x, p.y - h - 0.24 * q);
                c.lineTo(x + 0.04 * q, p.y - h - 0.14 * q); c.lineTo(x + 0.12 * q, p.y - h - 0.22 * q); c.lineTo(x + 0.12 * q, p.y - h); c.quadraticCurveTo(x, p.y - h + 0.1 * q, x - 0.12 * q, p.y - h); c.fill();
            }
            break;
        case 'candy':
        {
            // Lollipops.
            const col = ["#ff7fb0", "#7fe0ff", "#ffe06a", "#b48aff"][((n % 4) + 4) % 4];
            c.fillStyle = "#ffffff"; c.fillRect(p.x - 0.06 * q, p.y - 2 * q, 0.12 * q, 2 * q);
            const cy = p.y - 2.4 * q, r = 0.6 * q;
            const g = c.createRadialGradient(p.x - r * 0.4, cy - r * 0.4, r * 0.1, p.x, cy, r); g.addColorStop(0, "#ffffff"); g.addColorStop(0.35, col); g.addColorStop(1, Shade(col));
            c.fillStyle = g; c.beginPath(); c.arc(p.x, cy, r, 0, 7); c.fill();
            c.strokeStyle = "rgba(255,255,255,0.8)"; c.lineWidth = 0.08 * q; c.beginPath();
            for(let a = 0; a < 12; a += 0.25) { const rr = r * a / 12, x = p.x + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; if(a === 0) c.moveTo(x, y); else c.lineTo(x, y); }
            c.stroke();
            break;
        }
        case 'aqua':
        {
            // Pastel coral by the road.
            c.strokeStyle = ["#ff9ec4", "#ffc28a", "#c6a8ff"][((n % 3) + 3) % 3]; c.lineCap = "round"; c.lineWidth = Math.max(1, 0.14 * q);
            c.beginPath();
            const br = (x : number, y : number, a : number, l : number, d : number) : void =>
            {
                if(d === 0) return;
                const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l;
                c.moveTo(x, y); c.lineTo(x2, y2);
                br(x2, y2, a - 0.45, l * 0.7, d - 1); br(x2, y2, a + 0.45, l * 0.7, d - 1);
            };
            br(p.x, p.y, -Math.PI / 2, 0.55 * q, q > 8 ? 4 : 3);
            c.stroke();
            break;
        }
    }
}

function Balloon(ctx : CanvasRenderingContext2D, x : number, y : number, r : number, cols : string[]) : void
{
    ctx.save(); ctx.beginPath(); ctx.moveTo(x, y + r * 1.3); ctx.bezierCurveTo(x - r * 1.3, y + r * 0.4, x - r * 1.1, y - r * 1.1, x, y - r * 1.1); ctx.bezierCurveTo(x + r * 1.1, y - r * 1.1, x + r * 1.3, y + r * 0.4, x, y + r * 1.3); ctx.closePath(); ctx.clip();
    for(let i = 0; i < 6; i++) { ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(x - r * 1.2 + i * r * 0.4, y - r * 1.2, r * 0.4, r * 2.6); }
    const g = ctx.createLinearGradient(x - r, 0, x + r, 0); g.addColorStop(0, "rgba(255,255,255,0.35)"); g.addColorStop(0.5, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(80,40,80,0.2)"); ctx.fillStyle = g; ctx.fillRect(x - r * 1.3, y - r * 1.2, r * 2.6, r * 2.6);
    ctx.restore();
    ctx.strokeStyle = "rgba(90,70,90,0.6)"; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x - r * 0.3, y + r * 1.25); ctx.lineTo(x - r * 0.2, y + r * 1.7); ctx.moveTo(x + r * 0.3, y + r * 1.25); ctx.lineTo(x + r * 0.2, y + r * 1.7); ctx.stroke();
    ctx.fillStyle = "#a8785a"; ctx.fillRect(x - r * 0.25, y + r * 1.7, r * 0.5, r * 0.35);
}

function Jelly(ctx : CanvasRenderingContext2D, x : number, y : number, r : number, col : string, t : number) : void
{
    const g = ctx.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r); g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(0.5, col); g.addColorStop(1, "rgba(255,180,230,0.15)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.8, 0, Math.PI, 2 * Math.PI); ctx.quadraticCurveTo(x, y + r * 0.25, x - r, y); ctx.fill();
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.7;
    ctx.beginPath();
    for(let i = 0; i < 5; i++) { const tx = x - r * 0.7 + i * r * 0.35; ctx.moveTo(tx, y); for(let j = 1; j <= 6; j++) ctx.lineTo(tx + Math.sin(t * 2 + j + i) * 2, y + j * r * 0.35); }
    ctx.stroke();
    ctx.restore();
}

function Koi(ctx : CanvasRenderingContext2D, x : number, y : number, sz : number, dir : number, col : string, t : number) : void
{
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.ellipse(0, 0, sz, sz * 0.32, 0, 0, 7); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(sz * 0.3, -sz * 0.05, sz * 0.35, sz * 0.2, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(-sz * 0.35, sz * 0.03, sz * 0.25, sz * 0.15, 0, 0, 7); ctx.fill();
    const w = Math.sin(t * 6) * sz * 0.15;
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.moveTo(-sz * 0.9, 0); ctx.lineTo(-sz * 1.4, -sz * 0.35 + w); ctx.lineTo(-sz * 1.3, sz * 0.35 + w); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#3a2a4a"; ctx.beginPath(); ctx.arc(sz * 0.75, -sz * 0.06, sz * 0.05, 0, 7); ctx.fill();
    ctx.restore();
}
