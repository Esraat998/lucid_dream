// A 10 second trailer: quick glimpses of the night (dusk road, the bay bridge, downtown in the
// rain, fireworks, the tunnel, the night train), a dream flash, three dream worlds, then the name.
// Every shot is the real game: a Sim driven ahead by the careful bot to the moment wanted, then
// painted live by the game's own painters with the HUD left out. Cuts land on the beat of the
// title song (146 BPM). It plays on the first launch behind a "click to begin" (sound needs a
// click first) and from the title's Trailer button; Skip or Escape ends it, a plain click doesn't.

import { BrushText, ChromeText, DrawGrain, LW, type View } from "../Art/Airbrush";
import { DayPainter, type DayLook } from "../Art/Day";
import { DriveCam } from "../Art/DriveCam";
import { NightPainter, type DriveFx } from "../Art/Night";
import { Bot } from "../Bot";
import { Screen, type Game } from "../Game";
import { FeatureKind, type Route } from "../Route";
import { Phase, Sim, World, type SimInput } from "../Sim";
import { PaintPill, type Button } from "../Ui";
import { PaintTitleBackdrop, PaintWordmark, TitleScreen } from "./TitleScreen";

const BEAT = 60 / 146.25;
// The first beat of the song, from when it starts playing.
const FIRST_BEAT = 0.23;
const SEED = 3;
const PREP_LIMIT = 420;     // seconds of driving to look for a moment

type Find = (sim : Sim) => boolean;

interface Shot
{
    beats : number;
    kind : 'night' | 'day' | 'flash' | 'logo';
    find? : Find;
    fallback? : Find;
    look? : DayLook;
    caption? : string;
    // Filled in when prepared
    sim? : Sim;
    cam? : DriveCam;
    bot? : Bot;
}

const active = (route : Route, kind : FeatureKind, dist : number, from : number, to : number) : boolean =>
{
    for(const f of route.features) if(f.kind === kind && dist - f.start >= from && dist - f.start <= to) return true;
    return false;
};
const clearOf = (sim : Sim, ...kinds : FeatureKind[]) : boolean =>
{
    for(const f of sim.route.features) if(kinds.includes(f.kind) && f.start < sim.dist + 90 && f.start + f.len > sim.dist) return false;
    return true;
};

function Shots() : Shot[]
{
    return [
        { beats : 4, kind : 'night', caption : "Drive all night", find : s => s.phase === Phase.Run && s.elapsed > 2.5 },
        { beats : 2, kind : 'night', find : s => active(s.route, FeatureKind.Bridge, s.dist, 60, 160) && clearOf(s, FeatureKind.Fog), fallback : s => active(s.route, FeatureKind.Bridge, s.dist, 60, 160) },
        { beats : 2, kind : 'night', find : s => active(s.route, FeatureKind.City, s.dist, 90, 300) && active(s.route, FeatureKind.Storm, s.dist, 120, 760), fallback : s => active(s.route, FeatureKind.City, s.dist, 90, 300) },
        { beats : 2, kind : 'night', find : s => active(s.route, FeatureKind.Fireworks, s.dist, 140, 600) && clearOf(s, FeatureKind.City, FeatureKind.Tunnel, FeatureKind.Bridge) },
        { beats : 2, kind : 'night', find : s => active(s.route, FeatureKind.Tunnel, s.dist, 60, 300) },
        { beats : 2, kind : 'night', find : s => active(s.route, FeatureKind.Train, s.dist, 80, 150) },
        { beats : 1, kind : 'flash' },
        { beats : 2, kind : 'day', look : 'mall', caption : "Dream all day" },
        { beats : 2, kind : 'day', look : 'tv' },
        { beats : 2, kind : 'day', look : 'milk' },
        { beats : 5, kind : 'logo' },
    ];
}

