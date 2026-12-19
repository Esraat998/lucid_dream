// The drive's rules: three lanes, traffic, lane changes, near misses, the chain, boosts, crashes,
// fuel, pulling in for gas or a night at a motel, the dream day that follows and the night that
// falls after it. One endless run that ends when the tank runs dry. Pure and deterministic (no
// Math.sin/cos/pow, no clock reads, seeded RNG), so the live game, the bots and the headless
// checks all run the same drive.
//
// Depth `z` is distance ahead of the camera in world units; the player's car sits at PZ. Traffic
// lives in its own frame (`zr`) and the road scrolls by `rel`, the distance the player has gained
// on it, so a car's depth is zr - rel. All traffic moves at one speed, which keeps the gaps the
// generator promised. Bends are only drawn: the sim works in road space.

import { KM } from "./Format";
import { Mulberry32 } from "./Rng";
import { FeatureKind, Route, StopKind, type Feature, type Stop } from "./Route";

export const LANES = [-1.15, 0, 1.15];
export const PZ = 2.6;
export const HIT_DX = 0.8;          // cars overlap sideways under this
export const CAR_LEN = 1.3;         // and in depth under this
export const NEAR_DZ = 4.6;         // leaving a car's lane closer than this is a near miss
export const CLOSE_DZ = 2.5;        // and closer than this is a close one
export const SPAWN_Z = 66;
export const BASE_SPEED = 22;
export const BOOST_SPEED = 30;
export const LANE_TIME = 0.24;
export const CHAIN_TIME = 5;
export const BOOST_EVERY = 5;
export const BOOST_TIME = 4;
export const MAX_MULT = 9;
export const INVULN_TIME = 1.4;
export const COUNTDOWN = 2.4;
export const NEAR_POINTS = 500;
export const CLOSE_POINTS = 750;
export const BUBBLE_POINTS = 250;
export const DIST_POINTS = 5;       // per world unit
const ACCEL = 9;
const KNOCK_TIME = 0.7;

// Fuel: a full tank is about 160 seconds of night driving, so one gas station can be skipped
// while the tank is over half. Dreams burn much less.
export const FUEL_PER_UNIT = 1 / 3600;
export const DAY_FUEL = 0.3;
export const LOW_FUEL = 0.25;
export const VERY_LOW_FUEL = 0.1;
export const CRASH_FUEL = 0.04;
export const BUBBLE_FUEL = 0.02;
export const FILL_RATE = 0.3;       // tank per second at the pump

// Stops. The car parks beside the building, PARK_DZ short of it, off the road to the right.
export const PARK_X = 3.3;
export const PARK_DZ = 4.5;
export const OFFER_MIN = 10;        // how far ahead (from the car) a stop can still be taken
// A press this far out books the stop: the car pulls in as soon as the offer opens.
export const BOOK_AHEAD = 150;
export const OFFER_MAX = 78;
// Coming up to a stop the car eases off to this, boost or not, so there is time to decide.
// A gas station with the tank nearly full is not worth slowing for.
export const APPROACH_SPEED = 15;
const APPROACH_LEAD = 25;           // starts slowing this far before the offer opens
const APPROACH_FUEL = 0.85;
const PULL_TIME = 1.2;
const PULL_SPEED = 19;
const PULL_DECEL = 8;
// The car rolls up the right lane and only swings off the road this close to where it stops, so
// it never cuts across the forecourt next door (downtown that is a tower block).
const SWING_AT = 13;
// The right lane is kept clear of traffic around a stop, from this far before it to just after.
const STOP_CLEAR_BEFORE = 150, STOP_CLEAR_AFTER = 25;
const LEAVE_TIME = 1.4;
const FULL_WAIT = 1.4;              // a full tank drives on by itself after this

// The motel night, in seconds from parking.
export const SLEEP_LIGHT_OFF = 1.3;
export const SLEEP_WASH = 2.0;
export const SLEEP_SWITCH = 3.4;
export const SLEEP_WAKE = 3.8;
export const WASH_OUT = 1.6;

export const DAY_LENGTH = 60;
export const SUNSET_WASH = 2.4;

export const enum CarState { Live, Knocked }

