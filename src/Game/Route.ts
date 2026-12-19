// The road ahead: what comes up along the drive, laid out by world distance from a seed. At night
// that is sharp bends, tunnels, the pier fair and roadside strips with gas stations and motels;
// by day only gentle bends. Features are generated a little ahead of the car and dropped once
// passed, so the run never ends. Deterministic: the sim, the bots and the painters all read it.

import { Mulberry32 } from "./Rng";

// Bridge, City, Works, Train and Meet are night set pieces like the tunnel. Storm, Fireworks,
// Meteors, Fog and Lighthouse are sky events laid over a stretch of whatever else comes.
export const enum FeatureKind { Bend, Tunnel, Pier, Strip, Bridge, City, Works, Train, Storm, Fireworks, Meteors, Fog, Lighthouse, Meet }

export type BuildingKind = 'sign' | 'gas' | 'diner' | 'motel' | 'arcade' | 'drivein' | 'video';

export interface Building
{
    kind : BuildingKind;
    d : number;                // world distance
    x : number;                // across the road, right of centre
}

export interface Feature
{
    kind : FeatureKind;
    start : number;
    len : number;
    dir : number;              // bends: -1 left, 1 right
    k : number;                // bends: curvature at full strength
    buildings : Building[];    // strips
}

export const enum StopKind { Gas, Motel }

// A place the car can pull in. `d` is the building's world distance.
export interface Stop
{
    kind : StopKind;
    d : number;
    x : number;
    used : boolean;
}

// The sky and scenery slide across by this much per unit of curvature (see the painters).
export const BEND_K = 0.024;
const DAY_BEND_K = 0.011;
const RAMP = 12;
// Gas comes round often enough that one missed station is survivable and two are not.
const GAS_EVERY = 1300;
const MOTEL_EVERY = 1700;
const TUNNEL_MIN = 500, TUNNEL_MAX = 700;
export const WORKS_LEN = 200;
const TRAIN_LEN = 360, CITY_LEN = 480;
export const MEET_LEN = 90;
// Sky events take turns from their own bag, one at a time with a gap between.
const SKY_BAG : FeatureKind[] = [FeatureKind.Storm, FeatureKind.Fireworks, FeatureKind.Meteors, FeatureKind.Fog, FeatureKind.Lighthouse];
const SKY_LEN : Partial<Record<FeatureKind, number>> = {
    [FeatureKind.Storm] : 900, [FeatureKind.Fireworks] : 800, [FeatureKind.Meteors] : 700, [FeatureKind.Fog] : 520, [FeatureKind.Lighthouse] : 620,
};
const SKY_GAP = 500;
// Sky events that need open sky: hidden by downtown towers or a tunnel roof, so they never overlap one.
const OPEN_SKY : FeatureKind[] = [FeatureKind.Fireworks, FeatureKind.Meteors, FeatureKind.Lighthouse];
const SKY_KEEP = 300;   // a shortened event shorter than this goes back in the bag instead
// Plain strips are not in it: one comes with every gas stop anyway.
const BAG : FeatureKind[] = [FeatureKind.Tunnel, FeatureKind.Pier, FeatureKind.Bridge, FeatureKind.City, FeatureKind.Works, FeatureKind.Train, FeatureKind.Meet];
// How far each piece with no gas in it runs before the next can start, for the gas check.
const LENGTH : Partial<Record<FeatureKind, number>> = {
    [FeatureKind.Tunnel] : TUNNEL_MIN, [FeatureKind.Pier] : 180, [FeatureKind.Bridge] : 380, [FeatureKind.City] : CITY_LEN,
    [FeatureKind.Works] : WORKS_LEN + 80, [FeatureKind.Train] : TRAIN_LEN, [FeatureKind.Meet] : MEET_LEN,
};
const AHEAD = 700;

export class Route
{
    public features : Feature[] = [];
    public stops : Stop[] = [];
    public night : boolean = true;

