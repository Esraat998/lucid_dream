// The night drive: drawNight and the round 2 set pieces from the mockups, fed by the Sim and the
// Route. Sky and sea slide with the bends; turns get a warning sign and chevron boards; tunnels
// rise out of a hillside and light everything sodium amber inside; the pier fair turns on the far
// shore; roadside strips bring gas stations, diners, arcades, drive-ins and motels. Adds what play
// needs: sparks on near misses, a puff on a crash, the blink while recovering, brighter tail
// lights while boosting, the ring on a stop's sign that you tap to pull in, the pump's neon tube.

import { Mulberry32 } from "../Rng";
import { FeatureKind, StopKind, type Building, type Feature } from "../Route";
import { CarState, PARK_DZ, SLEEP_LIGHT_OFF, StopPhase, type Sim } from "../Sim";
import {
    CAM, CarBodyPath, CarGeomAt, DrawGrain, DrawSky, LW, Mix, Neon, PaintCar, PalmPath, Project, PZ, Quad, QuadPath, RoundRect,
    Rows, WithTilt, type CarGeom, type Pt, type RoadFrame, type Row, type SkyArt, type View,
} from "./Airbrush";
import type { DriveCam } from "./DriveCam";
import { SkyEvents } from "./SkyEvents";
import { DUSK, LATE, NIGHT_TRAFFIC, PLAYER } from "./Palette";

const enum K { Palm, Lamp, Car, Player, Building, TurnSign, Chevron, Portal, TunnelSign, Tower, Block, WorkSign, Arrow, Cone, TrainCar, MeetCar, People, MeetLights }

interface Drawable { kind : K; x : number; z : number; paint : number; alpha : number; rot : number; ref : Building | Feature | null; }

export interface Spark { t0 : number; side : number; close : boolean; }
export interface Puff { t0 : number; x : number; z : number; }
export interface DriveFx { sparks : Spark[]; puffs : Puff[]; shake : number; }

// The tappable ring round a stop's sign, in logical units.
export interface Ring { show : boolean; x : number; y : number; r : number; }

export interface NightArt { dusk : SkyArt; late : SkyArt; grain : HTMLCanvasElement; }

const SPARK_TIME = 0.45;
const PUFF_TIME = 0.8;
const TUNNEL_W = 2.5, TUNNEL_H = 3.4;
const WALL = [118, 78, 43], ROOF = [59, 37, 22], WALL_FOG = [70, 36, 16];
const FAR = 130;
// Walls beside the road (downtown blocks, train cars) are drawn right up to the camera, so on wide
// screens they run off the edge instead of ending in a cut a little ahead.
const NEAR_WALL = 0.45;
const ROW_BRIDGE = 1, ROW_CITY = 2, ROW_TRAIN = 4, ROW_MEET = 8;