export interface Car
{
    id : number;
    lane : number;
    x : number;
    zr : number;
    z : number;
    paint : number;            // 0..3, picks the body colour
    state : CarState;
    threat : number;           // closest depth seen while in the player's path
    passed : boolean;
    knockT : number;
    knockV : number;
}

// Floating dream bubbles by day: drive through one for a little fuel and points.
export interface Bubble
{
    id : number;
    lane : number;
    x : number;
    d : number;                // world distance
    taken : number;            // sim time it was taken, or -1
}

export type SimEvent =
    | { type : 'near', side : number, close : boolean, points : number, mult : number }
    | { type : 'crash', side : number }
    | { type : 'cones' }
    | { type : 'boost' }
    | { type : 'lane', dir : number }
    | { type : 'go' }
    | { type : 'lowfuel', level : number }
    | { type : 'empty' }
    | { type : 'pullin', kind : StopKind }
    | { type : 'parked', kind : StopKind }
    | { type : 'full' }
    | { type : 'leave' }
    | { type : 'lightsoff' }
    | { type : 'day' }
    | { type : 'night' }
    | { type : 'bubble', points : number }
    | { type : 'end' };

export const enum Phase { Countdown, Run, Done }
export const enum StopPhase { None, PullIn, Parked, Sleep, PullOut }
export const enum World { Night, Day }

export interface SimInput
{
    left : boolean;            // edges: one lane per press
    right : boolean;
    pull : boolean;            // take the stop on offer
    go : boolean;              // drive on from the pump
}

interface TrafficDef
{
    speed : number;
    gapMin : number;
    gapMax : number;
    pairChance : number;
    staggerChance : number;
}

const NIGHT_TRAFFIC : TrafficDef = { speed : 11, gapMin : 17, gapMax : 25, pairChance : 0.15, staggerChance : 0.1 };
const DAY_TRAFFIC : TrafficDef = { speed : 9, gapMin : 22, gapMax : 32, pairChance : 0.08, staggerChance : 0.1 };
// Night traffic thickens over this much night driving.
const RAMP_KM = 8;

export class Sim
{
    public readonly seed : number;
    public readonly route : Route;
    public phase : Phase = Phase.Countdown;
    public countdown : number = COUNTDOWN;

    // Player
    public lane : number = 1;
    public x : number = LANES[1];
    public fromX : number = LANES[1];
    public toX : number = LANES[1];
    public moveT : number = 1;
    public moveDur : number = LANE_TIME;
    public speed : number = 0;
    public invuln : number = 0;
    public boostT : number = 0;
    public ghost : boolean = false;    // pulling in or out: traffic passes through

    // Progress
    public elapsed : number = 0;
    public dist : number = 0;
    public nightDist : number = 0;
    public rel : number = 0;
    public score : number = 0;
    public chain : number = 0;
    public chainT : number = 0;
    public bestChain : number = 0;
    public nears : number = 0;
    public crashes : number = 0;
    public fillUps : number = 0;
    public days : number = 0;

    // Fuel and stops
    public fuel : number = 1;
    public outOfGas : boolean = false;
    public offer : Stop | null = null;
    public stop : StopPhase = StopPhase.None;
    public stopRef : Stop | null = null;
    public stopT : number = 0;
    public fullT : number = -1;        // time since the tank filled, or -1
    public leaving : boolean = false;  // asked to drive on; waits for a gap in the right lane
    public approach : boolean = false; // easing off for a stop ahead
    public booked : Stop | null = null; // asked for before its offer opened
    private m_next : Stop | null = null; // the next stop ahead, in sight

    // Day and night
    public world : World = World.Night;
    public worldT : number = 0;        // seconds since this night or day began
    public washA : number = 0;         // full-screen colour wash for the changes, 0..1
    public washDream : boolean = true; // dream white-pink, or sunset orange
    private m_washOut : number = 0;

    public cars : Car[] = [];
    public bubbles : Bubble[] = [];
    // Events from the last Step only. Views read them once.
    public events : SimEvent[] = [];

    private m_rng : () => number;
    private m_bubbleRng : () => number;
    private m_traffic : TrafficDef = NIGHT_TRAFFIC;
    private m_nextZr : number = 40;
    private m_nextId : number = 1;
    private m_lastFree : number = -1;     // open lane of the last pair, or -1
    private m_passT : number = 0;
    private m_nextBubble : number = 0;
    private m_warned : number = 0;        // 1 after the low warning, 2 after the very low one
    private m_brakeTo : number = 0;
    private m_swung : boolean = false;