    private m_rng : () => number;
    private m_cursor : number = 0;
    private m_lastGas : number = 0;
    private m_lastMotel : number = 0;
    private m_lastKind : number = -1;
    private m_skyFree : number = -1e9;     // no sky event before this distance
    private m_skyBag : FeatureKind[] = [];
    private m_bag : FeatureKind[] = [];
    private m_dist : number = 0;           // where the car was at the last Ensure
    private m_coveredEnd : number = -1e9;  // where the last tunnel or downtown ends

    constructor(seed : number)
    {
        this.m_rng = Mulberry32(seed ^ 0x5bd1e995);
        this.m_cursor = 260;
    }

    // Starts a new stretch of night or day from `d`. Night starts close to a gas station so a
    // tank run low in the dream gets a chance to fill up.
    public Reset(d : number, night : boolean) : void
    {
        this.night = night;
        this.features.length = 0;
        this.stops.length = 0;
        this.m_cursor = d + (night ? 160 : 220);
        this.m_lastKind = -1;
        this.m_skyFree = d + 250;
        if(night)
        {
            this.m_lastGas = d - GAS_EVERY + 500;
            this.m_lastMotel = d - MOTEL_EVERY * 0.45;
        }
    }

    public Ensure(d : number) : void
    {
        this.m_dist = d;
        while(this.m_cursor < d + AHEAD) this.night ? this.genNight() : this.genDay();
        // Drop what is well behind the camera.
        let w = 0;
        for(const f of this.features) if(f.start + f.len > d - 80) this.features[w++] = f;
        this.features.length = w;
        w = 0;
        for(const s of this.stops) if(s.d > d - 40) this.stops[w++] = s;
        this.stops.length = w;
    }

    // Road curvature at world distance d: a slow gentle sway, plus any bend. For the painters only
    // (the sim works in road space and never needs it, which keeps Math.sin out of it).
    public Curv(d : number) : number
    {
        let k = 0.0032 * Math.sin(d * 0.0031) + 0.0026 * Math.sin(d * 0.0088 + 1.3);
        if(!this.night) k *= 0.6;
        for(const f of this.features)
        {
            if(f.kind !== FeatureKind.Bend || d < f.start || d > f.start + f.len) continue;
            const into = d - f.start, left = f.start + f.len - d;
            const ramp = Math.min(1, into / RAMP, left / (RAMP * 2));
            k = k * (1 - ramp) + f.dir * f.k * ramp;
        }
        return k;
    }

    // The feature of a kind that covers d, if any.
    public At(kind : FeatureKind, d : number) : Feature | null
    {
        for(const f of this.features) if(f.kind === kind && d >= f.start && d <= f.start + f.len) return f;
        return null;
    }

    private add(kind : FeatureKind, start : number, len : number, dir = 0, k = 0, counts = true) : Feature
    {
        const f : Feature = { kind, start, len, dir, k, buildings : [] };
        this.features.push(f);
        if(counts) this.m_lastKind = kind;
        return f;
    }

    // Set pieces come out of a shuffled bag, so a night shows every one of them before any repeats;
    // bends fall between them. Gas and motels come in strips or downtown, whichever is due.
    private nextFromBag() : FeatureKind
    {
        const r = this.m_rng;
        if(this.m_bag.length === 0)
        {
            this.m_bag.push(...BAG);
            for(let i = this.m_bag.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = this.m_bag[i]; this.m_bag[i] = this.m_bag[j]; this.m_bag[j] = x; }
            // Never the same piece twice in a row across a refill.
            const n = this.m_bag.length - 1;
            if(this.m_bag[n] === this.m_lastKind) { const x = this.m_bag[0]; this.m_bag[0] = this.m_bag[n]; this.m_bag[n] = x; }
        }
        return this.m_bag.pop()!;
    }