// Soft light helpers for the tunnel lamps, drawn with "lighter". Nothing in the tunnel has a hard
// edge across the road: an edge that steps with the road rows strobes as the road moves.
function Glow(ctx : CanvasRenderingContext2D, x : number, y : number, r : number, col : string, a : number) : void
{
    const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
// A flattened pool of light on the road.
function Pool(ctx : CanvasRenderingContext2D, x : number, y : number, r : number, col : string, a : number) : void
{
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.3); ctx.translate(-x, -y); Glow(ctx, x, y, r, col, a); ctx.restore();
}
// A lamp's reflection smeared down the polished road toward the camera: a soft streak with no edges.
function Smear(ctx : CanvasRenderingContext2D, x : number, y : number, q : number, col : string, a : number) : void
{
    const h = 0.8 * q;
    ctx.save(); ctx.translate(x, y + h * 0.35); ctx.scale(0.22, 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(-h, -h, h * 2, h * 2); ctx.restore();
}

const UNDERGLOW = ["#ff5aa5", "#5ff6ff", "#7dff9a", "#b48cff", "#ffe27a"];
const TOWER_H = 10.5, TOWER_GAP = 64;
const BLOCK_LEN = 11.5, BLOCK_GAP = 13;
// The train runs on its own track right of the road and falls slowly behind the car.
const TRAIN_X0 = 2.9, TRAIN_X1 = 4.5, TRAIN_CL = 6.2, TRAIN_CARS = 9, TRAIN_LEAD = 90, TRAIN_PACE = 0.6;
const BLOCK_TINTS = ["#2a1a4a", "#1e1a40", "#2c1838", "#1a2040"];
const CITY_SIGNS = ["HOTEL", "BAR", "CLUB", "DINER", "RADIO", "PIZZA", "DANCE"];
const CITY_COLS = ["#ff5aa5", "#5ff6ff", "#ffe27a", "#7dff9a", "#ff8f5a"];

export class NightPainter
{
    public ring : Ring = { show : false, x : 0, y : 0, r : 0 };
    public inTunnel : boolean = false;
    public sky : SkyEvents = new SkyEvents();
    public stormLevel : number = 0;    // how hard it is raining, for the rain sound

    private m_rows : Row[] = [];
    private m_list : Drawable[] = [];
    private m_tunnelList : Drawable[] = [];
    private m_pool : Drawable[] = [];
    private m_g : CarGeom = CarGeomAt(0, 0, 1);
    private m_p : Pt = { x : 0, y : 0, sc : 0 };
    private m_q : Pt = { x : 0, y : 0, sc : 0 };
    private m_late : number = 0;
    private m_rowFlags : number[] = [];
    private m_warm : number[] = [];
    private m_cool : number[] = [];
    private m_glows : number[] = [];
    private m_glowCols : string[] = [];

    public Paint(ctx : CanvasRenderingContext2D, v : View, art : NightArt, sim : Sim, cam : DriveCam, t : number, fx : DriveFx) : void
    {
        const s = cam.frame;
        this.m_late = Math.max(0, Math.min(1, (sim.worldT - 80) / 45));
        const R = Rows(s, this.m_rows);
        this.ring.show = false;
        this.flagRows(sim, R);
        this.m_glows.length = 0;
        this.m_glowCols.length = 0;

        ctx.save();
        if(fx.shake > 0)
        {
            const j = Mulberry32(Math.floor(t * 60));
            ctx.translate((j() - 0.5) * fx.shake, (j() - 0.5) * fx.shake);
        }

        // Inside a tunnel once its mouth has reached the camera.
        let zExit = -1;
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Tunnel) continue;
            const zs = f.start - sim.dist, ze = f.start + f.len - sim.dist;
            if(zs <= 2.4 && ze > 2.4) { zExit = ze; break; }
        }
        this.inTunnel = zExit > 0;

        if(zExit < 0) this.paintOutside(ctx, v, art, sim, s, R, cam, t, 0);
        else if(zExit > FAR) this.paintTunnel(ctx, v, sim, s, R, 0, Infinity, cam);
        else
        {
            this.paintOutside(ctx, v, art, sim, s, R, cam, t, zExit);
            // The exit shows the night through a hole in the tunnel.
            const e = Project(s, 0, zExit, this.m_q);
            ctx.save();
            ctx.beginPath();
            ctx.rect(v.x0 - 20, v.y0 - 20, v.x1 - v.x0 + 40, v.y1 - v.y0 + 40);
            const hx0 = e.x - TUNNEL_W * e.sc, hx1 = e.x + TUNNEL_W * e.sc, hy0 = e.y - TUNNEL_H * e.sc;
            ctx.moveTo(hx0, hy0); ctx.lineTo(hx0, e.y); ctx.lineTo(hx1, e.y); ctx.lineTo(hx1, hy0); ctx.closePath();
            ctx.clip("evenodd");
            this.paintTunnel(ctx, v, sim, s, R, 0, zExit, cam);
            ctx.restore();
        }

        this.paintStorm(ctx, v, sim, s, t);
        this.paintRing(ctx, v, t);
        this.paintPuffs(ctx, s, t, fx);
        this.paintSparks(ctx, s, sim.x, t, fx);
        DrawGrain(ctx, v, art.grain, this.inTunnel ? 0.1 : 0.09);
        ctx.restore();
    }

    // ---- outside --------------------------------------------------------------------------------

    private paintOutside(ctx : CanvasRenderingContext2D, v : View, art : NightArt, sim : Sim, s : RoadFrame, R : Row[], cam : DriveCam, t : number, minZ : number) : void
    {
        const late = this.m_late, shift = cam.shift, hy = CAM.hy;
        if(late < 1) DrawSky(ctx, art.dusk, shift);
        if(late > 0) { ctx.save(); ctx.globalAlpha = late; DrawSky(ctx, art.late, shift); ctx.restore(); }
        this.sky.PaintSkyBack(ctx, v, sim, shift, t, late);
        this.paintSkyline(ctx, sim, shift);
        this.sky.PaintSky(ctx, v, sim, shift, t);

        const sea = ctx.createLinearGradient(0, hy, 0, CAM.h);
        sea.addColorStop(0, Mix(DUSK.sea[0], LATE.sea[0], late)); sea.addColorStop(0.25, Mix(DUSK.sea[1], LATE.sea[1], late)); sea.addColorStop(1, Mix(DUSK.sea[2], LATE.sea[2], late));
        ctx.fillStyle = sea; ctx.fillRect(v.x0 - 8, hy, v.x1 - v.x0 + 16, v.y1 - hy + 8);
        this.paintGlints(ctx, v, hy, LW * 0.3 + (LW * 0.72 - LW * 0.3) * late + shift, late, t);

        this.sky.PaintSea(ctx, v, sim, s, R, shift, t);

        // The pier fair on the far shore, while a pier stretch is in view.
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Pier) continue;
            const z = f.start + f.len * 0.5 - sim.dist;
            if(z > 80 && z < 460) this.paintFair(ctx, v, s, z, t);
        }

        const sand = ctx.createLinearGradient(0, hy, 0, CAM.h);
        sand.addColorStop(0, Mix(DUSK.sand[0], LATE.sand[0], late)); sand.addColorStop(1, Mix(DUSK.sand[1], LATE.sand[1], late));
        ctx.fillStyle = sand; this.paintSand(ctx, v, R);
        this.paintGround(ctx, v, R);

        // Road
        const rumble = Mix(DUSK.rumble, LATE.rumble, late);
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i];
            ctx.fillStyle = b.idx % 2 ? DUSK.road[0] : DUSK.road[1]; Quad(ctx, a, b, -1.8, 1.8);
            ctx.fillStyle = b.idx % 2 ? rumble : DUSK.rumblePale; Quad(ctx, a, b, -1.98, -1.8); Quad(ctx, a, b, 1.8, 1.98);
        }
        const sheen = ctx.createLinearGradient(0, hy, 0, CAM.h);
        sheen.addColorStop(0, `rgba(255,150,120,${0.35 * (1 - late * 0.6)})`); sheen.addColorStop(0.3, "rgba(255,120,170,0.06)"); sheen.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = sheen; ctx.beginPath(); ctx.moveTo(R[0].cx - 1.8 * R[0].sc, R[0].y);
        for(const r of R) ctx.lineTo(r.cx - 1.8 * r.sc, r.y);
        for(let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i].cx + 1.8 * R[i].sc, R[i].y);
        ctx.fill();
        // Lane dashes in one path, so the glow is one blur rather than one per dash.
        ctx.save(); ctx.shadowColor = Mix(DUSK.dashGlow, LATE.dashGlow, late); ctx.shadowBlur = 8 * v.k; ctx.fillStyle = DUSK.dash;
        ctx.beginPath();
        for(let i = 1; i < R.length; i++) { const a = R[i - 1], b = R[i]; if(b.idx % 2) continue; QuadPath(ctx, a, b, -0.6, -0.55); QuadPath(ctx, a, b, 0.55, 0.6); }
        ctx.fill();
        ctx.restore();

        this.paintCables(ctx, sim, s);
        const list = this.collect(sim, minZ);
        const palm = Mix(DUSK.palm, LATE.palm, late);
        for(const o of list) this.paintObject(ctx, v, sim, s, cam, o, palm, t);
        this.paintCityGlow(ctx);
        this.sky.PaintOver(ctx, v, sim, s, t);
    }

    private collect(sim : Sim, minZ : number) : Drawable[]
    {
        const list = this.m_list, pool = this.m_pool, dist = sim.dist, route = sim.route;
        for(const d of list) pool.push(d);
        list.length = 0;
        const add = (kind : K, x : number, z : number, ref : Building | Feature | null = null, paint = 0, alpha = 1, rot = 0) =>
        {
            // Things beside the road stay until they are behind the camera (wide screens still see
            // them close by); things on the road go a little earlier.
            const near = kind === K.Block || kind === K.TrainCar || (Math.abs(x) >= 2 && kind !== K.Player) ? NEAR_WALL : 1.7;
            if(z < Math.max(near, minZ) || z > 125) return;
            const d = pool.pop() ?? { kind, x, z, paint, alpha, rot, ref };
            d.kind = kind; d.x = x; d.z = z; d.paint = paint; d.alpha = alpha; d.rot = rot; d.ref = ref;
            list.push(d);
        };

        // Roadside props sit at fixed world distances; what stands there depends on the stretch.
        const props = (kind : K, x : number, period : number, phase : number, where : 'open' | 'strip' | 'any') =>
        {
            for(let k = Math.ceil((dist + NEAR_WALL - phase) / period); ; k++)
            {
                const d = phase + period * k, z = d - dist;
                if(z > 125) break;
                if(route.At(FeatureKind.Tunnel, d) || route.At(FeatureKind.Bridge, d) || route.At(FeatureKind.City, d)) continue;
                if(x > 0 && (route.At(FeatureKind.Train, d + 50) || route.At(FeatureKind.Meet, d))) continue;
                const strip = route.At(FeatureKind.Strip, d) !== null;
                if((where === 'open' && strip) || (where === 'strip' && !strip)) continue;
                const bend = route.At(FeatureKind.Bend, d);
                // Chevron boards stand on the outside of a bend; nothing else crowds them.
                if(bend && ((bend.dir > 0 && x < 0) || (bend.dir < 0 && x > 0 && x < 3.5))) continue;
                add(kind, x, z);
            }
        };
        props(K.Palm, 2.9, 9, 2, 'open'); props(K.Palm, 4.3, 11, 7, 'open'); props(K.Lamp, -2.25, 8, 4, 'any');
        props(K.Palm, 6.6, 13, 5, 'strip');

        for(const f of route.features)
        {
            switch(f.kind)
            {
                case FeatureKind.Bend:
                    add(K.TurnSign, 2.7, f.start - 45 - dist, f);
                    for(let d = f.start + 3; d < f.start + f.len; d += 3.5) add(K.Chevron, -f.dir * 2.45, d - dist, f);
                    break;
                case FeatureKind.Tunnel:
                    add(K.TunnelSign, 2.7, f.start - 60 - dist, f);
                    if(f.start - dist > 2.4) add(K.Portal, 0, f.start - dist, f);
                    break;
                case FeatureKind.Strip:
                    for(const b of f.buildings) add(K.Building, b.x, b.d - dist, b);
                    break;
                case FeatureKind.Bridge:
                    for(let d = f.start + 16; d < f.start + f.len - 8; d += TOWER_GAP) add(K.Tower, 0, d - dist, f);
                    break;
                case FeatureKind.City:
                {
                    for(const b of f.buildings) add(K.Building, b.x, b.d - dist, b);
                    for(const side of [-1, 1])
                    {
                        for(let k = 0; ; k++)
                        {
                            const b0 = f.start + k * BLOCK_GAP + (side > 0 ? 6 : 0), b1 = b0 + BLOCK_LEN;
                            if(b1 > f.start + f.len) break;
                            const z0 = b0 - dist, z1 = b1 - dist;
                            if(z1 < NEAR_WALL + 0.1 || z0 > 125) continue;
                            // Room on the right for the city's gas station and motel.
                            let clear = true;
                            if(side > 0) for(const bb of f.buildings) if(b0 < bb.d + 12 && b1 > bb.d - 20) clear = false;
                            if(!clear) continue;
                            const id = k * 2 + (side > 0 ? 1 : 0) + (Math.floor(f.start) % 97) * 7;
                            add(K.Block, side * 3.4, Math.max(z0, NEAR_WALL), f, id, 9 + Mulberry32(id)() * 16, z1);
                        }
                    }
                    break;
                }
                case FeatureKind.Works:
                {
                    add(K.WorkSign, 2.7, f.start - 60 - dist, f);
                    add(K.Arrow, 1.15, f.start - 1 - dist, f);
                    const first = f.start - 1 + Math.max(0, Math.ceil((dist + 1.7 - f.start + 1) / 3.2)) * 3.2;
                    for(let d = first; d < f.start + f.len; d += 3.2)
                    {
                        if(d - dist > 125) break;
                        const u = (d - f.start) / 12;
                        add(K.Cone, u < 1 ? 1.75 - Math.max(0, u) * 1.13 : 0.62, d - dist, f, 0, d);
                    }
                    break;
                }
                case FeatureKind.Meet:
                {
                    // Four rows of parked cars across the lot, a few gaps, people by some of them.
                    let id = 0;
                    for(let row = 0; row < 5; row++)
                    {
                        const zr = f.start + 10 + row * 16;
                        for(let x = 2.8; x < 8.2; x += 1.3)
                        {
                            const me = id++;
                            if((me * 7 + row) % 6 === 0) continue;
                            add(K.MeetCar, x, zr - dist, f, me);
                            if(me % 3 === 1) add(K.People, x + 0.62, zr - 1.1 - dist, f, me);
                        }
                    }
                    add(K.MeetLights, 2.4, f.start + 6 - dist, f);
                    break;
                }
                case FeatureKind.Train:
                {
                    const head = f.start + TRAIN_LEAD + (dist - f.start) * TRAIN_PACE;
                    for(let i = 0; i < TRAIN_CARS; i++)
                    {
                        const cb = head - i * (TRAIN_CL + 0.6), ca = cb - TRAIN_CL;
                        if(ca < f.start - 50 || cb > f.start + f.len) continue;
                        const za = ca - dist, zb = cb - dist;
                        if(zb < NEAR_WALL + 0.1 || za > 125) continue;
                        const zn = Math.max(za, NEAR_WALL);
                        add(K.TrainCar, TRAIN_X0, zn, f, i, zn - za, zb);
                    }
                    break;
                }
            }
        }

        for(const c of sim.cars)
        {
            if(c.z < 1.6 || c.z > 66 || c.z < minZ) continue;
            if(c.state === CarState.Knocked) add(K.Car, c.x, c.z, null, c.paint, Math.max(0, 1 - c.knockT / 0.7), c.knockV * 0.05 * c.knockT * 6);
            else add(K.Car, c.x, c.z, null, c.paint);
        }
        if(minZ <= 0) add(K.Player, sim.x, PZ);
        list.sort((a, b) => b.z - a.z || (a.kind === K.Player ? 1 : -1));
        return list;
    }

    private paintObject(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, cam : DriveCam, o : Drawable, palm : string, t : number) : void
    {
        const p = Project(s, o.x, o.z, this.m_p);
        switch(o.kind)
        {
            case K.Palm: ctx.strokeStyle = palm; PalmPath(ctx, p.x, p.y, p.sc, 0.16 * p.sc, 0.13 * p.sc); break;
            case K.Lamp: this.paintLamp(ctx, v, p); break;
            case K.Car:
            {
                const g = CarGeomAt(p.x, p.y, 0.9 * p.sc, this.m_g), col = NIGHT_TRAFFIC[o.paint];
                if(o.alpha < 1 || o.rot !== 0)
                {
                    ctx.save(); ctx.globalAlpha = o.alpha;
                    WithTilt(ctx, g, o.rot, () => PaintCar(ctx, v, g, col[0], col[1]));
                    ctx.restore();
                }
                else PaintCar(ctx, v, g, col[0], col[1]);
                break;
            }
            case K.Player: this.paintPlayer(ctx, v, sim, s, cam, p, t); break;
            case K.TurnSign: BigTurnSign(ctx, v, p, (o.ref as Feature).dir); break;
            case K.Chevron: Chevron(ctx, v, p, (o.ref as Feature).dir); break;
            case K.Portal:
            {
                // The real inside shows through the mouth, so the road ahead reads before the car is in.
                const f = o.ref as Feature, px = p.x, py = p.y, q = p.sc;
                Portal(ctx, v, p);
                ctx.save(); PortalArch(ctx, px, py, q); ctx.closePath(); ctx.clip();
                this.paintTunnel(ctx, v, sim, s, this.m_rows, o.z, f.start + f.len - sim.dist, cam);
                ctx.restore();
                PortalRim(ctx, px, py, q);
                break;
            }
            case K.TunnelSign: TunnelSign(ctx, p); break;
            case K.Tower: this.paintTower(ctx, s, o.z, t); break;
            case K.Block: this.paintBlock(ctx, v, s, o, t); break;
            case K.WorkSign: this.paintWorkSign(ctx, p); break;
            case K.Arrow: this.paintArrowBoard(ctx, p, t); break;
            case K.Cone: this.paintCone(ctx, p, t, o.alpha); break;
            case K.TrainCar: this.paintTrainCar(ctx, s, o); break;
            case K.MeetCar: this.paintMeetCar(ctx, v, s, o, t); break;
            case K.People:
            {
                const q = p.sc;
                ctx.fillStyle = "#0c0616";
                for(const dx of [0, 0.35]) { ctx.fillRect(p.x + dx * q - 0.1 * q, p.y - 0.85 * q, 0.2 * q, 0.85 * q); ctx.beginPath(); ctx.arc(p.x + dx * q, p.y - 0.97 * q, 0.12 * q, 0, 7); ctx.fill(); }
                break;
            }
            case K.MeetLights: this.paintMeetLights(ctx, v, s, o.ref as Feature, sim.dist); break;
            case K.Building: this.paintBuilding(ctx, v, sim, s, o.ref as Building, p, t); break;
        }
    }

    private paintPlayer(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, cam : DriveCam, p : Pt, t : number) : void
    {
        const g = CarGeomAt(p.x, p.y, 0.9 * p.sc, this.m_g);
        // At the pump: the glow ring fills round the car and light runs down the hose.
        const st = sim.stopRef;
        const pumping = sim.stop === StopPhase.Parked && st !== null && st.kind === StopKind.Gas;
        if(pumping)
        {
            this.paintFillRing(ctx, v, p, sim.fuel, t);
            const pump = Project(s, st.x - 0.3, PZ + PARK_DZ, this.m_q);
            const ax = pump.x, ay = pump.y - 0.7 * pump.sc, cx = g.r + 0.15 * p.sc, cy = g.y - 0.1 * p.sc, bx = g.r - 0.05 * p.sc, by = g.y - g.h * 0.35;
            ctx.save(); ctx.strokeStyle = "#0a0614"; ctx.lineWidth = Math.max(1.5, 0.05 * p.sc); ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke();
            ctx.restore();
            if(sim.fuel < 1) this.paintHoseDrops(ctx, ax, ay, cx, cy, bx, by, sim.fuel, t);
        }
        const blink = sim.invuln > 0 && Math.floor(sim.invuln * 12) % 2 === 0;
        ctx.save(); if(blink) ctx.globalAlpha = 0.4;
        WithTilt(ctx, g, cam.tilt, () => PaintCar(ctx, v, g, PLAYER[0], PLAYER[1], sim.boostT > 0 ? 1.9 : sim.outOfGas ? 0.5 : 1));
        ctx.restore();
        if(pumping && sim.fuel >= 1)
        {
            ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.35 + 0.25 * Math.sin(t * 5);
            ctx.shadowColor = "#5ff6ff"; ctx.shadowBlur = 16 * v.k; ctx.strokeStyle = "#5ff6ff"; ctx.lineWidth = 2; CarBodyPath(ctx, g); ctx.stroke();
            ctx.restore();
            Neon(ctx, v, "FULL TANK", p.x, p.y + 0.24 * p.sc + 18, 13, "#5ff6ff");
        }
    }

    private paintLamp(ctx : CanvasRenderingContext2D, v : View, p : Pt) : void
    {
        ctx.strokeStyle = DUSK.lampPost; ctx.lineWidth = Math.max(1 / v.k, 0.07 * p.sc);
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - 2.4 * p.sc); ctx.lineTo(p.x + 0.5 * p.sc, p.y - 2.4 * p.sc); ctx.stroke();
        const lx = p.x + 0.45 * p.sc, ly = p.y - 2.35 * p.sc;
        const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, 0.7 * p.sc);
        if(this.m_late > 0.5) { lg.addColorStop(0, "rgba(255,236,190,0.95)"); lg.addColorStop(1, "rgba(200,170,255,0)"); }
        else { lg.addColorStop(0, "rgba(255,230,170,0.95)"); lg.addColorStop(1, "rgba(255,150,120,0)"); }
        ctx.fillStyle = lg; ctx.fillRect(p.x - 0.3 * p.sc, p.y - 3.1 * p.sc, 1.5 * p.sc, 1.5 * p.sc);
    }

    private paintBuilding(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, b : Building, p : Pt, t : number) : void
    {
        // Mostly off to the right once close.
        if(p.x - 4 * p.sc > v.x1) return;
        const st = sim.stopRef, here = st !== null && st.d === b.d && sim.stop !== StopPhase.None;
        switch(b.kind)
        {
            case 'sign': FuelSign(ctx, p); break;
            case 'diner': Diner(ctx, v, p, t); break;
            case 'arcade': Arcade(ctx, v, p, t); break;
            case 'drivein': DriveIn(ctx, v, p, t); break;
            case 'video': Video(ctx, v, p, t); break;
            case 'gas':
                Gas(ctx, v, p);
                break;
            case 'motel':
                Motel(ctx, v, p, t, here && sim.stop === StopPhase.Sleep && sim.stopT < SLEEP_LIGHT_OFF);
                break;
        }
        // The stop on offer: a ring round its sign.
        const o = sim.offer;
        if(o && o.d === b.d)
        {
            const q = p.sc;
            const cx = o.kind === StopKind.Gas ? p.x - 2.55 * q : p.x - 1.15 * q, cy = o.kind === StopKind.Gas ? p.y - 4.35 * q : p.y - 4.1 * q;
            this.ring.show = true; this.ring.x = cx; this.ring.y = cy; this.ring.r = Math.max(18, (o.kind === StopKind.Gas ? 1.1 : 1.6) * q);
        }
        void s;
    }

    private paintRing(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        const r = this.ring;
        if(!r.show) return;
        const pulse = 1 + 0.08 * Math.sin(t * 6);
        ctx.save(); ctx.shadowColor = "#fff0a8"; ctx.shadowBlur = 12 * v.k; ctx.strokeStyle = "#fff0a8"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r * pulse, 0, 7); ctx.stroke(); ctx.restore();
    }

    private paintGlints(ctx : CanvasRenderingContext2D, v : View, hy : number, sx : number, late : number, t : number) : void
    {
        // The mockup's ctx.filter blur, which Safari lacks, done by an offset shadow.
        const gl = Mulberry32(Math.floor(t * 6));
        ctx.save();
        const off = 4000;
        ctx.shadowOffsetX = off * v.k;
        ctx.shadowBlur = 2.4 * v.k;
        const r0 = DUSK.glint[0] + (LATE.glint[0] - DUSK.glint[0]) * late;
        const g0 = DUSK.glint[1] + (LATE.glint[1] - DUSK.glint[1]) * late;
        const b0 = DUSK.glint[2] + (LATE.glint[2] - DUSK.glint[2]) * late;
        for(let i = 0; i < 26; i++)
        {
            const y = hy + 3 + Math.pow(i / 26, 1.7) * 220, spread = 18 + i * 3.4;
            const col = `rgba(${Math.round(r0)},${Math.round(g0 - i * 4 * (1 - late))},${Math.round(b0 - i * 2 * (1 - late))},${(0.75 - i * 0.022) * (1 - late * 0.2)})`;
            ctx.shadowColor = col; ctx.fillStyle = col;
            ctx.fillRect(sx - spread * gl() - 4 - off, y, spread * (0.5 + gl()), 1.4 + i * 0.07);
        }
        ctx.restore();
    }

    // drawFair from the mockup, placed far out over the water so it drifts past as a real one
    // would: small and near the middle first, bigger and further left as the car comes level.
    private paintFair(ctx : CanvasRenderingContext2D, v : View, s : RoadFrame, z : number, t : number) : void
    {
        const p = Project(s, -46, z, this.m_q);
        const m = p.sc * 24.5 / 56;
        const cx = p.x, base = p.y, r = 56 * m, cy = base - 68 * m;
        if(cx + 170 * m < v.x0 || cx - 90 * m > v.x1) return;
        ctx.save();
        // Fades in far off and out before it grows big enough to crowd the HUD.
        ctx.globalAlpha = Math.min(1, (460 - z) / 70, (z - 80) / 50);
        ctx.strokeStyle = "#1a0a2a"; ctx.lineWidth = Math.max(0.6, 3 * m);
        ctx.beginPath(); ctx.moveTo(cx - 30 * m, base); ctx.lineTo(cx, cy); ctx.lineTo(cx + 30 * m, base); ctx.stroke();
        ctx.lineWidth = Math.max(0.5, 2 * m); ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
        ctx.lineWidth = Math.max(0.4, m);
        const rot = t * 0.25;
        ctx.beginPath();
        for(let i = 0; i < 12; i++) { const a = rot + i * Math.PI / 6; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
        ctx.stroke();
        ctx.fillStyle = "#1a0a2a";
        for(let i = 0; i < 12; i++) { const a = rot + i * Math.PI / 6; ctx.fillRect(cx + Math.cos(a) * r - 3 * m, cy + Math.sin(a) * r, 6 * m, 5 * m); }
        ctx.globalCompositeOperation = "lighter";
        const br = 5 * m;
        for(let i = 0; i < 36; i++)
        {
            const a = rot + i * Math.PI / 18, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
            const on = (i + Math.floor(t * 6)) % 3 !== 0;
            const g = ctx.createRadialGradient(x, y, 0, x, y, on ? br : br * 0.6);
            g.addColorStop(0, i % 2 ? "rgba(255,230,160,0.95)" : "rgba(255,140,200,0.95)"); g.addColorStop(1, "rgba(255,120,160,0)");
            ctx.fillStyle = g; ctx.fillRect(x - br, y - br, br * 2, br * 2);
        }
        ctx.globalCompositeOperation = "source-over";
        // Wooden coaster lattice beside the wheel.
        ctx.strokeStyle = "#1a0a2a"; ctx.lineWidth = Math.max(0.4, 1.2 * m);
        const cy2 = (x : number) => base - 28 * m - Math.sin((x - cx) / m * 0.05) * 14 * m - (x - cx - 40 * m) * 0.05;
        ctx.beginPath();
        for(let x = cx + 40 * m; x < cx + 150 * m; x += 2 * m) { if(x === cx + 40 * m) ctx.moveTo(x, cy2(x)); else ctx.lineTo(x, cy2(x)); }
        for(let x = cx + 40 * m; x < cx + 150 * m; x += 7 * m) { ctx.moveTo(x, cy2(x)); ctx.lineTo(x, base - 4 * m); }
        ctx.stroke();
        // Pier deck with lights.
        ctx.fillStyle = "#14061f"; ctx.fillRect(cx - 80 * m, base - 4 * m, 200 * m, 4 * m);
        for(let i = 0; i < 10; i++)
        {
            const x = cx - 70 * m + i * 20 * m;
            ctx.fillStyle = "#14061f"; ctx.fillRect(x, base, 2 * m, 8 * m);
            const g = ctx.createRadialGradient(x, base - 10 * m, 0, x, base - 10 * m, 6 * m); g.addColorStop(0, "rgba(255,230,170,0.9)"); g.addColorStop(1, "rgba(255,150,120,0)");
            ctx.fillStyle = g; ctx.fillRect(x - 6 * m, base - 16 * m, 12 * m, 12 * m);
        }
        ctx.restore();
    }

    // ---- inside a tunnel --------------------------------------------------------------------------

    // Draws the tunnel's inside between depths zMin and zMax: the whole screen once the car is in,
    // or only what shows through the mouth while it comes up (the caller clips to the arch).
    private paintTunnel(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, R : Row[], zMin : number, zMax : number, cam : DriveCam) : void
    {
        const W = TUNNEL_W, H = TUNNEL_H;
        const inside = zMin <= PZ;
        // Far end: the lamp rows run together into a glow round the vanishing point.
        const vp = R[0], vx = vp.cx, vy = vp.y - H * 0.5 * vp.sc;
        const far = ctx.createRadialGradient(vx, vy, 0, vx, vy, 90);
        far.addColorStop(0, "#a85e22"); far.addColorStop(0.25, "#4e2610"); far.addColorStop(1, "#160a06");
        ctx.fillStyle = far; ctx.fillRect(v.x0 - 10, v.y0 - 10, v.x1 - v.x0 + 20, v.y1 - v.y0 + 20);

        const ty = (r : Row) => r.y - H * r.sc;
        const wall = (a : Row, b : Row, side : number, y0 : number, y1 : number) =>
        {
            ctx.beginPath();
            ctx.moveTo(a.cx + side * W * a.sc, a.y - y0 * a.sc); ctx.lineTo(a.cx + side * W * a.sc, a.y - y1 * a.sc);
            ctx.lineTo(b.cx + side * W * b.sc, b.y - y1 * b.sc); ctx.lineTo(b.cx + side * W * b.sc, b.y - y0 * b.sc);
            ctx.closePath(); ctx.fill();
        };
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i];
            if(b.z > zMax || a.z < zMin) continue;
            // Evenly lit all the way along (the lamps' own glows do the rest), fading only a little
            // with distance. Rows of alternating shades read as boxes sliding at the camera.
            const fog = Math.min(0.75, a.z / (FAR * 1.5));
            const ch = (j : number) => Math.round(WALL[j] * (1 - fog) + WALL_FOG[j] * fog);
            const rf = (j : number) => Math.round(ROOF[j] * (1 - fog) + WALL_FOG[j] * 0.62 * fog);
            for(const side of [-1, 1])
            {
                ctx.fillStyle = `rgb(${ch(0)},${ch(1)},${ch(2)})`; wall(a, b, side, 0, H);
                // Tiled band at shoulder height and a dark kerb along the foot of the wall.
                ctx.fillStyle = `rgba(255,232,190,${0.16 * (1 - fog)})`; wall(a, b, side, 0.75, 1.15);
                ctx.fillStyle = "rgba(10,6,8,0.55)"; wall(a, b, side, 0, 0.22);
            }
            // Roof panels with a seam at each.
            ctx.fillStyle = `rgb(${rf(0)},${rf(1)},${rf(2)})`;
            ctx.beginPath(); ctx.moveTo(a.cx - W * a.sc, ty(a)); ctx.lineTo(a.cx + W * a.sc, ty(a)); ctx.lineTo(b.cx + W * b.sc, ty(b)); ctx.lineTo(b.cx - W * b.sc, ty(b)); ctx.closePath(); ctx.fill();
            ctx.fillStyle = `rgba(8,4,6,${0.5 * (1 - fog)})`;
            ctx.fillRect(b.cx - W * b.sc, ty(b) - 0.02 * b.sc, W * 2 * b.sc, Math.max(1, 0.05 * b.sc));
            ctx.fillStyle = "#36251b"; Quad(ctx, a, b, -1.8, 1.8);
            ctx.fillStyle = "#463224"; Quad(ctx, a, b, -W, -1.8); Quad(ctx, a, b, 1.8, W);
            ctx.fillStyle = "#f0d49a"; Quad(ctx, a, b, -1.86, -1.8); Quad(ctx, a, b, 1.8, 1.86);
            if(b.idx % 2 === 0) { ctx.fillStyle = "#f4d8a0"; Quad(ctx, a, b, -0.6, -0.55); Quad(ctx, a, b, 0.55, 0.6); }
        }

        // Fittings at fixed rows along the tunnel: jet fans hung from the roof, green emergency
        // signs and blue phone boxes on the walls.
        for(let i = 1; i < R.length; i++)
        {
            const r = R[i];
            if(r.z > zMax || r.z < zMin || r.z < 2) continue;
            const q = r.sc;
            if(r.idx % 16 === 0)
            {
                for(const side of [-1, 1])
                {
                    const x = r.cx + side * 0.9 * q, y = r.y - (H - 0.45) * q;
                    ctx.fillStyle = "#2a1a12"; ctx.fillRect(x - 0.05 * q, r.y - H * q, 0.1 * q, 0.2 * q);
                    ctx.fillStyle = "#5a4030"; ctx.beginPath(); ctx.ellipse(x, y, 0.42 * q, 0.3 * q, 0, 0, 7); ctx.fill();
                    ctx.fillStyle = "#1a0e08"; ctx.beginPath(); ctx.ellipse(x, y, 0.3 * q, 0.2 * q, 0, 0, 7); ctx.fill();
                    ctx.strokeStyle = "#6a5040"; ctx.lineWidth = Math.max(1, 0.04 * q);
                    ctx.beginPath(); ctx.moveTo(x - 0.28 * q, y); ctx.lineTo(x + 0.28 * q, y); ctx.moveTo(x, y - 0.18 * q); ctx.lineTo(x, y + 0.18 * q); ctx.stroke();
                }
            }
            if(r.idx % 22 === 7)
            {
                const x = r.cx + (W - 0.02) * q, y = r.y - 1.9 * q;
                ctx.fillStyle = "#1fd07a"; ctx.fillRect(x - 0.34 * q, y, 0.3 * q, 0.22 * q);
                ctx.fillStyle = "#eafff2"; ctx.fillRect(x - 0.3 * q, y + 0.06 * q, 0.1 * q, 0.1 * q);
            }
            if(r.idx % 22 === 18)
            {
                const x = r.cx - (W - 0.02) * q, y = r.y - 1.5 * q;
                ctx.fillStyle = "#2a6ad8"; ctx.fillRect(x, y, 0.32 * q, 0.5 * q);
                ctx.fillStyle = "#cfe0ff"; ctx.fillRect(x + 0.08 * q, y + 0.08 * q, 0.16 * q, 0.1 * q);
            }
        }

        // Traffic inside, then the player.
        const list = this.m_tunnelList, pool = this.m_pool;
        for(const d of list) pool.push(d);
        list.length = 0;
        for(const c of sim.cars)
        {
            if(c.z < 1.6 || c.z >= zMax || c.z <= zMin || c.z > 66) continue;
            const d = pool.pop() ?? { kind : K.Car, x : 0, z : 0, paint : 0, alpha : 1, rot : 0, ref : null };
            d.kind = K.Car; d.x = c.x; d.z = c.z; d.paint = c.paint; d.ref = null;
            d.alpha = c.state === CarState.Knocked ? Math.max(0, 1 - c.knockT / 0.7) : 1;
            d.rot = c.state === CarState.Knocked ? c.knockV * 0.05 * c.knockT * 6 : 0;
            list.push(d);
        }
        if(inside)
        {
            const pd = pool.pop() ?? { kind : K.Player, x : 0, z : 0, paint : 0, alpha : 1, rot : 0, ref : null };
            pd.kind = K.Player; pd.x = sim.x; pd.z = PZ; pd.ref = null; list.push(pd);
        }
        list.sort((a, b) => b.z - a.z || (a.kind === K.Player ? 1 : -1));
        for(const o of list) this.paintObject(ctx, v, sim, s, cam, o, "#000", 0);

        // Sodium light turns every colour amber.
        ctx.save(); ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = "#ffb868"; ctx.fillRect(v.x0 - 10, v.y0 - 10, v.x1 - v.x0 + 20, v.y1 - v.y0 + 20); ctx.restore();

        ctx.save(); ctx.globalCompositeOperation = "lighter";
        this.lampsSodium(ctx, R, zMin, zMax);
        // Tail lights paint the road red behind each car.
        for(const c of sim.cars)
        {
            if(c.z < 2 || c.z >= zMax || c.z <= zMin || c.z > 66 || c.state !== CarState.Live) continue;
            const p = Project(s, c.x, c.z - 0.3, this.m_q), q = p.sc;
            const tg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 1.1 * q); tg.addColorStop(0, "rgba(255,40,60,0.35)"); tg.addColorStop(1, "rgba(255,20,40,0)");
            ctx.fillStyle = tg; ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, 0.35); ctx.translate(-p.x, -p.y); ctx.fillRect(p.x - 1.1 * q, p.y - 1.1 * q, 2.2 * q, 2.2 * q); ctx.restore();
        }
        if(inside)
        {
            // Each lamp passing overhead washes over the car, and the tunnel breathes with it.
            const per = 6, ph = (((s.offset % per) + per) % per) / per;
            const sweep = 0.5 + 0.5 * Math.cos(ph * Math.PI * 2);
            ctx.fillStyle = `rgba(255,150,50,${0.07 * sweep})`; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
            const pp = Project(s, sim.x, PZ, this.m_q), g = CarGeomAt(pp.x, pp.y, 0.9 * pp.sc, this.m_g);
            const by = g.rt + (g.y - g.rt) * ph;
            const band = ctx.createLinearGradient(0, by - g.h * 0.3, 0, by + g.h * 0.3);
            band.addColorStop(0, `rgba(255,200,130,0)`); band.addColorStop(0.5, `rgba(255,200,130,${0.32 * sweep})`); band.addColorStop(1, `rgba(255,200,130,0)`);
            ctx.save(); CarBodyPath(ctx, g); ctx.clip(); ctx.fillStyle = band; ctx.fillRect(g.l, by - g.h * 0.3, g.w, g.h * 0.6); ctx.restore();
        }
        ctx.restore();
    }

    // Rows of amber tubes high on both walls, a pool of light on the road under each and a long
    // smeared reflection in the polished asphalt.
    private lampsSodium(ctx : CanvasRenderingContext2D, R : Row[], zMin : number, zMax : number) : void
    {
        const W = TUNNEL_W, H = TUNNEL_H;
        for(let i = 1; i < R.length; i++)
        {
            const r = R[i];
            if(r.idx % 2 || r.z > zMax || r.z < zMin) continue;
            const q = r.sc, fade = 1 - Math.min(0.82, r.z / FAR);
            for(const side of [-1, 1])
            {
                const x = r.cx + side * (W - 0.1) * q, y = r.y - (H - 0.35) * q, w = 0.3 * q;
                const glow = ctx.createRadialGradient(x, y, 0, x, y, 1.5 * q); glow.addColorStop(0, `rgba(255,170,60,${0.55 * fade})`); glow.addColorStop(1, "rgba(255,120,20,0)");
                ctx.fillStyle = glow; ctx.fillRect(x - 1.5 * q, y - 1.5 * q, 3 * q, 3 * q);
                ctx.fillStyle = `rgba(255,232,180,${fade})`; ctx.fillRect(x - w, y - w * 0.28, w * 2, w * 0.56);
                Pool(ctx, r.cx + side * 1.3 * q, r.y, 1.3 * q, `255,150,60`, 0.18 * fade);
                if(r.z > 8) Smear(ctx, r.cx + side * 1.6 * q, r.y, q, `255,200,120`, 0.12 * fade);
            }
        }
    }

    // ---- set pieces: bridge, downtown, roadworks, train, storm ------------------------------------

    // What each road row runs through, for the ground under it. Filled once a frame.
    private flagRows(sim : Sim, R : Row[]) : void
    {
        const f = this.m_rowFlags;
        f.length = R.length;
        const route = sim.route;
        for(let i = 0; i < R.length; i++)
        {
            const d = sim.dist + R[i].z;
            let k = 0;
            if(route.At(FeatureKind.Bridge, d)) k |= ROW_BRIDGE;
            if(route.At(FeatureKind.City, d)) k |= ROW_CITY;
            // The track starts a little before the stretch, where the train's last car sits.
            const tr = route.At(FeatureKind.Train, d + 50);
            if(tr && d <= tr.start + tr.len) k |= ROW_TRAIN;
            if(route.At(FeatureKind.Meet, d)) k |= ROW_MEET;
            f[i] = k;
        }
    }

    // The sand right of the road, left out where the road runs over the bridge or downtown.
    private paintSand(ctx : CanvasRenderingContext2D, v : View, R : Row[]) : void
    {
        const right = v.x1 + 4, fl = this.m_rowFlags;
        ctx.beginPath();
        let open = false, lastY = 0;
        for(let i = 0; i < R.length; i++)
        {
            const r = R[i];
            if((fl[i] & (ROW_BRIDGE | ROW_CITY)) === 0)
            {
                const x = Math.min(right, r.cx + 2.15 * r.sc);
                if(!open) { ctx.moveTo(right, i === 0 ? CAM.hy : R[i - 1].y); ctx.lineTo(x, i === 0 ? CAM.hy : R[i - 1].y); open = true; }
                ctx.lineTo(x, r.y);
                lastY = r.y;
            }
            else if(open) { ctx.lineTo(right, lastY); ctx.closePath(); open = false; }
        }
        if(open) { ctx.lineTo(right, v.y1 + 4); ctx.closePath(); }
        ctx.fill();
    }

    // Ground pieces that sit under everything: the city's pavements, the bridge deck and its lamps,
    // the train's track bed.
    private paintGround(ctx : CanvasRenderingContext2D, v : View, R : Row[]) : void
    {
        const fl = this.m_rowFlags;
        for(let i = 1; i < R.length; i++)
        {
            const a = R[i - 1], b = R[i], k = fl[i];
            if(k & ROW_CITY)
            {
                ctx.fillStyle = "#0e0820"; Quad(ctx, a, b, -90, -1.98); Quad(ctx, a, b, 1.98, 90);
                ctx.fillStyle = b.idx % 2 ? "#2a2140" : "#2e2446"; Quad(ctx, a, b, -3.4, -1.98); Quad(ctx, a, b, 1.98, 3.4);
            }
            if(k & ROW_BRIDGE)
            {
                ctx.fillStyle = "#120a24"; Quad(ctx, a, b, -2.7, -1.98); Quad(ctx, a, b, 1.98, 2.7);
                ctx.fillStyle = "#2a2040"; Quad(ctx, a, b, -2.7, -2.55); Quad(ctx, a, b, 2.55, 2.7);
            }
            if(k & ROW_MEET)
            {
                ctx.fillStyle = "#1c1230"; Quad(ctx, a, b, 2.1, 9.6);
                if(b.idx % 4 === 0) { ctx.fillStyle = "rgba(255,240,200,0.3)"; for(let x = 2.75; x < 9; x += 1.3) Quad(ctx, a, b, x, x + 0.05); }
            }
            if(k & ROW_TRAIN)
            {
                ctx.fillStyle = "#1a0f2c"; Quad(ctx, a, b, TRAIN_X0 - 0.3, TRAIN_X1 + 0.3);
                if(b.idx % 2 === 0) { ctx.fillStyle = "#3a2a50"; Quad(ctx, a, b, TRAIN_X0 - 0.15, TRAIN_X1 + 0.15); }
            }
        }
        // Rails, one line each
        ctx.strokeStyle = "#8a7aa8"; ctx.lineWidth = Math.max(1, v.k * 0.6);
        for(const xr of [TRAIN_X0 + 0.35, TRAIN_X1 - 0.35])
        {
            let on = false;
            ctx.beginPath();
            for(let i = 0; i < R.length; i++)
            {
                if(!(fl[i] & ROW_TRAIN)) { on = false; continue; }
                const r = R[i], x = r.cx + xr * r.sc;
                if(on) ctx.lineTo(x, r.y); else { ctx.moveTo(x, r.y); on = true; }
            }
            ctx.stroke();
        }
        // Bridge railing lamps
        for(let i = 0; i < R.length; i++)
        {
            const r = R[i];
            if(!(fl[i] & ROW_BRIDGE) || r.idx % 3 || r.z < 1.5) continue;
            for(const side of [-1, 1])
            {
                const x = r.cx + side * 2.62 * r.sc, y = r.y - 0.5 * r.sc;
                ctx.fillStyle = "#3a3050"; ctx.fillRect(x - 0.03 * r.sc, y, 0.06 * r.sc, 0.5 * r.sc);
                Bulb(ctx, x, y, Math.max(1.2, 0.09 * r.sc));
            }
        }
    }

    // The bridge's main cables, strung with bulbs, between anchors at the ends and the tower tops.
    private paintCables(ctx : CanvasRenderingContext2D, sim : Sim, s : RoadFrame) : void
    {
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Bridge) continue;
            const z0 = f.start - sim.dist, z1 = f.start + f.len - sim.dist;
            if(z1 < 1.5 || z0 > 140) continue;
            for(const side of [-1, 1])
            {
                ctx.save(); ctx.strokeStyle = "rgba(180,170,230,0.55)"; ctx.lineWidth = 1.4;
                ctx.beginPath();
                let first = true;
                for(let z = Math.min(z1, 140); z > Math.max(z0, 1.5); z -= z > 40 ? 2 : 0.6)
                {
                    const p = Project(s, side * 2.65, z, this.m_q), y = p.y - CableH(f, sim.dist + z) * p.sc;
                    if(first) { ctx.moveTo(p.x, y); first = false; } else ctx.lineTo(p.x, y);
                }
                ctx.stroke();
                // Hangers and a bulb every 3 units along the cable.
                ctx.strokeStyle = "rgba(160,150,210,0.25)"; ctx.lineWidth = 0.7; ctx.beginPath();
                const dEnd = Math.min(f.start + f.len, sim.dist + 140);
                for(let d = Math.ceil(Math.max(f.start, sim.dist + 2) / 3) * 3; d < dEnd; d += 3)
                {
                    const z = d - sim.dist, p = Project(s, side * 2.65, z, this.m_q), y = p.y - CableH(f, d) * p.sc;
                    ctx.moveTo(p.x, y); ctx.lineTo(p.x, p.y - 0.5 * p.sc);
                }
                ctx.stroke();
                for(let d = Math.ceil(Math.max(f.start, sim.dist + 2) / 3) * 3; d < dEnd; d += 3)
                {
                    const z = d - sim.dist, p = Project(s, side * 2.65, z, this.m_q);
                    Bulb(ctx, p.x, p.y - CableH(f, d) * p.sc, Math.max(1.1, 0.12 * p.sc));
                }
                ctx.restore();
            }
        }
    }

    private paintTower(ctx : CanvasRenderingContext2D, s : RoadFrame, z : number, t : number) : void
    {
        for(const side of [-1, 1])
        {
            const b = Project(s, side * 2.75, z, this.m_q), w = 0.32 * b.sc, bx = b.x, by = b.y, top = by - TOWER_H * b.sc;
            const g = ctx.createLinearGradient(0, top, 0, by); g.addColorStop(0, "#4a3a78"); g.addColorStop(1, "#1a1236");
            ctx.fillStyle = g; ctx.fillRect(bx - w / 2, top, w, by - top);
            ctx.fillStyle = Math.floor(t * 1.2) % 2 ? "#ff3a5a" : "#601020"; ctx.beginPath(); ctx.arc(bx, top - 0.15 * b.sc, Math.max(1.5, 0.12 * b.sc), 0, 7); ctx.fill();
        }
        const l = Project(s, -2.75, z, this.m_q), lx = l.x, ly = l.y, q = l.sc;
        const r = Project(s, 2.75, z, this.m_q);
        ctx.fillStyle = "#2c2250";
        ctx.fillRect(lx, ly - TOWER_H * 0.86 * q - 0.2 * q, r.x - lx, 0.4 * q);
        ctx.fillRect(lx, ly - TOWER_H * 0.55 * q - 0.16 * q, r.x - lx, 0.32 * q);
    }

    // The city's skyline on the horizon while a bridge is coming or under way.
    private paintSkyline(ctx : CanvasRenderingContext2D, sim : Sim, shift : number) : void
    {
        let a = 0;
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Bridge) continue;
            const z0 = f.start - sim.dist, z1 = f.start + f.len - sim.dist;
            a = Math.max(a, Math.min(1, (420 - z0) / 120, (z1 + 60) / 80));
        }
        if(a <= 0) return;
        ctx.save(); ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(Skyline(), LW * 0.42 + shift * 0.6, CAM.hy - 60, 200, 60);
        ctx.restore();
    }

    // One tower block downtown: a face toward the road with lit windows, its front end, and every
    // other block a neon sign hanging out over the pavement.
    private paintBlock(ctx : CanvasRenderingContext2D, v : View, s : RoadFrame, o : Drawable, t : number) : void
    {
        // za is clipped to just ahead of the camera; windows and the sign hang off the true start, z0,
        // or they would stop moving with the road and bunch up there as the block goes by.
        const side = o.x > 0 ? 1 : -1, x = side * 3.4, za = o.z, zb = o.rot, h = o.alpha, id = o.paint, z0 = zb - BLOCK_LEN;
        const P = (zz : number, hh : number, out : Pt) => { const p = Project(s, x, zz, out); p.y -= hh * p.sc; return p; };
        const a0 = P(za, 0, this.m_p), a0x = a0.x, a0y = a0.y, a1 = P(za, h, this.m_p), a1x = a1.x, a1y = a1.y;
        const b1 = P(zb, h, this.m_p), b1x = b1.x, b1y = b1.y, b0 = P(zb, 0, this.m_p), b0x = b0.x, b0y = b0.y;
        ctx.fillStyle = BLOCK_TINTS[id % 4];
        ctx.beginPath(); ctx.moveTo(a0x, a0y); ctx.lineTo(a1x, a1y); ctx.lineTo(b1x, b1y); ctx.lineTo(b0x, b0y); ctx.closePath(); ctx.fill();
        // Windows in two batches, warm and cool.
        const wr = Mulberry32(id * 31 + 7), warm = this.m_warm, cool = this.m_cool;
        warm.length = cool.length = 0;
        for(let f = 1; f < h - 0.6; f += 1.2)
        {
            for(let c = 0.8; c < BLOCK_LEN - 0.6; c += 1.6)
            {
                const r1 = wr(), r2 = wr();
                if(r1 < 0.45) continue;
                (r2 < 0.75 ? warm : cool).push(z0 + c, f);
            }
        }
        for(const [list, col] of [[warm, "rgba(255,214,150,0.85)"], [cool, "rgba(150,220,255,0.8)"]] as const)
        {
            ctx.fillStyle = col; ctx.beginPath();
            for(let i = 0; i < list.length; i += 2)
            {
                const f = list[i + 1], z2 = list[i] + 0.7;
                // A window half past the camera is cut, not dropped.
                if(z2 <= NEAR_WALL) continue;
                const z1 = Math.max(list[i], NEAR_WALL);
                let q = P(z1, f, this.m_p); const x0 = q.x, y0 = q.y;
                q = P(z2, f, this.m_p); const x1 = q.x, y1 = q.y;
                q = P(z2, f + 0.55, this.m_p); const x2 = q.x, y2 = q.y;
                q = P(z1, f + 0.55, this.m_p);
                ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(q.x, q.y); ctx.closePath();
            }
            ctx.fill();
        }
        // The end facing the camera
        if(za > NEAR_WALL + 0.01)
        {
            const f0 = Project(s, side * 14, za, this.m_p), fx = Math.min(a0x, f0.x), fw = Math.abs(f0.x - a0x), q = f0.sc;
            ctx.fillStyle = BLOCK_TINTS[id % 4]; ctx.fillRect(fx, a1y, fw, a0y - a1y);
            ctx.fillStyle = "rgba(10,4,24,0.22)"; ctx.fillRect(fx, a1y, fw, a0y - a1y);
            // Its lit windows, so far blocks read as buildings, not boxes.
            ctx.fillStyle = "rgba(255,214,150,0.8)"; ctx.beginPath();
            for(let f = 1; f < h - 0.6; f += 1.2) for(let c = 0.5; c < 10; c += 1.4) if(wr() > 0.5) ctx.rect(a0x + side * c * q, a0y - (f + 0.55) * q, side * 0.7 * q, 0.55 * q);
            ctx.fill();
        }
        if(id % 2 === 0)
        {
            const sz = z0 + 3;
            if(sz < zb && sz > 2)
            {
                const word = CITY_SIGNS[(id >> 1) % CITY_SIGNS.length], col = CITY_COLS[(id >> 1) % CITY_COLS.length];
                const sp = Project(s, side * 2.95, sz, this.m_p), q = sp.sc, sx = sp.x, sy = sp.y - 3.2 * q;
                const bh = word.length * 0.5 * q, bw = 0.55 * q;
                ctx.fillStyle = "#0c0618"; RoundRect(ctx, sx - bw / 2, sy - bh, bw, bh, 0.08 * q); ctx.fill();
                const off = id % 5 === 0 && Math.floor(t * 3) % 7 === 0;
                for(let i = 0; i < word.length; i++) Neon(ctx, v, word[i], sx, sy - bh + (i + 0.82) * 0.5 * q, 0.42 * q, col, off);
                const n = this.m_glows.length;
                if(n < 48) { this.m_glows.push(sx, sp.y, q); this.m_glowCols.push(col); }
            }
        }
    }

    // Neon signs shining in the road downtown.
    private paintCityGlow(ctx : CanvasRenderingContext2D) : void
    {
        const g = this.m_glows;
        if(g.length === 0) return;
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.16;
        for(let i = 0; i < g.length; i += 3)
        {
            const x = g[i], y = g[i + 1], q = g[i + 2], len = Math.min(1.6 * q, 120), rx = x + (LW / 2 - x) * 0.25;
            const lg = ctx.createLinearGradient(0, y, 0, y + len); lg.addColorStop(0, this.m_glowCols[i / 3]); lg.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = lg; ctx.fillRect(rx - 0.18 * q, y, 0.36 * q, len);
        }
        ctx.restore();
    }

    private paintTrainCar(ctx : CanvasRenderingContext2D, s : RoadFrame, o : Drawable) : void
    {
        const za = o.z, zb = o.rot, last = o.paint === TRAIN_CARS - 1, H = 2.4;
        const P = (xx : number, zz : number, hh : number) => { const p = Project(s, xx, zz, this.m_p); return [p.x, p.y - hh * p.sc, p.sc]; };
        const [a0x, a0y, a0s] = P(TRAIN_X0, za, 0.3), [a1x, a1y] = P(TRAIN_X0, za, H), [b1x, b1y] = P(TRAIN_X0, zb, H), [b0x, b0y] = P(TRAIN_X0, zb, 0.3);
        const g = ctx.createLinearGradient(0, a1y, 0, a0y); g.addColorStop(0, "#3a4a8a"); g.addColorStop(0.5, "#2a2a5a"); g.addColorStop(1, "#12102a");
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(a0x, a0y); ctx.lineTo(a1x, a1y); ctx.lineTo(b1x, b1y); ctx.lineTo(b0x, b0y); ctx.closePath(); ctx.fill();
        const [r1x, r1y] = P(TRAIN_X1, za, H), [r2x, r2y] = P(TRAIN_X1, zb, H);
        ctx.fillStyle = "#4a5a9a"; ctx.beginPath(); ctx.moveTo(a1x, a1y); ctx.lineTo(r1x, r1y); ctx.lineTo(r2x, r2y); ctx.lineTo(b1x, b1y); ctx.closePath(); ctx.fill();
        // Warm windows, a few dark, and the pink stripe
        ctx.fillStyle = "#ffd896"; ctx.beginPath();
        const start = za - o.alpha;
        for(let w = 0.4; w < TRAIN_CL - 0.6; w += 0.9)
        {
            const z1 = start + w;
            if(z1 < za || z1 + 0.6 > zb || (o.paint * 7 + Math.round(w * 3)) % 5 === 0) continue;
            const [p0x, p0y] = P(TRAIN_X0, z1, 1.1), [p1x, p1y] = P(TRAIN_X0, z1 + 0.6, 1.1), [p2x, p2y] = P(TRAIN_X0, z1 + 0.6, 1.8), [p3x, p3y] = P(TRAIN_X0, z1, 1.8);
            ctx.moveTo(p0x, p0y); ctx.lineTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.lineTo(p3x, p3y); ctx.closePath();
        }
        ctx.fill();
        const [s0x, s0y] = P(TRAIN_X0, za, 0.75), [s1x, s1y] = P(TRAIN_X0, zb, 0.75), [s2x, s2y] = P(TRAIN_X0, zb, 0.86), [s3x, s3y] = P(TRAIN_X0, za, 0.86);
        ctx.fillStyle = "#ff5aa5"; ctx.beginPath(); ctx.moveTo(s0x, s0y); ctx.lineTo(s1x, s1y); ctx.lineTo(s2x, s2y); ctx.lineTo(s3x, s3y); ctx.closePath(); ctx.fill();
        // Light from the windows across the ground toward the road
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.16;
        const [g0x, g0y] = P(TRAIN_X0 - 1.2, za, 0), [g1x, g1y] = P(TRAIN_X0 - 1.2, zb, 0), [c0x, c0y] = P(TRAIN_X0, za, 0), [c1x, c1y] = P(TRAIN_X0, zb, 0);
        ctx.fillStyle = "#ffb060"; ctx.beginPath(); ctx.moveTo(c0x, c0y); ctx.lineTo(c1x, c1y); ctx.lineTo(g1x, g1y); ctx.lineTo(g0x, g0y); ctx.closePath(); ctx.fill();
        ctx.restore();
        // The back of the last car, with red lamps
        if(last && o.alpha <= 0.01)
        {
            const [e0x, e0y, q] = P(TRAIN_X0, za, 0.3), [e1x] = P(TRAIN_X1, za, 0.3), [, ety] = P(TRAIN_X0, za, H);
            ctx.fillStyle = "#1e1a44"; ctx.fillRect(e0x, ety, e1x - e0x, e0y - ety);
            ctx.save(); ctx.shadowColor = "#ff2050"; ctx.shadowBlur = 10; ctx.fillStyle = "#ff3a5a";
            ctx.fillRect(e0x + 0.2 * q, e0y - 0.45 * q, 0.2 * q, 0.15 * q); ctx.fillRect(e1x - 0.4 * q, e0y - 0.45 * q, 0.2 * q, 0.15 * q); ctx.restore();
        }
        void a0s;
    }

    // A parked car at the meet with coloured underglow. The first one in the lot eases out to the
    // edge of the road now and then and waits there, blinker going.
    private paintMeetCar(ctx : CanvasRenderingContext2D, v : View, s : RoadFrame, o : Drawable, t : number) : void
    {
        const me = o.paint;
        let x = o.x;
        if(me === 0) { const u = Math.max(0, Math.min(1, ((t % 9) - 2) / 3)); x = 2.8 - (u * u * (3 - 2 * u)) * 0.5; }
        const p = Project(s, x, o.z, this.m_p), g = CarGeomAt(p.x, p.y, 0.9 * p.sc, this.m_g), col = UNDERGLOW[me % UNDERGLOW.length];
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t * 3 + me);
        const gg = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, g.w * 0.8); gg.addColorStop(0, col); gg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gg; ctx.translate(g.x, g.y); ctx.scale(1, 0.28); ctx.translate(-g.x, -g.y); ctx.fillRect(g.x - g.w, g.y - g.w, g.w * 2, g.w * 2);
        ctx.restore();
        const body = NIGHT_TRAFFIC[me % NIGHT_TRAFFIC.length];
        PaintCar(ctx, v, g, me % 3 === 0 ? PLAYER[0] : body[0], me % 3 === 0 ? PLAYER[1] : body[1]);
        if(me === 0 && x < 2.6 && Math.floor(t * 3) % 2 === 0)
        {
            ctx.fillStyle = "#ffb020"; ctx.fillRect(g.l + g.w * 0.04, g.y - g.h * 0.46, g.w * 0.1, g.h * 0.12);
        }
    }

    // Poles with string lights over the lot, and its neon sign.
    private paintMeetLights(ctx : CanvasRenderingContext2D, v : View, s : RoadFrame, f : Feature, dist : number) : void
    {
        const poles = [f.start + 6, f.start + 46, f.start + 86], tops = this.m_warm;
        tops.length = 0;
        for(const d of poles)
        {
            const z = d - dist;
            if(z < 1.8) continue;
            const p = Project(s, 2.4, z, this.m_p);
            ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 0.05 * p.sc, p.y - 3 * p.sc, 0.1 * p.sc, 3 * p.sc);
            tops.push(p.x, p.y - 3 * p.sc, p.sc);
        }
        for(let j = 0; j + 5 < tops.length; j += 3)
        {
            const ax = tops[j], ay = tops[j + 1], bx = tops[j + 3], by = tops[j + 4], mx = (ax + bx) / 2, my = Math.max(ay, by) + 0.6 * tops[j + 5] + 4;
            ctx.strokeStyle = "rgba(40,20,40,0.8)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();
            for(let i = 1; i < 12; i++)
            {
                const u = i / 12, iu = 1 - u, x = iu * iu * ax + 2 * iu * u * mx + u * u * bx, y = iu * iu * ay + 2 * iu * u * my + u * u * by;
                Bulb(ctx, x, y, Math.max(1, 0.05 * tops[j + 5] + 0.6), i % 2 === 0);
            }
        }
        if(poles[0] - dist >= 1.8 && tops.length >= 3)
        {
            const x = tops[0], y = tops[1], q = tops[2];
            ctx.fillStyle = "#1c0e2e"; RoundRect(ctx, x - 1.6 * q, y - 1.3 * q, 3.2 * q, 1.1 * q, 0.1 * q); ctx.fill();
            Neon(ctx, v, "NIGHT CRUISE", x, y - 0.6 * q, 0.36 * q, "#ff5aa5");
        }
    }

    private paintCone(ctx : CanvasRenderingContext2D, p : Pt, t : number, d : number) : void
    {
        const q = p.sc, x = p.x, y = p.y;
        ctx.fillStyle = "#ff6a1a"; ctx.beginPath(); ctx.moveTo(x - 0.16 * q, y); ctx.lineTo(x - 0.04 * q, y - 0.55 * q); ctx.lineTo(x + 0.04 * q, y - 0.55 * q); ctx.lineTo(x + 0.16 * q, y); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#f4f0ff"; ctx.fillRect(x - 0.09 * q, y - 0.36 * q, 0.18 * q, 0.08 * q);
        ctx.fillStyle = "#1a0a00"; ctx.fillRect(x - 0.2 * q, y - 0.03 * q, 0.4 * q, 0.05 * q);
        if(Math.floor(t * 3 + d * 0.3) % 2 === 0) Bulb(ctx, x, y - 0.62 * q, Math.max(1.2, 0.12 * q), true);
    }

    private paintArrowBoard(ctx : CanvasRenderingContext2D, p : Pt, t : number) : void
    {
        const q = p.sc, bw = 1.5 * q, bh = 0.9 * q, bx = p.x - bw / 2, by = p.y - 2.1 * q, px = p.x, py = p.y;
        ctx.fillStyle = "#14081f"; ctx.fillRect(px - 0.7 * q, py - 0.5 * q, 1.4 * q, 0.4 * q); ctx.fillRect(px - 0.05 * q, by + bh, 0.1 * q, py - 0.5 * q - by - bh);
        ctx.fillStyle = "#0a0610"; RoundRect(ctx, bx, by, bw, bh, 0.06 * q); ctx.fill();
        const step = Math.floor(t * 4) % 4;
        ctx.save(); ctx.shadowColor = "#ffb020"; ctx.shadowBlur = 10; ctx.strokeStyle = "#ffc040"; ctx.lineWidth = Math.max(1.5, 0.08 * q);
        ctx.beginPath();
        for(let i = 0; i < 3; i++)
        {
            if(i > step - 1 && step !== 3) continue;
            const cx = bx + bw * (0.75 - i * 0.25), cy = by + bh / 2;
            ctx.moveTo(cx + 0.12 * q, cy - 0.25 * q); ctx.lineTo(cx - 0.12 * q, cy); ctx.lineTo(cx + 0.12 * q, cy + 0.25 * q);
        }
        ctx.stroke(); ctx.restore();
    }

    private paintWorkSign(ctx : CanvasRenderingContext2D, p : Pt) : void
    {
        const q = p.sc, x = p.x, y = p.y;
        ctx.fillStyle = "#14081f"; ctx.fillRect(x - 0.05 * q, y - 2 * q, 0.1 * q, 2 * q);
        ctx.save(); ctx.translate(x, y - 2.6 * q); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "#ff9a1a"; ctx.fillRect(-0.55 * q, -0.55 * q, 1.1 * q, 1.1 * q);
        ctx.strokeStyle = "#1a0a00"; ctx.lineWidth = Math.max(1, 0.05 * q); ctx.strokeRect(-0.48 * q, -0.48 * q, 0.96 * q, 0.96 * q);
        ctx.restore();
        if(q > 8) { ctx.fillStyle = "#1a0a00"; ctx.font = `${0.2 * q}px Audiowide`; ctx.textAlign = "center"; ctx.fillText("RIGHT LANE", x, y - 2.65 * q); ctx.fillText("CLOSED", x, y - 2.4 * q); }
    }

    // A summer storm over the whole view: darker, rain, splashes, streaked reflections and now and
    // then lightning over the sea.
    private paintStorm(ctx : CanvasRenderingContext2D, v : View, sim : Sim, s : RoadFrame, t : number) : void
    {
        let k = 0, seed = 0;
        for(const f of sim.route.features)
        {
            if(f.kind !== FeatureKind.Storm) continue;
            const a = Math.min(1, (sim.dist - f.start) / 90, (f.start + f.len - sim.dist) / 90);
            if(a > k) { k = a; seed = f.start; }
        }
        this.stormLevel = this.inTunnel ? 0 : k;
        if(k <= 0 || this.inTunnel) return;
        const w = v.x1 - v.x0, h = v.y1 - v.y0;
        ctx.save();
        ctx.globalAlpha = k; ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = "#8c88b4"; ctx.fillRect(v.x0, v.y0, w, h);
        ctx.globalCompositeOperation = "lighter";
        for(const c of sim.cars)
        {
            if(c.z < 7 || c.z > 66 || c.state !== CarState.Live) continue;
            const p = Project(s, c.x, c.z, this.m_q), q = p.sc * 0.9, len = Math.min(0.7 * q, 40);
            const g = ctx.createLinearGradient(0, p.y, 0, p.y + len); g.addColorStop(0, "rgba(255,50,80,0.4)"); g.addColorStop(1, "rgba(255,40,70,0)");
            ctx.fillStyle = g; ctx.fillRect(p.x - 0.37 * q, p.y, 0.08 * q, len); ctx.fillRect(p.x + 0.29 * q, p.y, 0.08 * q, len);
        }
        ctx.globalCompositeOperation = "source-over";
        // Rain streaks in one path
        const r = Mulberry32(5);
        ctx.strokeStyle = "rgba(210,220,255,0.35)"; ctx.lineWidth = 1; ctx.beginPath();
        for(let i = 0; i < 170; i++)
        {
            const sp = 700 + r() * 300, x0 = r() * (w + 80), y0 = r() * h, len = 10 + r() * 14;
            const y = v.y0 + ((y0 + t * sp) % (h + 40)) - 20;
            let x = (x0 - t * sp * 0.18) % (w + 80); if(x < 0) x += w + 80;
            ctx.moveTo(v.x0 + x - 40, y); ctx.lineTo(v.x0 + x - 40 - len * 0.18, y + len);
        }
        ctx.stroke();
        ctx.fillStyle = "rgba(220,230,255,0.5)";
        for(let i = 0; i < 26; i++)
        {
            const ph = (t * 3 + r()) % 1, x = v.x0 + r() * w, y = CAM.hy + 30 + r() * (v.y1 - CAM.hy - 100);
            ctx.globalAlpha = k * (1 - ph); ctx.beginPath(); ctx.ellipse(x, y, 1 + ph * 5, 0.5 + ph * 1.4, 0, 0, 7); ctx.fill();
        }
        // Lightning
        const lt = (t + seed * 0.01) % 7.5;
        if(lt < 0.35)
        {
            const a = (lt < 0.08 ? 0.45 : lt < 0.14 ? 0.1 : lt < 0.22 ? 0.3 : 0.05) * k;
            ctx.globalAlpha = 1; ctx.fillStyle = `rgba(230,220,255,${a})`; ctx.fillRect(v.x0, v.y0, w, h);
            ctx.strokeStyle = `rgba(255,255,255,${Math.min(1, a * 2.4)})`; ctx.lineWidth = 2; ctx.shadowColor = "#cfc8ff"; ctx.shadowBlur = 14 * v.k;
            const br = Mulberry32(Math.floor((t + seed * 0.01) / 7.5)); let x = 40 + br() * 140, y = v.y0; ctx.beginPath(); ctx.moveTo(x, y);
            while(y < CAM.hy - 30) { x += (br() - 0.5) * 30; y += 12 + br() * 18; ctx.lineTo(x, y); }
            ctx.stroke();
        }
        ctx.restore();
    }

    // The tank filling at the pump: a neon ring on the ground round the car fills like a clock,
    // drops of light run down the hose, and the car glows blue once full.
    private paintFillRing(ctx : CanvasRenderingContext2D, v : View, p : Pt, fill : number, t : number) : void
    {
        const rx = 0.78 * p.sc, ry = 0.24 * p.sc, cx = p.x, cy = p.y - 0.08 * p.sc;
        ctx.save();
        ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.stroke();
        const gg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx); gg.addColorStop(0, `rgba(255,120,200,${0.12 + 0.12 * fill})`); gg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gg; ctx.save(); ctx.translate(cx, cy); ctx.scale(1, ry / rx); ctx.translate(-cx, -cy); ctx.fillRect(cx - rx, cy - rx, rx * 2, rx * 2); ctx.restore();
        ctx.globalCompositeOperation = "lighter"; ctx.lineWidth = 4; ctx.shadowBlur = 10 * v.k;
        const n = 48, upto = Math.floor(n * Math.min(1, fill));
        for(let i = 0; i < upto; i++)
        {
            const a0 = -Math.PI / 2 + (i / n) * Math.PI * 2, col = Mix("#ff5aa5", "#5ff6ff", i / n);
            ctx.strokeStyle = col; ctx.shadowColor = col;
            ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, a0, a0 + Math.PI * 2 / n + 0.01); ctx.stroke();
        }
        ctx.restore();
        void t;
    }

    private paintHoseDrops(ctx : CanvasRenderingContext2D, ax : number, ay : number, cx : number, cy : number, bx : number, by : number, fill : number, t : number) : void
    {
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        const col = Mix("#ff5aa5", "#5ff6ff", fill);
        for(let i = 0; i < 4; i++)
        {
            const u = (t * 1.4 + i / 4) % 1, iu = 1 - u;
            const x = iu * iu * ax + 2 * iu * u * cx + u * u * bx, y = iu * iu * ay + 2 * iu * u * cy + u * u * by;
            const g = ctx.createRadialGradient(x, y, 0, x, y, 6); g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = g; ctx.fillRect(x - 6, y - 6, 12, 12);
        }
        ctx.restore();
    }

    // ---- effects ----------------------------------------------------------------------------------

    private paintSparks(ctx : CanvasRenderingContext2D, s : RoadFrame, px : number, t : number, fx : DriveFx) : void
    {
        if(fx.sparks.length === 0) return;
        const pp = Project(s, px, PZ, this.m_q);
        const ppx = pp.x, ppy = pp.y, psc = pp.sc;
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        for(const sp of fx.sparks)
        {
            const age = t - sp.t0;
            if(age < 0 || age > SPARK_TIME) continue;
            const fade = 1 - age / SPARK_TIME;
            const nx = ppx + sp.side * 0.5 * psc, ny = ppy - 0.18 * psc;
            const sr = Mulberry32(Math.floor(t * 20) + sp.t0 * 977);
            const count = sp.close ? 18 : 14;
            ctx.globalAlpha = fade;
            for(let i = 0; i < count; i++)
            {
                const a = (sr() - 0.5) * 1.8 + (sp.side > 0 ? Math.PI : 0), l = (10 + sr() * 30) * (0.7 + age * 1.4);
                const x = nx - Math.cos(a) * l, y = ny + Math.sin(a) * l - 8;
                const sg = ctx.createRadialGradient(x, y, 0, x, y, 5);
                sg.addColorStop(0, "rgba(255,240,190,1)"); sg.addColorStop(1, "rgba(255,120,80,0)");
                ctx.fillStyle = sg; ctx.fillRect(x - 5, y - 5, 10, 10);
            }
        }
        ctx.restore();
    }

    private paintPuffs(ctx : CanvasRenderingContext2D, s : RoadFrame, t : number, fx : DriveFx) : void
    {
        for(const pf of fx.puffs)
        {
            const age = t - pf.t0;
            if(age < 0 || age > PUFF_TIME) continue;
            const k = age / PUFF_TIME;
            const pp = Project(s, pf.x, Math.max(1.8, pf.z), this.m_q);
            const r = pp.sc * (0.5 + k * 0.9);
            const rs = Mulberry32(Math.floor(pf.t0 * 1000));
            for(let i = 0; i < 6; i++)
            {
                const ox = (rs() - 0.5) * pp.sc * 0.9, oy = -rs() * pp.sc * 0.5 - k * pp.sc * 0.3;
                const x = pp.x + ox, y = pp.y - 0.25 * pp.sc + oy, rr = r * (0.5 + rs() * 0.5);
                const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
                g.addColorStop(0, `rgba(255,214,230,${0.55 * (1 - k)})`); g.addColorStop(1, "rgba(120,60,120,0)");
                ctx.fillStyle = g; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
            }
        }
    }
}