    constructor(seed : number)
    {
        this.seed = seed;
        this.route = new Route(seed);
        this.m_rng = Mulberry32(seed);
        this.m_bubbleRng = Mulberry32(seed ^ 0x2545f491);
        this.route.Ensure(0);
        this.spawnAhead();
    }

    public GetMult() : number { return Math.min(MAX_MULT, 1 + this.chain); }
    public TrafficSpeed() : number { return this.m_traffic.speed; }
    public Driving() : boolean { return this.stop === StopPhase.None && this.phase === Phase.Run; }

    // 0..1 progress of the current lane change, eased.
    public GetMoveEase() : number
    {
        const k = Math.min(1, this.moveT / this.moveDur);
        return k * k * (3 - 2 * k);
    }

    // How far the camera leans toward a stop, 0..1.
    public StopLean() : number
    {
        switch(this.stop)
        {
            case StopPhase.PullIn: return this.m_swung ? this.GetMoveEase() : 0;
            case StopPhase.Parked: return 1;
            // Once the dream has begun the car is back in the middle lane, so the camera is too.
            case StopPhase.Sleep: return this.world === World.Day ? 0 : 1;
            case StopPhase.PullOut: return 1 - this.GetMoveEase();
            default: return 0;
        }
    }

    public Step(dt : number, input : SimInput) : void
    {
        this.events.length = 0;
        if(this.phase === Phase.Done) return;

        if(this.stop === StopPhase.None)
        {
            if(input.left) this.steer(-1);
            if(input.right) this.steer(1);
        }
        this.moveT += dt;
        this.x = this.fromX + (this.toX - this.fromX) * this.GetMoveEase();

        if(this.phase === Phase.Countdown)
        {
            this.countdown -= dt;
            if(this.countdown > 0) return;
            this.phase = Phase.Run;
            this.speed = BASE_SPEED * 0.6;
            this.events.push({ type : 'go' });
        }

        this.elapsed += dt;
        this.worldT += dt;
        this.updateWash(dt);
        this.updateStop(dt, input);

        const tr = this.m_traffic;
        const before = this.dist;
        this.dist += this.speed * dt;
        this.rel += (this.speed - tr.speed) * dt;
        const moved = this.dist - before;
        this.score += moved * DIST_POINTS;
        if(this.world === World.Night) this.nightDist += moved;
        this.burn(moved);

        this.route.Ensure(this.dist);
        this.findOffer();
        this.spawnAhead();
        // Passing traffic only while parked at night: the dream starts on an empty road.
        if(this.stop === StopPhase.Parked || (this.stop === StopPhase.Sleep && this.world === World.Night)) this.spawnPassing(dt);
        this.updateCars(dt);
        if(this.world === World.Day) this.updateBubbles();

        if(this.lane === 2 && this.stop === StopPhase.None && !this.ghost && this.ClosedAt(this.dist + PZ)) this.hitCones();

        if(this.chainT > 0)
        {
            this.chainT -= dt;
            if(this.chainT <= 0) this.chain = 0;
        }
        if(this.boostT > 0) this.boostT -= dt;
        if(this.invuln > 0) this.invuln -= dt;

        if(this.world === World.Day)
        {
            if(this.worldT >= DAY_LENGTH - SUNSET_WASH && this.m_washOut <= 0) { this.washDream = false; this.washA = Math.min(1, (this.worldT - (DAY_LENGTH - SUNSET_WASH)) / SUNSET_WASH); }
            if(this.worldT >= DAY_LENGTH) this.beginNight();
        }

        if(this.outOfGas && this.speed <= 0.05 && this.stop === StopPhase.None) this.finish();
    }

    // Roadworks: the coned off stretch of the right lane covering world distance d, if any. The
    // taper starts a little before the feature so the first cone is the start.
    public ClosedAt(d : number) : Feature | null
    {
        for(const f of this.route.features) if(f.kind === FeatureKind.Works && d >= f.start - 2 && d <= f.start + f.len) return f;
        return null;
    }