    // The next piece from the bag that ends before gas is due, or a strip if none does. Pieces
    // skipped go back in the bag for later.
    private pickFitting(d : number) : FeatureKind
    {
        const skipped : FeatureKind[] = [];
        let kind : FeatureKind = FeatureKind.Strip;
        for(let i = 0; i < BAG.length; i++)
        {
            const k = this.nextFromBag();
            if(d + (LENGTH[k] ?? 0) - this.m_lastGas <= GAS_EVERY) { kind = k; break; }
            skipped.push(k);
        }
        this.m_bag.push(...skipped);
        return kind;
    }

    private genNight() : void
    {
        const r = this.m_rng;
        const d = this.m_cursor + 60 + r() * 100;
        // Leaves room for the longest feature, so gas never ends up much further apart than this.
        let needGas = d + 420 - this.m_lastGas > GAS_EVERY;
        let wantMotel = d - this.m_lastMotel > MOTEL_EVERY;
        // One stop strip serves both when the other is nearly due, which leaves more road for
        // the set pieces.
        if(needGas && d - this.m_lastMotel > MOTEL_EVERY * 0.6) wantMotel = true;
        if(wantMotel && d + 800 - this.m_lastGas > GAS_EVERY) needGas = true;

        let kind : FeatureKind;
        if(needGas || wantMotel) kind = this.m_lastKind !== FeatureKind.City && r() < 0.35 ? FeatureKind.City : FeatureKind.Strip;
        else if(this.m_lastKind !== FeatureKind.Bend && r() < 0.22) kind = FeatureKind.Bend;
        else kind = this.pickFitting(d);

        // A piece with no gas in it has to end before gas is well overdue: if none fits, gas
        // comes first.
        let forceGas = false;
        if(kind === FeatureKind.Strip && !needGas && !wantMotel) forceGas = true;

        // A sky event over whatever comes, after a short gap since the last one.
        if(d > this.m_skyFree)
        {
            if(this.m_skyBag.length === 0)
            {
                this.m_skyBag.push(...SKY_BAG);
                for(let i = this.m_skyBag.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = this.m_skyBag[i]; this.m_skyBag[i] = this.m_skyBag[j]; this.m_skyBag[j] = x; }
            }
            const sky = this.m_skyBag.pop()!, slen = SKY_LEN[sky] ?? 600;
            // A lighthouse shows from well before its stretch: not from inside the last tunnel or downtown.
            const s0 = sky === FeatureKind.Lighthouse ? Math.max(d - 40, this.m_coveredEnd + 200) : d - 40;
            this.add(sky, s0, slen, 0, 0, false);
            this.m_skyFree = s0 + slen + SKY_GAP + r() * 400;
        }

        switch(kind)
        {
            case FeatureKind.Bend:
            {
                const dir = r() < 0.5 ? -1 : 1;
                const blen = 90 + r() * 60;
                this.add(kind, d, blen, dir, BEND_K * (0.85 + r() * 0.2));
                this.m_cursor = d + blen;
                // Sometimes an S: a second bend the other way straight after.
                if(r() < 0.35)
                {
                    const len2 = 80 + r() * 50;
                    this.add(kind, d + blen + 36, len2, -dir, BEND_K * (0.85 + r() * 0.2));
                    this.m_cursor = d + blen + 36 + len2;
                }
                break;
            }
            case FeatureKind.Tunnel:
            {
                const tlen = Math.min(TUNNEL_MIN + r() * (TUNNEL_MAX - TUNNEL_MIN), GAS_EVERY - (d - this.m_lastGas));
                this.add(kind, d, tlen);
                this.m_cursor = d + tlen;
                break;
            }
            case FeatureKind.Pier:
            {
                // Scenery on the far shore: the road itself is plain, so the next piece can follow soon.
                this.add(kind, d, 520);
                this.m_cursor = d + 180;
                break;
            }
            case FeatureKind.Bridge:
            {
                const blen = 300 + r() * 80;
                this.add(kind, d, blen);
                this.m_cursor = d + blen;
                break;
            }
            case FeatureKind.Works:
            {
                // The warning sign stands 60 before (painted); then the right lane is coned off.
                this.add(kind, d + 60, WORKS_LEN);
                this.m_cursor = d + 60 + WORKS_LEN + 20;
                break;
            }
            case FeatureKind.Train:
            {
                this.add(kind, d, TRAIN_LEN);
                this.m_cursor = d + TRAIN_LEN;
                break;
            }
            case FeatureKind.Meet:
            {
                // A lot of neon lit cars on the right, a short stretch.
                this.add(kind, d, MEET_LEN);
                this.m_cursor = d + MEET_LEN + 30;
                break;
            }
            case FeatureKind.City:
            {
                const f = this.add(kind, d, CITY_LEN);
                if(needGas || r() < 0.4) this.addStop(f, StopKind.Gas, d + 150, 3.9);
                if(wantMotel) this.addStop(f, StopKind.Motel, d + 340, 4.4);
                this.m_cursor = d + CITY_LEN;
                break;
            }
            default:
            {
                const f = this.add(FeatureKind.Strip, d, 330);
                const b = f.buildings;
                b.push({ kind : 'sign', d : d + 14, x : 2.6 });
                if(needGas || forceGas || r() < 0.3) this.addStop(f, StopKind.Gas, d + 80, 3.9);
                else b.push({ kind : r() < 0.5 ? 'drivein' : 'video', d : d + 80, x : 4.2 });
                b.push({ kind : 'diner', d : d + 140, x : 4.0 });
                b.push({ kind : 'arcade', d : d + 196, x : 3.8 });
                if(wantMotel) this.addStop(f, StopKind.Motel, d + 262, 4.4);
                else b.push({ kind : r() < 0.5 ? 'video' : 'drivein', d : d + 262, x : 4.2 });
                this.m_cursor = d + 330;
                break;
            }
        }
        if(kind === FeatureKind.City || kind === FeatureKind.Tunnel)
        {
            this.clearSky(d - (kind === FeatureKind.City ? 160 : 60), this.m_cursor);
            this.m_coveredEnd = this.m_cursor;
        }
    }