// ---------------------------------------------------------------------------------------------
// Roadside pieces, each drawn standing on the ground point p with p.sc logical units per metre.

function Gas(ctx : CanvasRenderingContext2D, v : View, p : Pt) : void
{
    const s = p.sc;
    // Canopy on two posts, bright underside, a pump island.
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 1.6 * s, p.y - 2.2 * s, 0.12 * s, 2.2 * s); ctx.fillRect(p.x + 1.5 * s, p.y - 2.2 * s, 0.12 * s, 2.2 * s);
    const ug = ctx.createLinearGradient(0, p.y - 2.3 * s, 0, p.y); ug.addColorStop(0, "rgba(220,255,240,0.55)"); ug.addColorStop(1, "rgba(220,255,240,0)");
    ctx.fillStyle = ug; ctx.fillRect(p.x - 2 * s, p.y - 2.3 * s, 4 * s, 2.3 * s);
    ctx.fillStyle = "#f4e8ff"; ctx.fillRect(p.x - 2.1 * s, p.y - 2.75 * s, 4.2 * s, 0.45 * s);
    ctx.fillStyle = "#ff4f7e"; ctx.fillRect(p.x - 2.1 * s, p.y - 2.42 * s, 4.2 * s, 0.1 * s);
    ctx.fillStyle = "#2a1940"; ctx.fillRect(p.x - 0.5 * s, p.y - 0.9 * s, 0.35 * s, 0.9 * s); ctx.fillRect(p.x + 0.4 * s, p.y - 0.9 * s, 0.35 * s, 0.9 * s);
    ctx.fillStyle = "#9fffe0"; ctx.fillRect(p.x - 0.45 * s, p.y - 0.8 * s, 0.25 * s, 0.18 * s); ctx.fillRect(p.x + 0.45 * s, p.y - 0.8 * s, 0.25 * s, 0.18 * s);
    // Price sign on a pole
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 2.6 * s, p.y - 3.8 * s, 0.1 * s, 3.8 * s);
    ctx.fillStyle = "#1c0e2e"; RoundRect(ctx, p.x - 3.3 * s, p.y - 4.9 * s, 1.5 * s, 1.1 * s, 0.1 * s); ctx.fill();
    Neon(ctx, v, "GAS", p.x - 2.55 * s, p.y - 4.4 * s, 0.42 * s, "#5ff6ff");
    Neon(ctx, v, "0.89", p.x - 2.55 * s, p.y - 3.95 * s, 0.32 * s, "#ffe27a");
}