    // True while the right lane is closed here or within `ahead` of the car.
    public LaneClosedSoon(ahead : number) : boolean
    {
        const d = this.dist + PZ;
        for(const f of this.route.features) if(f.kind === FeatureKind.Works && d + ahead >= f.start - 2 && d <= f.start + f.len) return true;
        return false;
    }

    // Stars, goals and the clock are gone: the run is scored and the save keeps the best.
    public Km() : number { return this.dist / KM; }

    // A cheap fingerprint of the whole state, for determinism checks.
    public Hash() : number
    {
        let h = 2166136261;
        const mix = (v : number) => { h = Math.imul(h ^ Math.round(v * 1000), 16777619); };
        mix(this.x); mix(this.dist); mix(this.rel); mix(this.score); mix(this.fuel); mix(this.chain); mix(this.nears); mix(this.crashes);
        mix(this.days); mix(this.fillUps); mix(this.world);
        for(const c of this.cars) { mix(c.id); mix(c.x); mix(c.zr); }
        return h >>> 0;
    }

    // ---- driving ----------------------------------------------------------------------------

    private steer(dir : number) : void
    {
        const lane = Math.max(0, Math.min(2, this.lane + dir));
        if(lane === this.lane) return;
        if(lane === 2 && (this.ClosedAt(this.dist + PZ) || this.ClosedAt(this.dist + PZ + 2))) return;
        this.lane = lane;
        this.moveTo(LANES[lane], LANE_TIME * Math.max(0.55, Math.abs(LANES[lane] - this.x) / 1.15));
        this.events.push({ type : 'lane', dir });
    }

    private moveTo(x : number, dur : number) : void
    {
        this.fromX = this.x;
        this.toX = x;
        this.moveT = 0;
        this.moveDur = dur;
    }

    private cruise(dt : number) : void
    {
        let target = this.boostT > 0 ? BOOST_SPEED : BASE_SPEED;
        if(this.approach) target = APPROACH_SPEED;
        if(this.outOfGas) target = 0;
        if(this.speed < target) this.speed = Math.min(target, this.speed + ACCEL * dt);
        else this.speed = Math.max(target, this.speed - ACCEL * (this.outOfGas ? 0.45 : this.approach ? 1.3 : 0.6) * dt);
    }

    private burn(moved : number) : void
    {
        if(this.outOfGas || moved <= 0) return;
        this.fuel -= moved * FUEL_PER_UNIT * (this.world === World.Day ? DAY_FUEL : 1);
        if(this.fuel < LOW_FUEL && this.m_warned < 1) { this.m_warned = 1; this.events.push({ type : 'lowfuel', level : 1 }); }
        if(this.fuel < VERY_LOW_FUEL && this.m_warned < 2) { this.m_warned = 2; this.events.push({ type : 'lowfuel', level : 2 }); }
        if(this.fuel <= 0)
        {
            this.fuel = 0;
            this.outOfGas = true;
            this.boostT = 0;
            this.events.push({ type : 'empty' });
        }
    }

    private addFuel(f : number) : void
    {
        this.fuel = Math.min(1, this.fuel + f);
        if(this.fuel > 0) this.outOfGas = false;
        if(this.fuel >= VERY_LOW_FUEL && this.m_warned === 2) this.m_warned = 1;
        if(this.fuel >= LOW_FUEL) this.m_warned = 0;
    }

    private finish() : void
    {
        this.phase = Phase.Done;
        this.events.push({ type : 'end' });
    }

    // ---- stops ------------------------------------------------------------------------------

    // The stop the player can take right now: the next unused one in range ahead. A car coasting
    // on an empty tank can still roll into one.
    private findOffer() : void
    {
        this.offer = null;
        this.approach = false;
        this.m_next = null;
        if(this.booked && (this.booked.used || this.booked.d - (this.dist + PZ) < OFFER_MIN)) this.booked = null;
        if(this.stop !== StopPhase.None || this.world !== World.Night || this.washA > 0.5) return;
        if(this.outOfGas && this.speed < 1) return;
        for(const s of this.route.stops)
        {
            if(s.used) continue;
            const ahead = s.d - (this.dist + PZ);
            if(ahead < OFFER_MIN || ahead > BOOK_AHEAD) continue;
            this.m_next = s;
            if(ahead > OFFER_MAX + APPROACH_LEAD && this.booked !== s) return;
            this.approach = s.kind === StopKind.Motel || this.fuel < APPROACH_FUEL || this.booked === s;
            if(ahead <= OFFER_MAX) this.offer = s;
            return;
        }
    }

