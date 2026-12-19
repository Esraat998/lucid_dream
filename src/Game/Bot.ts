// Autopilots that drive the Sim. 'careful' changes lanes early and never chases near misses (a
// new player); 'steady' dodges at an ordinary distance and gets some near misses by accident;
// 'late' waits until the last moment and lines up cars on purpose (a player who has learned the
// game). All of them pull in for gas when the tank is under `gasBelow` and take a motel when one
// is offered if `motels` is on. Used for tuning, the headless checks and the ?auto=1 replay.

import { CAR_LEN, CarState, Phase, PZ, StopPhase, World, type Sim, type SimInput } from "./Sim";
import { StopKind } from "./Route";

export type BotKind = 'careful' | 'steady' | 'late';

const NONE = 1e9;

export interface BotPlan
{
    gasBelow : number;
    motels : boolean;
}

export class Bot
{
    private m_kind : BotKind;
    private m_plan : BotPlan;
    private m_cool : number = 0;
    private m_near : number[] = [NONE, NONE, NONE];

    constructor(kind : BotKind, plan : BotPlan = { gasBelow : 0.65, motels : true })
    {
        this.m_kind = kind;
        this.m_plan = plan;
    }

    public Decide(sim : Sim, dt : number, out : SimInput) : SimInput
    {
        out.left = false;
        out.right = false;
        out.pull = false;
        out.go = false;

        const o = sim.offer;
        if(o && ((o.kind === StopKind.Gas && sim.fuel < this.m_plan.gasBelow) || (o.kind === StopKind.Motel && this.m_plan.motels)))
        {
            out.pull = true;
            return out;
        }

        if(this.m_cool > 0) { this.m_cool -= dt; return out; }
        if(sim.phase !== Phase.Run || sim.stop !== StopPhase.None || sim.moveT < sim.moveDur) return out;

        // Nearest live car ahead in each lane.
        const near = this.m_near;
        near[0] = near[1] = near[2] = NONE;
        for(const c of sim.cars)
        {
            if(c.state !== CarState.Live || c.lane < 0) continue;
            const dz = c.z - PZ;
            if(dz > -CAR_LEN - 0.4 && dz < near[c.lane]) near[c.lane] = dz;
        }

        // Roadworks ahead: the right lane counts as blocked right up to the cones.
        const closed = sim.LaneClosedSoon(45);
        if(closed) near[2] = -NONE;
        const lane = sim.lane;
        const relSpeed = sim.speed - sim.TrafficSpeed();
        const here = near[lane];
        const dodgeAt = this.m_kind === 'late' ? CAR_LEN + relSpeed * 0.14 + 1.6
            : this.m_kind === 'steady' ? CAR_LEN + relSpeed * 0.14 + 3.2 : Math.max(12, relSpeed * 1.1);

        let want = lane;
        if(here < dodgeAt || (closed && lane === 2)) want = this.bestNeighbour(lane, near, relSpeed);
        else if(sim.world === World.Day && this.bubbleLane(sim) >= 0 && this.m_kind !== 'careful')
        {
            const b = this.bubbleLane(sim);
            const l = lane + Math.sign(b - lane);
            if(near[l] > 9) want = l;
        }
        else if(this.m_kind === 'late' && here > 26)
        {
            // Line up behind a car in a neighbouring lane, if getting there is safe.
            for(const d of [-1, 1])
            {
                const l = lane + d;
                if(l < 0 || l > 2) continue;
                if(near[l] > 9 && near[l] < 24) { want = l; break; }
            }
        }

        if(want !== lane)
        {
            if(want < lane) out.left = true; else out.right = true;
            this.m_cool = 0.05;
        }
        return out;
    }

    // Lane of the nearest bubble a little ahead, or -1.
    private bubbleLane(sim : Sim) : number
    {
        let best = -1, bestZ = 1e9;
        for(const b of sim.bubbles)
        {
            const z = b.d - sim.dist - PZ;
            if(b.taken < 0 && z > 4 && z < 30 && z < bestZ && b.lane !== sim.lane) { bestZ = z; best = b.lane; }
        }
        return best;
    }

    // The clearest lane the car can get to safely, two lanes over included when the middle is
    // open. One step is taken per decision; the next decision carries on if still needed.
    private bestNeighbour(lane : number, near : number[], relSpeed : number) : number
    {
        // Room for the car's own length plus the closing distance while the lane change runs.
        const safe = (l : number, through = false) => near[l] > CAR_LEN + relSpeed * (through ? 0.45 : 0.3);
        let best = lane, bestD = near[lane];
        for(let l = 0; l < 3; l++)
        {
            if(l === lane || !safe(l)) continue;
            if(Math.abs(l - lane) === 2 && !safe(1, true)) continue;
            if(near[l] > bestD) { bestD = near[l]; best = l; }
        }
        if(best === lane) return lane;
        return lane + (best > lane ? 1 : -1);
    }
}