function Motel(ctx : CanvasRenderingContext2D, v : View, p : Pt, t : number, roomLit : boolean) : void
{
    const s = p.sc;
    // Long low building with doors, then the tall arrow sign.
    ctx.fillStyle = "#1a0d2a"; ctx.fillRect(p.x - 0.6 * s, p.y - 1.4 * s, 5 * s, 1.4 * s);
    ctx.fillStyle = "#2c1a44"; ctx.fillRect(p.x - 0.7 * s, p.y - 1.55 * s, 5.2 * s, 0.18 * s);
    for(let i = 0; i < 6; i++)
    {
        const lit = (i * 7 + 3) % 4 !== 0 && i !== 1;
        ctx.fillStyle = lit ? "rgba(255,214,150,0.9)" : "#120a1e";
        ctx.fillRect(p.x + (-0.3 + i * 0.8) * s, p.y - 1.1 * s, 0.35 * s, 0.6 * s);
    }
    // The car's room: lit for a moment, then lights out.
    if(roomLit)
    {
        ctx.fillStyle = "rgba(255,220,150,1)"; ctx.fillRect(p.x + 0.5 * s, p.y - 1.1 * s, 0.35 * s, 0.6 * s);
        const g = ctx.createRadialGradient(p.x + 0.68 * s, p.y - 0.6 * s, 0, p.x + 0.68 * s, p.y - 0.6 * s, 1.5 * s);
        g.addColorStop(0, "rgba(255,210,140,0.45)"); g.addColorStop(1, "rgba(255,200,120,0)");
        ctx.fillStyle = g; ctx.fillRect(p.x - s, p.y - 2 * s, 3.4 * s, 3 * s);
    }
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 1.2 * s, p.y - 4.6 * s, 0.12 * s, 4.6 * s);
    ctx.save(); ctx.translate(p.x - 1.15 * s, p.y - 4.1 * s);
    ctx.fillStyle = "#1c0e2e"; ctx.beginPath(); ctx.moveTo(-1.3 * s, -0.55 * s); ctx.lineTo(0.9 * s, -0.55 * s); ctx.lineTo(1.3 * s, 0); ctx.lineTo(0.9 * s, 0.55 * s); ctx.lineTo(-1.3 * s, 0.55 * s); ctx.closePath(); ctx.fill();
    ctx.restore();
    Neon(ctx, v, "MOTEL", p.x - 1.25 * s, p.y - 3.95 * s, 0.45 * s, "#ff5aa5");
    Neon(ctx, v, "VACANCY", p.x - 1.2 * s, p.y - 3.05 * s, 0.28 * s, "#7dff9a", Math.floor(t * 1.3) % 5 === 0);
}