export class TrailerScreen extends Screen
{
    private m_shots : Shot[] = Shots();
    private m_prepared : number = 0;
    private m_gate : boolean;
    private m_start : number = -1;
    private m_night = new NightPainter();
    private m_day = new DayPainter();
    private m_fx : DriveFx = { sparks : [], puffs : [], shake : 0 };
    private m_input : SimInput = { left : false, right : false, pull : false, go : false };
    private m_daySim : Sim | null = null;

    // `gate`: wait for a click before playing, so the music can start with it.
    constructor(game : Game, gate : boolean)
    {
        super(game);
        this.m_gate = gate;
        const skip : Button = { x : LW - 86, y : 14, w : 72, h : 30, label : "Skip", action : () => this.finish() };
        Object.defineProperty(skip, "y", { get : () => game.view.y0 + 14 });
        Object.defineProperty(skip, "enabled", { get : () => !this.m_gate });
        this.buttons.push(skip);
    }

    public Enter() : void
    {
        this.game.sound.SetDuck(1);
        if(!this.m_gate) this.begin();
    }

    public Press(_x : number, _y : number) : void
    {
        if(!this.m_gate) return;
        this.game.sound.Unlock();
        this.m_gate = false;
        this.begin();
    }

    public Key(code : string) : void
    {
        if(this.m_gate) { if(code === "Space" || code === "Enter") this.Press(0, 0); return; }
        if(code === "Escape") this.finish();
    }

    private begin() : void
    {
        while(this.m_prepared < this.m_shots.length) this.prepare(this.m_shots[this.m_prepared++]);
        this.game.sound.PlayTrack('title');
        this.m_start = -1;
    }

    private finish() : void
    {
        const save = this.game.save;
        if(!save.data.seenTrailer) { save.data.seenTrailer = true; save.Write(); }
        this.game.Go(new TitleScreen(this.game));
    }

    // Drives a fresh run ahead with the careful bot until the shot's moment comes round.
    private prepare(shot : Shot) : void
    {
        if(shot.kind === 'night')
        {
            const run = (find : Find) : [Sim, Bot] | null =>
            {
                const sim = new Sim(SEED), bot = new Bot('careful', { gasBelow : 0.6, motels : false });
                for(let i = 0; i < PREP_LIMIT * 60 && !find(sim) && sim.phase !== Phase.Done; i++) sim.Step(1 / 60, bot.Decide(sim, 1 / 60, this.m_input));
                return find(sim) ? [sim, bot] : null;
            };
            const got = run(shot.find!) ?? (shot.fallback ? run(shot.fallback) : null) ?? run(s => s.elapsed > 3)!;
            [shot.sim, shot.bot] = got;
            shot.cam = new DriveCam(shot.sim);
        }
        else if(shot.kind === 'day')
        {
            // One dream run serves all the day shots; each shows it in its own world.
            if(!this.m_daySim)
            {
                const sim = new Sim(SEED + 1), bot = new Bot('careful', { gasBelow : 0.6, motels : true });
                for(let i = 0; i < PREP_LIMIT * 60 && !(sim.world === World.Day && sim.worldT > 2.6); i++) sim.Step(1 / 60, bot.Decide(sim, 1 / 60, this.m_input));
                this.m_daySim = sim;
            }
            shot.sim = this.m_daySim;
            shot.bot = new Bot('steady', { gasBelow : 0.6, motels : true });
            shot.cam = shot.cam ?? new DriveCam(shot.sim);
        }
    }

    // Which shot plays at trailer time `tt`, and how far into it.
    private at(tt : number) : [number, number]
    {
        let t0 = 0;
        for(let i = 0; i < this.m_shots.length; i++)
        {
            const end = i === 0 ? FIRST_BEAT + this.m_shots[0].beats * BEAT : t0 + this.m_shots[i].beats * BEAT;
            if(tt < end) return [i, tt - t0];
            t0 = end;
        }
        return [this.m_shots.length, tt - t0];
    }