    private updateStop(dt : number, input : SimInput) : void
    {
        this.stopT += dt;
        switch(this.stop)
        {
            case StopPhase.None:
                this.cruise(dt);
                if(input.pull && !this.offer && this.m_next) this.booked = this.m_next;
                if(this.offer && ((input.pull) || this.booked === this.offer)) this.pullIn(this.offer);
                break;

            case StopPhase.PullIn:
            {
                // Roll up the side at a steady pace, then brake firmly so the car stops exactly
                // beside the building (a tap far out would otherwise mean a long crawl).
                const rem = this.m_brakeTo - this.dist;
                if(!this.m_swung && rem <= SWING_AT) { this.m_swung = true; this.moveTo(PARK_X, PULL_TIME); }
                if(rem <= 0.05)
                {
                    this.dist = Math.max(this.dist, this.m_brakeTo);
                    this.speed = 0;
                    this.park();
                    break;
                }
                const cap = Math.sqrt(2 * PULL_DECEL * rem);
                if(this.speed < PULL_SPEED && this.speed < cap) this.speed = Math.min(PULL_SPEED, cap, this.speed + ACCEL * dt);
                else this.speed = Math.max(0.4, Math.min(this.speed, cap));
                break;
            }

            case StopPhase.Parked:
            {
                this.speed = 0;
                if(this.fuel < 1)
                {
                    this.addFuel(FILL_RATE * dt);
                    if(this.fuel >= 1) { this.fullT = 0; this.events.push({ type : 'full' }); }
                }
                else this.fullT += dt;
                if(input.go && this.stopT > 0.8) this.leaving = true;
                if(this.leaving || this.fullT > FULL_WAIT) this.pullOut();
                break;
            }

            case StopPhase.Sleep:
            {
                this.speed = 0;
                const t = this.stopT, t0 = t - dt;
                if(t0 < SLEEP_LIGHT_OFF && t >= SLEEP_LIGHT_OFF) this.events.push({ type : 'lightsoff' });
                if(t >= SLEEP_WASH && t < SLEEP_SWITCH) { this.washDream = true; this.washA = (t - SLEEP_WASH) / (SLEEP_SWITCH - SLEEP_WASH); }
                if(t0 < SLEEP_SWITCH && t >= SLEEP_SWITCH) this.beginDay();
                if(t >= SLEEP_WAKE) { this.stop = StopPhase.None; this.ghost = false; }
                break;
            }

            case StopPhase.PullOut:
                this.cruise(dt);
                if(this.moveT >= this.moveDur) { this.stop = StopPhase.None; this.ghost = false; }
                break;
        }
    }

    private pullIn(s : Stop) : void
    {
        s.used = true;
        this.booked = null;
        this.stop = StopPhase.PullIn;
        this.stopRef = s;
        this.stopT = 0;
        this.ghost = true;
        this.boostT = 0;
        // A late pull in stops a little past the pump rather than slamming on the brakes.
        this.m_brakeTo = Math.max(s.d - PZ - PARK_DZ, this.dist + this.speed * this.speed / (2 * PULL_DECEL * 1.6));
        // Into the right lane now, off the road near the stop (see SWING_AT).
        this.m_swung = false;
        this.lane = 2;
        this.moveTo(LANES[2], LANE_TIME * Math.max(0.55, Math.abs(LANES[2] - this.x) / 1.15));
        if(this.m_brakeTo - this.dist <= SWING_AT) { this.m_swung = true; this.moveTo(PARK_X, PULL_TIME); }
        this.events.push({ type : 'pullin', kind : s.kind });
    }

    private park() : void
    {
        const s = this.stopRef!;
        this.stopT = 0;
        this.fullT = -1;
        this.leaving = false;
        this.m_passT = 0.6;
        if(s.kind === StopKind.Gas)
        {
            this.stop = StopPhase.Parked;
            this.fillUps++;
            if(this.fuel >= 1) this.fullT = 0;
        }
        else this.stop = StopPhase.Sleep;
        this.events.push({ type : 'parked', kind : s.kind });
    }