function Diner(ctx : CanvasRenderingContext2D, v : View, p : Pt, t : number) : void
{
    const s = p.sc;
    ctx.fillStyle = "#1b1030"; RoundRect(ctx, p.x - 2 * s, p.y - 1.5 * s, 4 * s, 1.5 * s, 0.4 * s); ctx.fill();
    const cg = ctx.createLinearGradient(0, p.y - 1.1 * s, 0, p.y - 0.8 * s); cg.addColorStop(0, "#ffffff"); cg.addColorStop(0.5, "#6a5a8a"); cg.addColorStop(1, "#e0d8ff");
    ctx.fillStyle = cg; ctx.fillRect(p.x - 2 * s, p.y - 0.75 * s, 4 * s, 0.14 * s);
    ctx.fillStyle = "rgba(255,240,200,0.85)"; for(let i = 0; i < 5; i++) ctx.fillRect(p.x + (-1.7 + i * 0.72) * s, p.y - 1.25 * s, 0.5 * s, 0.4 * s);
    Neon(ctx, v, "DINER", p.x, p.y - 1.75 * s, 0.5 * s, "#ffb347");
    Neon(ctx, v, "OPEN 24 HRS", p.x, p.y - 2.3 * s, 0.24 * s, "#5ff6ff", Math.floor(t * 2) % 7 === 0);
}