    // Keeps open sky events off a stretch whose sky is hidden: downtown (its towers show from well
    // before) or a tunnel. Fireworks and meteors end before it; one left too short, or a
    // lighthouse in view of it, goes back in the bag to come straight after. One already playing
    // can still end early, never suddenly; a lighthouse already in view is left alone.
    private clearSky(from : number, to : number) : void
    {
        for(let i = this.features.length - 1; i >= 0; i--)
        {
            const f = this.features[i];
            if(!OPEN_SKY.includes(f.kind)) continue;
            const lh = f.kind === FeatureKind.Lighthouse, at = f.start + f.len * 0.55;
            const v0 = lh ? at - 520 : f.start, v1 = lh ? at - 140 : f.start + f.len;
            if(v1 <= from || v0 >= to) continue;
            const live = v0 < this.m_dist + 20;
            if(!lh && (live || from - f.start >= SKY_KEEP)) { f.len = Math.max(from - f.start, this.m_dist + 90 - f.start); continue; }
            if(live) continue;
            this.features.splice(i, 1);
            this.m_skyBag.push(f.kind);
            this.m_skyFree = to + 20;
        }
    }

    private addStop(f : Feature, kind : StopKind, d : number, x : number) : void
    {
        f.buildings.push({ kind : kind === StopKind.Gas ? 'gas' : 'motel', d, x });
        this.stops.push({ kind, d, x, used : false });
        if(kind === StopKind.Gas) this.m_lastGas = d; else this.m_lastMotel = d;
    }

    private genDay() : void
    {
        const r = this.m_rng;
        const d = this.m_cursor + 200 + r() * 260;
        const len = 120 + r() * 90;
        this.add(FeatureKind.Bend, d, len, r() < 0.5 ? -1 : 1, DAY_BEND_K * (0.8 + r() * 0.4));
        this.m_cursor = d + len;
    }
}
