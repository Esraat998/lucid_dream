// A dream world for the day drive: the looks added after the first five (cloud, pool, flower,
// candy, aqua, which live in Day.ts). DayPainter calls these layers in order, the same as for its
// own looks: the still sky (painted once per screen size into a wide canvas that slides with the
// bends), the live sky, the ground beside the road (walls, floors, ceilings too), each road row,
// the world-anchored props sorted in with the cars and bubbles, then an overlay.
//
// Coordinates are the 360 x 640 logical space of Airbrush (CAM, HY, LW). Project(s, x, z) gives a
// point on the road at x across (lanes at -1.15, 0, 1.15, edges at +-1.98) and z ahead.

import type { Pt, RoadFrame, Row, View } from "../Airbrush";

// Props repeat along the road: the n-th one sits at world distance phase + period * n, at x(n).
export interface PropRow { prop : number; period : number; phase : number; x : (n : number) => number; }

export interface DreamWorld
{
    // Four [body, dark] colour pairs for the traffic.
    traffic : [string, string][];
    grain : number;
    // The still sky into a canvas already scaled to logical units; fill x0..x0+w, y0..HY+3.
    sky(c : CanvasRenderingContext2D, v : View, x0 : number, y0 : number, w : number) : void;
    // Moving things in the sky, translated by the bend shift already.
    skyLive?(ctx : CanvasRenderingContext2D, v : View, t : number, shift : number) : void;
    // Everything beside the road under the props: ground, walls, ceilings. Rows run far to near.
    ground(ctx : CanvasRenderingContext2D, v : View, R : Row[], s : RoadFrame, t : number) : void;
    // The road surface between two rows (a is further than b); b.idx alternates for stripes.
    row(ctx : CanvasRenderingContext2D, a : Row, b : Row) : void;
    props : PropRow[];
    prop(ctx : CanvasRenderingContext2D, v : View, prop : number, n : number, p : Pt, t : number) : void;
    // Over everything but the HUD.
    overlay?(ctx : CanvasRenderingContext2D, v : View, t : number) : void;
}