// An arcade: a dark box with glowing cabinet screens in the window and a marquee.
function Arcade(ctx : CanvasRenderingContext2D, v : View, p : Pt, t : number) : void
{
    const s = p.sc;
    ctx.fillStyle = "#170b26"; ctx.fillRect(p.x - 1.7 * s, p.y - 1.8 * s, 3.4 * s, 1.8 * s);
    ctx.fillStyle = "#24133a"; ctx.fillRect(p.x - 1.8 * s, p.y - 1.95 * s, 3.6 * s, 0.18 * s);
    const cols = ["#5ff6ff", "#ff5aa5", "#fff07a", "#8affb0", "#b48aff"];
    for(let i = 0; i < 5; i++)
    {
        const flick = Math.floor(t * 3 + i * 1.7) % 4 === 0 ? 0.55 : 0.9;
        ctx.fillStyle = cols[i]; ctx.globalAlpha = flick;
        ctx.fillRect(p.x + (-1.45 + i * 0.6) * s, p.y - 1.25 * s, 0.38 * s, 0.32 * s);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#0c0616"; ctx.fillRect(p.x + (-1.48 + i * 0.6) * s, p.y - 0.9 * s, 0.44 * s, 0.9 * s);
    }
    Neon(ctx, v, "ARCADE", p.x, p.y - 2.25 * s, 0.5 * s, "#ff5aa5");
    // Little lit joystick on the roof.
    ctx.strokeStyle = "#5ff6ff"; ctx.lineWidth = Math.max(1, 0.06 * s);
    ctx.beginPath(); ctx.moveTo(p.x + 1.25 * s, p.y - 2.0 * s); ctx.lineTo(p.x + 1.35 * s, p.y - 2.5 * s); ctx.stroke();
    ctx.fillStyle = "#ff5aa5"; ctx.beginPath(); ctx.arc(p.x + 1.36 * s, p.y - 2.55 * s, 0.1 * s, 0, 7); ctx.fill();
}