    public Update(dt : number) : void
    {
        if(this.m_gate)
        {
            // Prepare a shot a frame while waiting for the click.
            if(this.m_prepared < this.m_shots.length) this.prepare(this.m_shots[this.m_prepared++]);
            return;
        }
        if(this.m_start < 0) return;
        const [i] = this.at(this.game.time - this.m_start);
        if(i >= this.m_shots.length) { this.finish(); return; }
        const shot = this.m_shots[i];
        if(shot.sim && shot.bot && shot.sim.phase !== Phase.Done) shot.sim.Step(dt, shot.bot.Decide(shot.sim, dt, this.m_input));
    }

    public Paint(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        const g = this.game;
        if(this.m_gate)
        {
            PaintTitleBackdrop(ctx, v, g, t);
            ctx.textAlign = "center";
            PaintWordmark(ctx, LW / 2, 118);
            ctx.save(); ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 3); ChromeText(ctx, "CLICK TO BEGIN", LW / 2, 600, "20px Audiowide"); ctx.restore();
            DrawGrain(ctx, v, g.grain);
            ctx.textAlign = "left";
            return;
        }
        if(this.m_start < 0) this.m_start = t;
        const tt = t - this.m_start, [i, into] = this.at(tt);
        const shot = this.m_shots[Math.min(i, this.m_shots.length - 1)], len = shot.beats * BEAT;
        ctx.textAlign = "center";
        switch(shot.kind)
        {
            case 'night':
                shot.cam!.Update(t);
                this.m_night.Paint(ctx, v, g.night!, shot.sim!, shot.cam!, t, this.m_fx);
                break;
            case 'day':
                shot.cam!.Update(t);
                this.m_day.Paint(ctx, v, g.grain, shot.sim!, shot.cam!, t, this.m_fx, shot.look!);
                break;
            case 'flash':
            {
                // Night melting into the dream, as a motel stay does.
                const prev = this.m_shots[i - 1];
                if(prev?.sim) { prev.cam!.Update(t); this.m_night.Paint(ctx, v, g.night!, prev.sim, prev.cam!, t, this.m_fx); }
                ctx.fillStyle = `rgba(255,240,248,${Math.min(1, into / (len * 0.6))})`; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
                break;
            }
            case 'logo':
            {
                PaintTitleBackdrop(ctx, v, g, t);
                const a = Math.min(1, into / 0.35);
                ctx.save(); ctx.globalAlpha = a; PaintWordmark(ctx, LW / 2, 200); BrushText(ctx, v, "drive all night, dream all day", LW / 2, 418, 18, "#ffd7ea"); ctx.restore();
                DrawGrain(ctx, v, g.grain);
                // The dream's white fading off the first moments of the logo.
                if(into < 0.3) { ctx.fillStyle = `rgba(255,240,248,${1 - into / 0.3})`; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0); }
                break;
            }
        }
        // White fades in from the flash into the first dream shot.
        if(shot.kind === 'day' && i > 0 && this.m_shots[i - 1].kind === 'flash' && into < 0.35)
        {
            ctx.fillStyle = `rgba(255,240,248,${1 - into / 0.35})`; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        }
        if(shot.kind !== 'logo')
        {
            // Thin cinema bars, and the shot's caption.
            const bar = (v.y1 - v.y0) * 0.05;
            ctx.fillStyle = "#07030c"; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, bar); ctx.fillRect(v.x0, v.y1 - bar, v.x1 - v.x0, bar);
            if(shot.caption)
            {
                const a = Math.min(1, into / 0.25, (len - into) / 0.25);
                ctx.save(); ctx.globalAlpha = Math.max(0, a);
                BrushText(ctx, v, shot.caption, LW / 2, 470, 34, shot.kind === 'day' ? "#ffffff" : "#ffd7ea");
                ctx.restore();
            }
        }
        for(const b of this.buttons) PaintPill(ctx, v, b, false, b === this.pressed);
        ctx.textAlign = "left";
    }
}