    private pullOut() : void
    {
        // Waits for a gap in the right lane.
        for(const c of this.cars) if(c.lane === 2 && c.state === CarState.Live && c.z > PZ - 2.5 && c.z < PZ + 7) return;
        this.stop = StopPhase.PullOut;
        this.stopT = 0;
        this.leaving = false;
        this.lane = 2;
        this.moveTo(LANES[2], LEAVE_TIME);
        this.events.push({ type : 'leave' });
    }

    // ---- day and night ----------------------------------------------------------------------

    private updateWash(dt : number) : void
    {
        if(this.m_washOut > 0)
        {
            this.m_washOut = Math.max(0, this.m_washOut - dt);
            this.washA = this.m_washOut / WASH_OUT;
        }
    }

    private clearRoad() : void
    {
        this.cars.length = 0;
        this.bubbles.length = 0;
        this.m_nextZr = this.rel + 46;
        this.m_lastFree = -1;
    }

    private beginDay() : void
    {
        this.world = World.Day;
        this.worldT = 0;
        this.days++;
        this.m_traffic = DAY_TRAFFIC;
        this.route.Reset(this.dist, false);
        this.route.Ensure(this.dist);
        this.clearRoad();
        this.m_nextBubble = this.dist + 30;
        // Wake up in the middle lane, ready to go.
        this.lane = 1;
        this.x = this.fromX = this.toX = LANES[1];
        this.moveT = this.moveDur;
        this.stopRef = null;
        this.washA = 1;
        this.m_washOut = WASH_OUT;
        this.events.push({ type : 'day' });
    }

    private beginNight() : void
    {
        this.world = World.Night;
        this.worldT = 0;
        this.m_traffic = NIGHT_TRAFFIC;
        this.route.Reset(this.dist, true);
        this.route.Ensure(this.dist);
        this.clearRoad();
        this.washDream = false;
        this.washA = 1;
        this.m_washOut = WASH_OUT * 1.5;
        this.events.push({ type : 'night' });
    }

    // ---- bubbles ----------------------------------------------------------------------------

    private updateBubbles() : void
    {
        const r = this.m_bubbleRng;
        while(this.m_nextBubble < this.dist + 90)
        {
            const lane = Math.floor(r() * 3);
            this.bubbles.push({ id : this.m_nextId++, lane, x : LANES[lane], d : this.m_nextBubble, taken : -1 });
            this.m_nextBubble += 90 + r() * 70;
        }
        let w = 0;
        for(const b of this.bubbles)
        {
            const z = b.d - this.dist;
            if(b.taken < 0 && z < PZ + 0.7 && z > PZ - 0.9)
            {
                const dx = b.x - this.x;
                if(dx < 0.7 && dx > -0.7)
                {
                    b.taken = this.elapsed;
                    this.addFuel(BUBBLE_FUEL);
                    this.score += BUBBLE_POINTS;
                    this.events.push({ type : 'bubble', points : BUBBLE_POINTS });
                }
            }
            if(z > 0.4 || (b.taken >= 0 && this.elapsed - b.taken < 0.6)) this.bubbles[w++] = b;
        }
        this.bubbles.length = w;
    }

    // ---- traffic ----------------------------------------------------------------------------