// A drive-in screen on posts, with a soft glowing picture and a marquee.
function DriveIn(ctx : CanvasRenderingContext2D, v : View, p : Pt, t : number) : void
{
    const s = p.sc;
    ctx.fillStyle = "#14081f";
    ctx.fillRect(p.x - 1.9 * s, p.y - 1.4 * s, 0.14 * s, 1.4 * s); ctx.fillRect(p.x + 1.8 * s, p.y - 1.4 * s, 0.14 * s, 1.4 * s);
    ctx.fillStyle = "#2a1c3a"; ctx.fillRect(p.x - 2.4 * s, p.y - 3.9 * s, 4.8 * s, 2.6 * s);
    const x0 = p.x - 2.25 * s, y0 = p.y - 3.78 * s, w = 4.5 * s, h = 2.34 * s;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + h); g.addColorStop(0, "#ffb8d8"); g.addColorStop(0.6, "#9fd8ff"); g.addColorStop(1, "#5a6ad8");
    ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h);
    // The film: two silhouettes leaning in, a moon that drifts.
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(x0 + w * (0.72 + 0.04 * Math.sin(t * 0.3)), y0 + h * 0.28, 0.22 * s, 0, 7); ctx.fill();
    ctx.fillStyle = "#2a1c4a";
    ctx.beginPath(); ctx.arc(x0 + w * 0.4, y0 + h * 0.62, 0.28 * s, 0, 7); ctx.arc(x0 + w * 0.56, y0 + h * 0.6, 0.28 * s, 0, 7); ctx.fill();
    ctx.fillRect(x0 + w * 0.3, y0 + h * 0.72, w * 0.4, h * 0.28);
    ctx.fillStyle = "#1c0e2e"; RoundRect(ctx, p.x - 3.6 * s, p.y - 2.2 * s, 1.3 * s, 0.7 * s, 0.08 * s); ctx.fill();
    Neon(ctx, v, "DRIVE-IN", p.x - 2.95 * s, p.y - 1.75 * s, 0.24 * s, "#fff07a");
}

