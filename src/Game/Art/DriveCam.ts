// The camera both painters share: where the road bends ahead, how far the backdrop has slid with
// the turn, and how the car leans. The backdrop slides by the curvature just ahead, eased, as the
// approved mockup did; a heading that kept adding up would carry the sun off for good after a few
// bends the same way.

import { StopPhase, World, type Sim } from "../Sim";
import { BendAt, FillBend, MakeFrame, PZ, SKY_PAD, type RoadFrame } from "./Airbrush";

const SHIFT_PER_CURV = 4500;
// How far the camera slides right to frame the car parked at a stop.
const STOP_CAM_X = 1.1;

export class DriveCam
{
    public readonly frame : RoadFrame = MakeFrame();
    public shift : number = 14;
    public tilt : number = 0;
    private m_lastT : number = -1;
    private m_curv : (d : number) => number;
    private m_sim : Sim;

    constructor(sim : Sim)
    {
        this.m_sim = sim;
        this.m_curv = d => sim.route.Curv(d);
    }

    public Update(t : number) : void
    {
        const sim = this.m_sim, s = this.frame;
        const dt = this.m_lastT < 0 ? 1 : Math.min(0.1, Math.max(0, t - this.m_lastT));
        this.m_lastT = t;
        const scale = sim.world === World.Day ? 0.6 : 1;
        s.t = t;
        s.offset = sim.dist;
        FillBend(s, this.m_curv, scale);
        s.camX = sim.x * 0.55 + BendAt(s, PZ) + sim.StopLean() * STOP_CAM_X;

        const target = Math.max(-SKY_PAD + 20, Math.min(SKY_PAD - 20, -sim.route.Curv(sim.dist + 12) * scale * SHIFT_PER_CURV + 14));
        this.shift += (target - this.shift) * (1 - Math.exp(-dt * 2.2));

        // Lean into lane changes and a little into the bend.
        const ease = sim.GetMoveEase();
        let lean = (sim.toX - sim.fromX) * Math.sin(Math.PI * ease) * 0.1;
        if(sim.stop !== StopPhase.None) lean *= 0.35;
        this.tilt = Math.max(-0.14, Math.min(0.14, lean)) + sim.route.Curv(sim.dist + PZ) * scale * 3;
    }
}