    private updateCars(dt : number) : void
    {
        const cars = this.cars;
        for(let i = 0; i < cars.length; i++)
        {
            const c = cars[i];
            c.z = c.zr - this.rel;
            if(c.state === CarState.Knocked)
            {
                c.knockT += dt;
                c.x += c.knockV * dt;
                c.knockV *= 0.9;
                continue;
            }
            if(c.lane === 2 && this.ClosedAt(this.dist + c.z + 8)) this.mergeLeft(c);
            else if(c.lane === 2 && c.z > 12 && this.stopClear(this.dist + c.z)) this.clearForStop(c);
            if(c.lane < 0) continue;
            const lx = LANES[c.lane];
            if(c.x !== lx) c.x = c.x < lx ? Math.min(lx, c.x + 3.5 * dt) : Math.max(lx, c.x - 3.5 * dt);
            const dx = c.x - this.x;
            const dz = c.z - PZ;
            // A car that has pulled ahead of the player (passing a parked car) can be passed again.
            if(c.passed && dz > CAR_LEN + 0.5) { c.passed = false; c.threat = Infinity; }
            if(dx < HIT_DX && dx > -HIT_DX && !this.ghost)
            {
                if(dz < CAR_LEN && dz > -CAR_LEN)
                {
                    if(this.invuln <= 0) this.crash(c, dx);
                    else c.threat = Infinity;   // passed through while recovering: no credit
                    continue;
                }
                if(dz > 0 && dz < c.threat) c.threat = dz;
            }
            if(!c.passed && dz <= -CAR_LEN)
            {
                c.passed = true;
                if(c.threat <= NEAR_DZ) this.nearMiss(dx >= 0 ? 1 : -1, c.threat <= CLOSE_DZ);
            }
        }

        // Drop cars behind the camera, knocked cars once they have tumbled away, and cars that had
        // no room to leave a closed lane (always far off).
        let w = 0;
        for(let i = 0; i < cars.length; i++)
        {
            const c = cars[i];
            if(c.z < 0.4 || (c.state === CarState.Knocked && c.knockT > KNOCK_TIME) || c.lane < 0) continue;
            cars[w++] = c;
        }
        cars.length = w;
    }

    // A car reaching the roadworks moves over a lane if that leaves the player a way through;
    // otherwise, while still far ahead, it turns off and is gone. Close by it moves over anyway.
    private mergeLeft(c : Car) : void
    {
        for(const o of this.cars)
        {
            if(o === c || o.state !== CarState.Live || o.lane === 2 || o.lane < 0) continue;
            if(o.zr > c.zr - 10 && o.zr < c.zr + 10 && c.z > 30) { c.lane = -1; return; }
        }
        c.lane = 1;
    }

    private nearMiss(side : number, close : boolean) : void
    {
        this.chain++;
        this.chainT = CHAIN_TIME;
        this.nears++;
        if(this.chain > this.bestChain) this.bestChain = this.chain;
        const mult = this.GetMult();
        const points = (close ? CLOSE_POINTS : NEAR_POINTS) * mult;
        this.score += points;
        this.events.push({ type : 'near', side, close, points, mult });
        if(this.chain % BOOST_EVERY === 0 && !this.outOfGas)
        {
            this.boostT = BOOST_TIME;
            this.events.push({ type : 'boost' });
        }
    }

    // Driving into the cones: like a crash, and the car is pushed over into the open lane.
    private hitCones() : void
    {
        this.chain = 0;
        this.chainT = 0;
        this.boostT = 0;
        this.speed *= 0.45;
        this.invuln = INVULN_TIME;
        if(!this.outOfGas) this.fuel = Math.max(0.005, this.fuel - CRASH_FUEL * 0.5);
        this.crashes++;
        this.lane = 1;
        this.moveTo(LANES[1], LANE_TIME * 1.4);
        this.events.push({ type : 'cones' });
    }

    private crash(c : Car, dx : number) : void
    {
        const side = dx >= 0 ? 1 : -1;
        c.state = CarState.Knocked;
        c.knockT = 0;
        // The car tumbles away from any car alongside, never over one that wasn't hit: the outer
        // lanes tip toward the shoulder, the middle toward the clearer side.
        let away = c.lane === 0 ? -1 : c.lane === 2 ? 1 : side;
        if(c.lane === 1 && this.carBeside(c, c.x + away * 1.15)) away = -away;
        c.knockV = away * (c.lane === 1 && this.carBeside(c, c.x + away * 1.15) ? 1.2 : 4);
        this.chain = 0;
        this.chainT = 0;
        this.boostT = 0;
        this.speed *= 0.3;
        this.invuln = INVULN_TIME;
        if(!this.outOfGas) this.fuel = Math.max(0.005, this.fuel - CRASH_FUEL);
        this.crashes++;
        this.events.push({ type : 'crash', side });
    }

    // True where the right lane is kept clear for a stop the car may pull into.
    private stopClear(d : number) : boolean
    {
        if(this.world !== World.Night) return false;
        for(const s of this.route.stops) if(!s.used && d > s.d - STOP_CLEAR_BEFORE && d < s.d + STOP_CLEAR_AFTER) return true;
        return false;
    }