// A video rental shop: yellow and blue sign, posters in the window.
function Video(ctx : CanvasRenderingContext2D, v : View, p : Pt, t : number) : void
{
    const s = p.sc;
    ctx.fillStyle = "#1a0f2a"; ctx.fillRect(p.x - 1.8 * s, p.y - 1.6 * s, 3.6 * s, 1.6 * s);
    const cols = ["#ffb347", "#5ff6ff", "#ff5aa5", "#b48aff"];
    for(let i = 0; i < 4; i++) { ctx.fillStyle = cols[i]; ctx.globalAlpha = 0.75; ctx.fillRect(p.x + (-1.55 + i * 0.8) * s, p.y - 1.3 * s, 0.55 * s, 0.75 * s); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#1c2a8a"; ctx.fillRect(p.x - 1.9 * s, p.y - 2.45 * s, 3.8 * s, 0.75 * s);
    ctx.fillStyle = "#ffd34a"; ctx.fillRect(p.x - 1.9 * s, p.y - 2.45 * s, 3.8 * s, 0.12 * s);
    Neon(ctx, v, "VIDEO", p.x, p.y - 1.88 * s, 0.5 * s, "#ffe27a");
    Neon(ctx, v, "BE KIND REWIND", p.x, p.y - 2.62 * s, 0.2 * s, "#ff8fc8", Math.floor(t * 1.7) % 6 === 0);
}

function FuelSign(ctx : CanvasRenderingContext2D, p : Pt) : void
{
    const s = p.sc;
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 0.05 * s, p.y - 2 * s, 0.1 * s, 2 * s);
    ctx.fillStyle = "#1d6a4a"; RoundRect(ctx, p.x - 0.9 * s, p.y - 2.9 * s, 1.8 * s, 1 * s, 0.1 * s); ctx.fill();
    ctx.strokeStyle = "#e9fff4"; ctx.lineWidth = Math.max(1, 0.04 * s); RoundRect(ctx, p.x - 0.82 * s, p.y - 2.82 * s, 1.64 * s, 0.84 * s, 0.08 * s); ctx.stroke();
    ctx.fillStyle = "#e9fff4"; ctx.font = `${0.26 * s}px Audiowide`; ctx.textAlign = "center";
    ctx.fillText("GAS  FOOD", p.x, p.y - 2.5 * s); ctx.fillText("LODGING", p.x, p.y - 2.18 * s);
}

function BigTurnSign(ctx : CanvasRenderingContext2D, v : View, p : Pt, d : number) : void
{
    const q = p.sc;
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 0.06 * q, p.y - 2.2 * q, 0.12 * q, 2.2 * q);
    const cy = p.y - 2.9 * q, r = 0.85 * q;
    ctx.save(); ctx.shadowColor = "rgba(255,220,90,0.8)"; ctx.shadowBlur = 0.6 * q * v.k;
    ctx.fillStyle = "#ffd34a"; ctx.beginPath(); ctx.moveTo(p.x, cy - r); ctx.lineTo(p.x + r, cy); ctx.lineTo(p.x, cy + r); ctx.lineTo(p.x - r, cy); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = "#1a0a2e"; ctx.lineWidth = Math.max(1, 0.08 * q);
    ctx.beginPath(); ctx.moveTo(p.x, cy - r * 0.86); ctx.lineTo(p.x + r * 0.86, cy); ctx.lineTo(p.x, cy + r * 0.86); ctx.lineTo(p.x - r * 0.86, cy); ctx.closePath(); ctx.stroke();
    // A sharp bend arrow.
    ctx.lineWidth = Math.max(1.5, 0.13 * q); ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(p.x - d * 0.05 * q, cy + 0.5 * q); ctx.lineTo(p.x - d * 0.05 * q, cy - 0.05 * q); ctx.lineTo(p.x + d * 0.3 * q, cy - 0.3 * q); ctx.stroke();
    ctx.fillStyle = "#1a0a2e"; ctx.beginPath(); ctx.moveTo(p.x + d * 0.45 * q, cy - 0.42 * q); ctx.lineTo(p.x + d * 0.12 * q, cy - 0.5 * q); ctx.lineTo(p.x + d * 0.32 * q, cy - 0.15 * q); ctx.closePath(); ctx.fill();
}

function Chevron(ctx : CanvasRenderingContext2D, v : View, p : Pt, d : number) : void
{
    const q = p.sc;
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 0.04 * q, p.y - 0.9 * q, 0.08 * q, 0.9 * q);
    const x0 = p.x - 0.35 * q, y0 = p.y - 1.75 * q, w = 0.7 * q, h = 0.85 * q;
    ctx.fillStyle = "#16121c"; ctx.fillRect(x0, y0, w, h);
    ctx.save(); ctx.shadowColor = "#ffd34a"; ctx.shadowBlur = 0.3 * q * v.k; ctx.strokeStyle = "#ffd34a"; ctx.lineWidth = Math.max(1, 0.12 * q); ctx.lineJoin = "miter";
    ctx.beginPath();
    for(const off of [-0.16, 0.12]) { const cx = p.x + d * off * q; ctx.moveTo(cx - d * 0.12 * q, y0 + 0.15 * q); ctx.lineTo(cx + d * 0.08 * q, y0 + h / 2); ctx.lineTo(cx - d * 0.12 * q, y0 + h - 0.15 * q); }
    ctx.stroke();
    ctx.restore();
}

// The hill with the tunnel portal, drawn at its own depth so it hides the road beyond it.
function Portal(ctx : CanvasRenderingContext2D, v : View, p : Pt) : void
{
    const q = p.sc;
    const hg = ctx.createLinearGradient(0, p.y - 14 * q, 0, p.y); hg.addColorStop(0, "#2c1446"); hg.addColorStop(1, "#140820");
    ctx.save(); ctx.shadowColor = "rgba(255,120,190,0.7)"; ctx.shadowBlur = 10 * v.k;
    ctx.fillStyle = hg; ctx.beginPath(); ctx.moveTo(p.x - 30 * q, p.y + 1);
    ctx.bezierCurveTo(p.x - 18 * q, p.y - 6 * q, p.x - 12 * q, p.y - 14 * q, p.x - 2 * q, p.y - 13 * q);
    ctx.bezierCurveTo(p.x + 8 * q, p.y - 12 * q, p.x + 16 * q, p.y - 9 * q, p.x + 30 * q, p.y + 1);
    ctx.closePath(); ctx.fill(); ctx.restore();
    // Concrete face
    const fx0 = p.x - 4.4 * q, fw = 8.8 * q, fy = p.y - 5 * q;
    const fg = ctx.createLinearGradient(0, fy, 0, p.y); fg.addColorStop(0, "#4a3a5e"); fg.addColorStop(1, "#2a1e3a");
    ctx.fillStyle = fg; ctx.fillRect(fx0, fy, fw, 5 * q);
    ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(fx0, fy, fw, 0.25 * q);
}

// The mouth's outline, as a path (not closed).
function PortalArch(ctx : CanvasRenderingContext2D, x : number, y : number, q : number) : void
{
    const ow = 2.6 * q, oh = 3.7 * q;
    ctx.beginPath(); ctx.moveTo(x - ow, y); ctx.lineTo(x - ow, y - oh + ow * 0.45);
    ctx.ellipse(x, y - oh + ow * 0.45, ow, ow * 0.45, 0, Math.PI, 2 * Math.PI); ctx.lineTo(x + ow, y);
}

// The concrete lip round the mouth and two lamps over it, drawn after the inside.
function PortalRim(ctx : CanvasRenderingContext2D, x : number, y : number, q : number) : void
{
    ctx.strokeStyle = "#5a4a6e"; ctx.lineWidth = Math.max(1, 0.18 * q); PortalArch(ctx, x, y, q); ctx.stroke();
    const fy = y - 5 * q;
    for(const side of [-1, 1])
    {
        const lx = x + side * 3.4 * q, ly = fy + 0.8 * q;
        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 0.9 * q); g.addColorStop(0, "rgba(255,200,120,0.9)"); g.addColorStop(1, "rgba(255,140,60,0)");
        ctx.fillStyle = g; ctx.fillRect(lx - q, ly - q, 2 * q, 2 * q);
    }
}

function TunnelSign(ctx : CanvasRenderingContext2D, p : Pt) : void
{
    const q = p.sc;
    ctx.fillStyle = "#14081f"; ctx.fillRect(p.x - 0.05 * q, p.y - 2 * q, 0.1 * q, 2 * q);
    ctx.fillStyle = "#1d6a4a"; RoundRect(ctx, p.x - 0.9 * q, p.y - 3.1 * q, 1.8 * q, 1.15 * q, 0.1 * q); ctx.fill();
    ctx.strokeStyle = "#e9fff4"; ctx.lineWidth = Math.max(1, 0.04 * q); RoundRect(ctx, p.x - 0.82 * q, p.y - 3.02 * q, 1.64 * q, 0.99 * q, 0.08 * q); ctx.stroke();
    ctx.fillStyle = "#e9fff4"; ctx.beginPath(); ctx.moveTo(p.x - 0.45 * q, p.y - 2.2 * q); ctx.lineTo(p.x - 0.45 * q, p.y - 2.6 * q); ctx.ellipse(p.x, p.y - 2.6 * q, 0.45 * q, 0.3 * q, 0, Math.PI, 2 * Math.PI); ctx.lineTo(p.x + 0.45 * q, p.y - 2.2 * q); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#1d6a4a"; ctx.beginPath(); ctx.moveTo(p.x - 0.25 * q, p.y - 2.2 * q); ctx.lineTo(p.x - 0.25 * q, p.y - 2.55 * q); ctx.ellipse(p.x, p.y - 2.55 * q, 0.25 * q, 0.17 * q, 0, Math.PI, 2 * Math.PI); ctx.lineTo(p.x + 0.25 * q, p.y - 2.2 * q); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#e9fff4"; ctx.font = `${0.24 * q}px Audiowide`; ctx.textAlign = "center"; ctx.fillText("LIGHTS ON", p.x, p.y - 2.05 * q + 0.24 * q * 0.2);
}

// Cable height over the bridge deck at world distance d: anchored low at both ends, up at each
// tower, sagging in between.
function CableH(f : Feature, d : number) : number
{
    const t0 = f.start + 16, end = f.start + f.len;
    let a = f.start, ha = 0.8, b = t0, hb = TOWER_H;
    if(d >= t0)
    {
        const k = Math.floor((d - t0) / TOWER_GAP);
        a = t0 + k * TOWER_GAP; ha = TOWER_H; b = a + TOWER_GAP; hb = TOWER_H;
        if(b > end - 8) { b = end; hb = 0.8; }
    }
    const u = Math.max(0, Math.min(1, (d - a) / (b - a))), sag = 0.75 * (Math.min(ha, hb) > 1 ? TOWER_H - 1 : 0.4);
    return ha + (hb - ha) * u - sag * 4 * u * (1 - u);
}

let BULB_PINK : HTMLCanvasElement | null = null, BULB_AMBER : HTMLCanvasElement | null = null;
function BulbSprite(inner : string, outer : string) : HTMLCanvasElement
{
    const c = document.createElement("canvas"); c.width = c.height = 32;
    const x = c.getContext("2d")!, g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,240,250,1)"); g.addColorStop(0.25, inner); g.addColorStop(1, outer);
    x.fillStyle = g; x.fillRect(0, 0, 32, 32);
    return c;
}
// A small light bulb with its glow, from a cached sprite (dozens are drawn a frame).
function Bulb(ctx : CanvasRenderingContext2D, x : number, y : number, r : number, amber = false) : void
{
    if(!BULB_PINK) { BULB_PINK = BulbSprite("rgba(255,120,200,0.75)", "rgba(255,90,165,0)"); BULB_AMBER = BulbSprite("rgba(255,190,70,0.85)", "rgba(255,140,20,0)"); }
    ctx.drawImage(amber ? BULB_AMBER! : BULB_PINK, x - r * 3, y - r * 3, r * 6, r * 6);
}

let SKYLINE : HTMLCanvasElement | null = null;
// The city across the bay, drawn once.
function Skyline() : HTMLCanvasElement
{
    if(SKYLINE) return SKYLINE;
    const W = 200, H = 60, c = document.createElement("canvas"); c.width = W * 2; c.height = H * 2;
    const x = c.getContext("2d")!; x.scale(2, 2);
    const r = Mulberry32(9);
    let px = 0;
    while(px < W)
    {
        const w = 6 + r() * 12, h = 10 + r() * 46 * (1 - Math.abs((px - W / 2) / W) * 1.2);
        x.fillStyle = "#170c30"; x.fillRect(px, H - h, w, h);
        for(let yy = H - h + 3; yy < H - 2; yy += 4) for(let xx = px + 1.5; xx < px + w - 1.5; xx += 3) if(r() < 0.35) { x.fillStyle = r() < 0.7 ? "rgba(255,214,150,0.85)" : "rgba(150,230,255,0.8)"; x.fillRect(xx, yy, 1.2, 1.4); }
        if(h > 40) { x.fillStyle = "#ff3a5a"; x.fillRect(px + w / 2 - 1, H - h - 3, 2, 2); }
        px += w + 1 + r() * 3;
    }
    return SKYLINE = c;
}