    // A right lane car in a stop's clear stretch moves over to the middle lane if it is free, or
    // turns off while still far away.
    private clearForStop(c : Car) : void
    {
        for(const o of this.cars)
        {
            if(o === c || o.state !== CarState.Live || o.lane !== 1 || o.zr < c.zr - 9 || o.zr > c.zr + 9) continue;
            if(c.z > 30) c.lane = -1;
            return;
        }
        c.lane = 1;
    }

    // A live car other than `c` near across position x, level with it.
    private carBeside(c : Car, x : number) : boolean
    {
        for(const o of this.cars) if(o !== c && o.state === CarState.Live && Math.abs(o.x - x) < 0.7 && Math.abs(o.z - c.z) < 5) return true;
        return false;
    }

    private spawnAhead() : void
    {
        while(this.m_nextZr - this.rel < SPAWN_Z) this.spawnRow();
    }

    private spawnRow() : void
    {
        const tr = this.m_traffic, rng = this.m_rng;
        let gapMin = tr.gapMin, gapMax = tr.gapMax, pair = tr.pairChance, stagger = tr.staggerChance;
        if(this.world === World.Night)
        {
            const k = Math.min(1, this.nightDist / (RAMP_KM * KM));
            gapMin -= (gapMin - 11) * k;
            gapMax -= (gapMax - 15) * k;
            pair += (0.55 - pair) * k;
            stagger += (0.25 - stagger) * k;
        }

        const zr = this.m_nextZr;
        const r = rng();
        let free = -1;
        // Near roadworks and stops only single cars in the two left lanes, so the squeeze is never a
        // wall. Traffic drifts on ahead before the car catches it, hence the margin on stops.
        const wd = this.dist + zr - this.rel;
        let works = this.stopClear(wd) || this.stopClear(wd + 60);
        for(const f of this.route.features) if(f.kind === FeatureKind.Works && wd > f.start - 110 && wd < f.start + f.len + 10) works = true;
        if(works) this.addCar(Math.floor(rng() * 2), zr);
        else if(r < pair)
        {
            free = Math.floor(rng() * 3);
            for(let l = 0; l < 3; l++) if(l !== free) this.addCar(l, zr);
        }
        else if(r < pair + stagger)
        {
            const a = Math.floor(rng() * 3);
            const b = (a + 1 + Math.floor(rng() * 2)) % 3;
            this.addCar(a, zr);
            this.addCar(b, zr + 4 + rng() * 2);
            free = 3 - a - b;
        }
        else this.addCar(Math.floor(rng() * 3), zr);

        let gap = gapMin + rng() * (gapMax - gapMin);
        // Two walls in a row whose open lanes are two apart need room for a double lane change,
        // even at boost speed.
        if(free >= 0 && this.m_lastFree >= 0) gap = Math.max(gap, Math.abs(free - this.m_lastFree) === 2 ? 14 : 10);
        this.m_lastFree = free;
        this.m_nextZr = zr + gap + (r >= pair && r < pair + stagger ? 6 : 0);
    }

    // While the car sits at a stop, traffic keeps going: cars come up from behind in the two left
    // lanes and drive off ahead. They never close the right lane the car pulls out into, and never
    // make a wall with anything near them.
    private spawnPassing(dt : number) : void
    {
        this.m_passT -= dt;
        if(this.m_passT > 0) return;
        const rng = this.m_rng;
        this.m_passT = 1.3 + rng() * 1.4;
        const lane = rng() < 0.5 ? 0 : 1;
        const zr = this.rel + 0.6;
        for(const c of this.cars) if(c.zr > zr - 9 && c.zr < zr + 9 && (c.lane === lane || c.lane !== 2)) return;
        this.addCar(lane, zr);
    }

    private addCar(lane : number, zr : number) : void
    {
        this.cars.push({
            id : this.m_nextId++, lane, x : LANES[lane], zr, z : zr - this.rel, paint : Math.floor(this.m_rng() * 4),
            state : CarState.Live, threat : Infinity, passed : false, knockT : 0, knockV : 0,
        });
    }
}
