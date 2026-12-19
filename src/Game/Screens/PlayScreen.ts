// The run: one endless drive through the night, gas stops and motel nights, dream days, until the
// tank runs dry. Draws the drive, its HUD, the pause menu and the results card.
//
// Steering: tap or hold the left or right half of the screen, or the arrow keys / A and D. Each
// press moves one lane; holding repeats. A stop on offer has a ring round its sign: tap the ring
// (or press Enter / Up) to pull in. At the pump, tap anywhere (or Enter) to drive on early.
// Dev: ?auto=1 lets a bot drive, ?seed=n fixes the route, ?look=pool picks the dream.

import { BrushStroked, BrushText, ChromeText, LW, Project, RoundRect, type View } from "../Art/Airbrush";
import { DayPainter, DAY_LOOKS, type DayLook } from "../Art/Day";
import { DriveCam } from "../Art/DriveCam";
import { BarY, PaintFuel, PaintPillBar, PaintStereo, PaintThought, PillButton, StereoButton } from "../Art/Hud";
import { NightPainter, type DriveFx } from "../Art/Night";
import { Bot } from "../Bot";
import { FormatKm, FormatScore, KM } from "../Format";
import { Screen, type Game } from "../Game";
import { FeatureKind, StopKind } from "../Route";
import { CHAIN_TIME, Phase, PZ, Sim, SLEEP_LIGHT_OFF, SLEEP_SWITCH, StopPhase, World, type SimInput } from "../Sim";
import { DAY_LIST, NIGHT_LIST, SONGS, type Track } from "../Sound";
import { Hint } from "../Save";
import { FitFont, PaintPill, Wrap, type Button } from "../Ui";
import { TitleScreen } from "./TitleScreen";


// Dev jump names for ?at=, see WHATS-IN.md.
const JUMP_KINDS : Record<string, FeatureKind> = {
    bend : FeatureKind.Bend, tunnel : FeatureKind.Tunnel, pier : FeatureKind.Pier, strip : FeatureKind.Strip, bridge : FeatureKind.Bridge,
    city : FeatureKind.City, works : FeatureKind.Works, train : FeatureKind.Train, meet : FeatureKind.Meet, storm : FeatureKind.Storm,
    fireworks : FeatureKind.Fireworks, meteors : FeatureKind.Meteors, fog : FeatureKind.Fog, lighthouse : FeatureKind.Lighthouse,
};

// Controls is the keys card: before the first drive, and from the pause menu.
const enum Mode { Drive, Paused, Results, Controls }

interface Shout { text : string; t0 : number; size : number; color : string; y : number; life : number; }

const HOLD_DELAY = 0.3;
const HOLD_REPEAT = 0.2;
const RESULTS_DELAY = 1.2;
const THOUGHT_LIFE = 5;

export class PlayScreen extends Screen
{
    private m_sim : Sim;
    private m_cam : DriveCam;
    private m_night = new NightPainter();
    private m_day = new DayPainter();
    private m_fx : DriveFx = { sparks : [], puffs : [], shake : 0 };
    private m_mode : Mode = Mode.Drive;
    private m_bot : Bot | null = null;
    private m_input : SimInput = { left : false, right : false, pull : false, go : false };
    private m_pendL : number = 0;
    private m_pendR : number = 0;
    private m_pull : boolean = false;
    private m_go : boolean = false;
    private m_holdDir : number = 0;
    private m_holdKey : string | null = null;
    private m_holdT : number = 0;
    private m_shouts : Shout[] = [];
    private m_thought : string = "";
    private m_thoughtT : number = -99;
    private m_endT : number = -1;
    private m_resT : number = 0;
    private m_newBest : boolean = false;
    private m_look : DayLook = 'cloud';
    private m_lookForced : DayLook | null = null;
    private m_nightSong : number = 0;
    private m_daySong : number = 0;
    private m_barPressed : number = -1;
    private m_barPressT : number = 0;
    private m_help : boolean;
    private m_controlsBack : boolean = false;
    private m_jump : (() => void) | null = null;
    private m_driveButtons : Button[];
    private m_pauseButtons : Button[];
    private m_resultButtons : Button[] = [];

    constructor(game : Game)
    {
        super(game);
        const params = new URLSearchParams(location.search);
        let seed = (Math.random() * 0x7fffffff) | 0;
        if(import.meta.env.DEV)
        {
            if(params.has("seed")) seed = Number(params.get("seed")) | 0;
            if(params.get("auto") === "1") this.m_bot = new Bot('late', { gasBelow : 0.6, motels : true });
            const look = (params.get("look") ?? params.get("day")) as DayLook | null;
            if(look && (DAY_LOOKS as readonly string[]).includes(look)) this.m_lookForced = look;
            // Jumps for checking one piece quickly (WHATS-IN.md): ?day=<world>, ?at=<night piece>.
            if(params.has("day")) this.m_jump = () => this.devJump(sim => sim.world === World.Day && sim.worldT > 2.6, true);
            const at = params.get("at");
            if(at === "gas" || at === "motel") { const k = at === "gas" ? StopKind.Gas : StopKind.Motel; this.m_jump = () => this.devJump(sim => sim.offer !== null && sim.offer.kind === k, false); }
            else if(at && at in JUMP_KINDS)
            {
                const kind = JUMP_KINDS[at], sky = kind >= FeatureKind.Storm && kind <= FeatureKind.Lighthouse;
                this.m_jump = () => this.devJump(sim => sim.route.features.some(f => f.kind === kind && (sky ? sim.dist - f.start > 140 && f.start + f.len - sim.dist > 200 : f.start - sim.dist < 45 && f.start - sim.dist > 5)), false);
            }
        }
        this.m_sim = new Sim(seed);
        this.m_cam = new DriveCam(this.m_sim);
        this.m_help = !game.save.data.seenHelp;
        this.m_nightSong = game.save.data.plays % NIGHT_LIST.length;
        this.m_daySong = game.save.data.dreams % DAY_LIST.length;

        const pause : Button = { x : LW / 2 - 16, y : 0, w : 32, h : 32, label : "", icon : 'pause', action : () => this.pause() };
        Object.defineProperty(pause, "y", { get : () => game.view.y0 + 12 });
        const night = () => this.m_sim.world === World.Night;
        const bar = (i : number, stereo : boolean, action : () => void) : Button =>
        {
            const b : Button = { x : 0, y : 0, w : 0, h : 0, label : "", action : () => { this.m_barPressed = i; this.m_barPressT = this.game.time; action(); } };
            for(const k of ['x', 'y', 'w', 'h'] as const) Object.defineProperty(b, k, { get : () => (stereo ? StereoButton(i, game.view) : PillButton(i, game.view))[k] });
            Object.defineProperty(b, "enabled", { get : () => stereo === night() && this.m_mode === Mode.Drive });
            return b;
        };
        this.m_driveButtons = [
            pause,
            bar(0, true, () => this.song(-1)), bar(1, true, () => this.song(1)), bar(2, true, () => game.ToggleMute()),
            bar(0, false, () => this.song(1)), bar(1, false, () => game.ToggleMute()),
        ];
        this.m_pauseButtons = [
            { x : 80, y : 286, w : LW - 160, h : 42, label : "Resume", action : () => this.resume() },
            { x : 80, y : 338, w : LW - 160, h : 42, label : "Restart", action : () => game.Go(new PlayScreen(game)) },
            { x : 80, y : 390, w : LW - 160, h : 42, label : "Controls", action : () => this.showControls() },
            { x : 80, y : 442, w : LW - 160, h : 42, label : "Title", action : () => game.Go(new TitleScreen(game)) },
        ];
        this.buttons = this.m_driveButtons;
        // The first drive starts on the keys card.
        if(this.m_help) { this.m_mode = Mode.Controls; this.buttons = []; }
    }

    public Enter() : void
    {
        if(this.m_jump) this.m_jump();
        this.game.sound.PlayTrack(NIGHT_LIST[this.m_nightSong]);
        this.game.sound.Preload(DAY_LIST[this.m_daySong]);
        this.game.save.data.plays++;
    }

    public Exit() : void
    {
        this.game.sound.SetDuck(1);
        this.game.sound.SetRain(0);
    }

    public GetSim() : Sim { return this.m_sim; }

    // Dev: runs the sim ahead with the bot driving, for screenshots of later moments.
    public DevForward(seconds : number, motels : boolean = false) : void
    {
        const bot = this.m_bot ?? new Bot('careful', { gasBelow : 0.6, motels });
        const input : SimInput = { left : false, right : false, pull : false, go : false };
        // The bot's stops must not count as the player learning them.
        const hints = this.game.save.data.hints;
        for(let i = 0; i < seconds * 60 && this.m_sim.phase !== Phase.Done; i++)
        {
            this.m_sim.Step(1 / 60, bot.Decide(this.m_sim, 1 / 60, input));
            this.handleEvents(this.game.time);
        }
        this.game.save.data.hints = hints;
    }

    // Dev: drives ahead with the careful bot until `until`, skipping the keys card.
    private devJump(until : (sim : Sim) => boolean, motels : boolean) : void
    {
        const bot = new Bot('careful', { gasBelow : 0.6, motels });
        const input : SimInput = { left : false, right : false, pull : false, go : false };
        for(let i = 0; i < 900 * 60 && !until(this.m_sim) && this.m_sim.phase !== Phase.Done; i++)
        {
            this.m_sim.Step(1 / 60, bot.Decide(this.m_sim, 1 / 60, input));
            this.handleEvents(this.game.time);
        }
        if(this.m_mode === Mode.Controls) this.closeControls();
    }

    private song(step : number) : void
    {
        if(this.m_sim.world === World.Night)
        {
            this.m_nightSong = (this.m_nightSong + step + NIGHT_LIST.length) % NIGHT_LIST.length;
            this.game.sound.PlayTrack(NIGHT_LIST[this.m_nightSong]);
        }
        else
        {
            this.m_daySong = (this.m_daySong + step + DAY_LIST.length) % DAY_LIST.length;
            this.game.sound.PlayTrack(DAY_LIST[this.m_daySong]);
        }
    }

    private track() : Track
    {
        return this.m_sim.world === World.Night ? NIGHT_LIST[this.m_nightSong] : DAY_LIST[this.m_daySong];
    }

    private pause() : void
    {
        if(this.m_mode !== Mode.Drive || this.m_sim.phase === Phase.Done) return;
        this.m_mode = Mode.Paused;
        this.buttons = this.m_pauseButtons;
        this.focus = 0;
        this.m_holdDir = 0;
    }

    private resume() : void
    {
        this.m_mode = Mode.Drive;
        this.buttons = this.m_driveButtons;
        this.focus = -1;
    }

    public Suspend() : void { this.pause(); }

    private showControls() : void
    {
        this.m_mode = Mode.Controls;
        this.m_controlsBack = true;
        this.buttons = [];
        this.focus = -1;
    }

    private closeControls() : void
    {
        if(this.m_controlsBack) { this.m_mode = Mode.Paused; this.buttons = this.m_pauseButtons; this.focus = 0; }
        else { this.m_mode = Mode.Drive; this.buttons = this.m_driveButtons; this.focus = -1; }
        this.m_controlsBack = false;
        const save = this.game.save;
        if(!save.data.seenHelp) { save.data.seenHelp = true; save.Write(); }
    }

    // ---- input ------------------------------------------------------------------------------

    public Press(x : number, y : number) : void
    {
        if(this.m_mode === Mode.Controls) { this.closeControls(); return; }
        if(this.m_mode !== Mode.Drive) return;
        const sim = this.m_sim, ring = this.m_night.ring;
        // The ring round a stop's sign, generously, and the hint under it.
        if(ring.show && sim.offer && Math.hypot(x - ring.x, y - ring.y) < ring.r + 22) { this.m_pull = true; return; }
        if(ring.show && sim.offer && Math.abs(x - ring.x) < 80 && y > ring.y && y < ring.y + ring.r + 40) { this.m_pull = true; return; }
        if(sim.stop === StopPhase.Parked) { this.m_go = true; return; }
        if(sim.stop !== StopPhase.None) return;
        this.steer(x < LW / 2 ? -1 : 1, null);
    }

    public Release() : void
    {
        if(this.m_holdKey === null) this.m_holdDir = 0;
    }

    public Key(code : string) : void
    {
        if(this.m_mode === Mode.Controls)
        {
            if(code === "Space" || code === "Enter" || code === "Escape" || code === "KeyP") this.closeControls();
            return;
        }
        if(this.m_mode === Mode.Paused || this.m_mode === Mode.Results)
        {
            if(code === "Escape" || code === "KeyP") { if(this.m_mode === Mode.Paused) this.resume(); return; }
            const n = this.buttons.length;
            if(code === "ArrowUp" || code === "ArrowLeft" || code === "KeyW" || code === "KeyA") this.focus = (this.focus + n - 1) % n;
            else if(code === "ArrowDown" || code === "ArrowRight" || code === "KeyS" || code === "KeyD") this.focus = (this.focus + 1) % n;
            else if(code === "Enter" || code === "Space")
            {
                const b = this.buttons[Math.max(0, this.focus)];
                if(b) { this.game.sound.Play('click'); b.action(); }
            }
            return;
        }
        if(code === "Escape" || code === "KeyP") { this.pause(); return; }
        if(code === "KeyN") { this.song(1); return; }
        if(code === "Enter" || code === "Space" || code === "ArrowUp" || code === "KeyW")
        {
            if(this.m_sim.stop === StopPhase.Parked) this.m_go = true;
            else this.m_pull = true;     // takes the stop on offer, or books the next one in sight
            return;
        }
        if(code === "ArrowLeft" || code === "KeyA") this.steer(-1, code);
        else if(code === "ArrowRight" || code === "KeyD") this.steer(1, code);
    }

    public KeyUp(code : string) : void
    {
        if(code === this.m_holdKey) { this.m_holdKey = null; this.m_holdDir = 0; }
    }

    private steer(dir : number, key : string | null) : void
    {
        if(dir < 0) this.m_pendL++; else this.m_pendR++;
        this.m_holdDir = dir;
        this.m_holdKey = key;
        this.m_holdT = 0;
    }

    // ---- update -----------------------------------------------------------------------------

    public Update(dt : number) : void
    {
        const sim = this.m_sim, t = this.game.time;
        if(this.m_mode === Mode.Paused || this.m_mode === Mode.Controls) return;
        this.m_fx.shake = Math.max(0, this.m_fx.shake - dt * 14);
        this.game.sound.SetDuck(this.m_night.inTunnel && sim.world === World.Night ? 0.62 : 1);
        this.game.sound.SetRain(sim.world === World.Night && sim.phase !== Phase.Done ? this.m_night.stormLevel : 0);

        if(sim.phase === Phase.Done)
        {
            if(this.m_mode === Mode.Drive && t - this.m_endT > RESULTS_DELAY) this.openResults();
            return;
        }

        if(this.m_holdDir !== 0)
        {
            this.m_holdT += dt;
            if(this.m_holdT > HOLD_DELAY)
            {
                this.m_holdT -= HOLD_REPEAT;
                if(this.m_holdDir < 0) this.m_pendL++; else this.m_pendR++;
            }
        }

        let input = this.m_input;
        if(this.m_bot) input = this.m_bot.Decide(sim, dt, input);
        else
        {
            // One lane per tick at most, so quick double taps both land.
            input.left = this.m_pendL > 0;
            input.right = !input.left && this.m_pendR > 0;
            if(input.left) this.m_pendL--;
            if(input.right) this.m_pendR--;
            input.pull = this.m_pull;
            input.go = this.m_go;
            if(input.go && sim.stop === StopPhase.Parked && sim.stopT > 0.8) this.learn(Hint.DriveOn);
        }
        this.m_pull = false;
        this.m_go = false;
        if(sim.stop !== StopPhase.None) { this.m_pendL = this.m_pendR = 0; this.m_holdDir = 0; }
        const wasBooked = sim.booked;
        sim.Step(dt, input);
        // Space before the ring shows books the stop: say so, so the press is not lost.
        if(sim.booked && sim.booked !== wasBooked)
        {
            this.game.sound.Play('click');
            this.shout(sim.booked.kind === StopKind.Gas ? "Pulling in for gas" : "Stopping at the motel", 22, "#fff0a8", 262, 1.4);
        }
        this.handleEvents(t);
    }

    private handleEvents(t : number) : void
    {
        const snd = this.game.sound, sim = this.m_sim, save = this.game.save;
        for(const e of sim.events)
        {
            switch(e.type)
            {
                case 'near':
                    snd.Play('near', 1 + Math.min(8, e.mult - 1) * 0.045, e.close ? 1 : 0.85);
                    this.m_fx.sparks.push({ t0 : t, side : e.side, close : e.close });
                    // In the old TV world a near miss rings like a slot machine paying out.
                    if(sim.world === World.Day && this.m_look === 'tv')
                    {
                        snd.Play('bell', 1.3, 0.9); snd.Play('star', 1.5, 0.5);
                        this.shout("JACKPOT!", 32, "#ffe27a", 214, 1.0);
                    }
                    else this.shout(e.close ? "So close!" : "Near miss!", 30, sim.world === World.Day ? "#ffffff" : "#fff0a8", 214, 0.9);
                    this.shout(`+${FormatScore(e.points)}`, 0, "#ffe6c4", 236, 0.9);
                    break;
                case 'cones':
                    snd.Play('crash', 0.9);
                    this.m_fx.puffs.push({ t0 : t, x : 1.15, z : 2.9 });
                    this.m_fx.shake = 4;
                    this.shout("Lane closed!", 28, "#ffc040", 214, 1.1);
                    break;
                case 'crash':
                    snd.Play('crash');
                    this.m_fx.puffs.push({ t0 : t, x : sim.x + e.side * 0.4, z : 2.8 });
                    this.m_fx.shake = 5;
                    break;
                case 'boost':
                    snd.Play('bell', 1.12);
                    this.shout("Boost!", 34, "#ff6fae", 262, 1.2);
                    break;
                case 'go':
                    this.shout("Go!", 40, "#fff0a8", 250, 0.8);
                    if(this.m_help) { save.data.seenHelp = true; save.Write(); }
                    break;
                case 'lowfuel':
                    this.think(e.level === 1 ? "hmm... fuel's getting low" : "running on fumes...");
                    break;
                case 'empty':
                    this.think("oh no... out of gas");
                    break;
                case 'pullin':
                    snd.Play('click');
                    this.learn(e.kind === StopKind.Gas ? Hint.PullGas : Hint.PullMotel);
                    break;
                case 'full':
                    snd.Play('bell');
                    break;
                case 'bubble':
                    snd.Play('star', 1.25, 0.7);
                    this.shout(`+${e.points}`, 0, "#ffffff", 236, 0.8);
                    break;
                case 'day':
                    save.data.dreams++;
                    save.Write();
                    this.m_look = this.m_lookForced ?? DAY_LOOKS[(save.data.dreams - 1) % DAY_LOOKS.length];
                    // Each dream has its own song, in turn; the next one starts loading now.
                    this.m_daySong = (save.data.dreams - 1) % DAY_LIST.length;
                    snd.PlayTrack(DAY_LIST[this.m_daySong]);
                    snd.Preload(DAY_LIST[save.data.dreams % DAY_LIST.length]);
                    break;
                case 'night':
                    snd.PlayTrack(NIGHT_LIST[this.m_nightSong]);
                    this.shout("Night falls", 32, "#ffd7ea", 250, 2.4);
                    break;
                case 'end':
                    this.m_endT = t;
                    this.m_holdDir = 0;
                    break;
            }
        }
        // Old effects fall away.
        const fx = this.m_fx;
        while(fx.sparks.length && t - fx.sparks[0].t0 > 0.6) fx.sparks.shift();
        while(fx.puffs.length && t - fx.puffs[0].t0 > 1) fx.puffs.shift();
        while(this.m_shouts.length && t - this.m_shouts[0].t0 > this.m_shouts[0].life) this.m_shouts.shift();
    }

    private learn(h : Hint) : void
    {
        const save = this.game.save;
        if(this.m_bot || (save.data.hints & h)) return;
        save.data.hints |= h;
        save.Write();
    }

    private shout(text : string, size : number, color : string, y : number, life : number) : void
    {
        // A new shout replaces one in the same place.
        this.m_shouts = this.m_shouts.filter(s => s.y !== y);
        this.m_shouts.push({ text, t0 : this.game.time, size, color, y, life });
    }

    private think(text : string) : void
    {
        this.m_thought = text;
        this.m_thoughtT = this.game.time;
    }

    // ---- results ----------------------------------------------------------------------------

    private openResults() : void
    {
        const g = this.game, sim = this.m_sim, save = g.save.data;
        this.m_mode = Mode.Results;
        this.m_resT = g.time;
        const score = Math.floor(sim.score);
        this.m_newBest = score > save.best && save.best > 0;
        save.best = Math.max(save.best, score);
        save.bestKm = Math.max(save.bestKm, sim.dist / KM);
        g.save.Write();
        if(this.m_newBest) g.sound.Play('clear');

        this.m_resultButtons = [
            { x : 30, y : 0, w : 140, h : 42, label : "Drive again", action : () => g.Go(new PlayScreen(g)) },
            { x : 190, y : 0, w : 140, h : 42, label : "Title", action : () => g.Go(new TitleScreen(g)) },
        ];
        for(const b of this.m_resultButtons) Object.defineProperty(b, "y", { get : () => Math.min(556, g.view.y1 - 110) });
        this.buttons = this.m_resultButtons;
        this.focus = 0;
    }

    // ---- paint ------------------------------------------------------------------------------

    public Paint(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        const g = this.game, sim = this.m_sim;
        this.m_cam.Update(t);
        if(sim.world === World.Night) this.m_night.Paint(ctx, v, g.night!, sim, this.m_cam, t, this.m_fx);
        else
        {
            this.m_night.ring.show = false;
            this.m_night.inTunnel = false;
            this.m_day.Paint(ctx, v, g.grain, sim, this.m_cam, t, this.m_fx, this.m_look);
        }

        // The colour wash between night and day.
        if(sim.washA > 0)
        {
            ctx.fillStyle = sim.washDream ? `rgba(255,240,248,${sim.washA})` : `rgba(255,170,140,${sim.washA})`;
            ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        }

        if(this.m_mode === Mode.Results) { this.paintResults(ctx, v, t); return; }
        this.paintHud(ctx, v, t);
        if(this.m_mode === Mode.Controls) { this.paintControls(ctx, v, t); return; }
        if(sim.phase === Phase.Countdown) this.paintIntro(ctx, v, t);
        if(this.m_mode === Mode.Paused) this.paintPause(ctx, v);
    }

    private paintHud(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        // Dark dream worlds keep the night's light HUD text so it reads.
        const sim = this.m_sim, top = v.y0, day = sim.world === World.Day && this.m_look !== 'arcade' && this.m_look !== 'garden';
        ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
        ChromeText(ctx, FormatScore(sim.score), 16, top + 48, "24px Audiowide");
        const mult = sim.GetMult();
        if(mult > 1)
        {
            BrushText(ctx, v, `x${mult}`, 18, top + 76, 22, "#ff6fae");
            ctx.fillStyle = "rgba(255,111,174,0.8)";
            ctx.fillRect(19, top + 82, 40 * Math.max(0, sim.chainT / CHAIN_TIME), 2);
        }

        ctx.save();
        ctx.textAlign = "right"; ctx.font = "12px Audiowide"; ctx.fillStyle = day ? "#4a2a6a" : "#ffe6c4";
        if(!day) { ctx.shadowColor = "rgba(40,0,30,0.8)"; ctx.shadowBlur = 4 * v.k; ctx.shadowOffsetY = 2 * v.k; }
        ctx.fillText(`${FormatKm(sim.dist)} KM`, LW - 16, top + 40);
        ctx.restore();
        PaintFuel(ctx, LW - 40, top + 74, sim.fuel, t, day);

        // Pause, small, top centre.
        PaintPill(ctx, v, this.m_driveButtons[0], false, this.m_driveButtons[0] === this.pressed);

        // Shouts: brush script for the short ones, numbers for points.
        ctx.textAlign = "center";
        for(const s of this.m_shouts)
        {
            const age = t - s.t0, k = age / s.life;
            ctx.save();
            ctx.globalAlpha = k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3);
            const rise = -age * 14;
            ctx.shadowColor = "rgba(40,0,30,0.8)"; ctx.shadowBlur = 4 * v.k; ctx.shadowOffsetY = 2 * v.k;
            ctx.fillStyle = s.color;
            if(s.size > 0)
            {
                ctx.font = `${s.size}px 'Kaushan Script'`;
                const pop = age < 0.12 ? 0.8 + age / 0.12 * 0.2 : 1;
                ctx.translate(LW / 2, s.y + rise); ctx.scale(pop, pop);
                ctx.fillText(s.text, 0, 0);
            }
            else { ctx.font = "13px Audiowide"; ctx.fillText(s.text, LW / 2, s.y + rise); }
            ctx.restore();
        }

        this.paintStopText(ctx, v, t);

        // The driver's thought.
        const age = t - this.m_thoughtT;
        if(age < THOUGHT_LIFE && sim.stop === StopPhase.None)
        {
            const p = Project(this.m_cam.frame, sim.x, PZ);
            PaintThought(ctx, p.x, p.y - 10, this.m_thought, age, THOUGHT_LIFE);
        }

        const pressed = t - this.m_barPressT < 0.15 ? this.m_barPressed : -1;
        const muted = this.game.sound.IsUserMuted(), song = SONGS[this.track()];
        if(day) PaintPillBar(ctx, v, t, song.name, muted, pressed);
        else PaintStereo(ctx, v, t, `FM 98.6   ${song.name.toUpperCase()}   ${song.artist.toUpperCase()}`, false, muted, pressed);
        ctx.textAlign = "left";
    }

    // What to do at a stop, and the motel's good night.
    private paintStopText(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        const sim = this.m_sim, ring = this.m_night.ring;
        ctx.textAlign = "center";
        const hints = this.game.save.data.hints;
        if(ring.show && sim.offer && !(hints & (sim.offer.kind === StopKind.Gas ? Hint.PullGas : Hint.PullMotel)))
        {
            const label = sim.offer.kind === StopKind.Gas ? "PULL IN" : "STAY THE NIGHT";
            const x = Math.max(v.x0 + 90, Math.min(v.x1 - 90, ring.x));
            KeyHint(ctx, v, "SPACE", label, x, ring.y + ring.r + 8, "#fff0a8");
        }
        if(sim.stop === StopPhase.Parked && sim.stopT > 0.8 && !sim.leaving && !(hints & Hint.DriveOn))
        {
            ctx.save(); ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 4);
            KeyHint(ctx, v, "SPACE", sim.fuel >= 1 ? "DRIVE ON" : "DRIVE ON EARLY", LW / 2, BarY(v) - 40, "#ffe6c4");
            ctx.restore();
        }
        if(sim.stop === StopPhase.Sleep && sim.stopT > SLEEP_LIGHT_OFF && sim.stopT < SLEEP_SWITCH)
        {
            ctx.save(); ctx.globalAlpha = Math.min(1, (sim.stopT - SLEEP_LIGHT_OFF) * 3);
            BrushText(ctx, v, "Good night", LW / 2, 410, 34, "#ffd7ea"); ctx.restore();
        }
    }

    // Before the start: how to steer and how fuel works, on the first run only.
    private paintIntro(ctx : CanvasRenderingContext2D, _v : View, _t : number) : void
    {
        const sim = this.m_sim;
        const fade = Math.min(1, sim.countdown / 0.35);
        ctx.save(); ctx.globalAlpha = fade; ctx.textAlign = "center";
        const h = 92;
        ctx.fillStyle = "rgba(20,8,32,0.55)"; RoundRect(ctx, 34, 168, LW - 68, h, 18); ctx.fill();
        ChromeText(ctx, "NIGHT ONE", LW / 2, 206, "24px Audiowide");
        ctx.font = FitFont(ctx, "Drive as far as the gas lasts", "'Kaushan Script'", 18, LW - 90);
        ctx.fillStyle = "#ffd7ea"; ctx.fillText("Drive as far as the gas lasts", LW / 2, 240);
        ctx.restore();
    }

    // The keys card. The game is played on a computer, so it shows the keyboard.
    private paintControls(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        ctx.fillStyle = "rgba(14,6,26,0.45)"; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        const x0 = 22, y0 = 138, w = LW - 44, h = 352;
        ctx.save();
        ctx.fillStyle = "rgba(20,8,32,0.86)"; RoundRect(ctx, x0, y0, w, h, 18); ctx.fill();
        ctx.shadowColor = "#ff5aa5"; ctx.shadowBlur = 10 * v.k; ctx.strokeStyle = "rgba(255,90,165,0.7)"; ctx.lineWidth = 1.5; RoundRect(ctx, x0, y0, w, h, 18); ctx.stroke();
        ctx.restore();
        ctx.textAlign = "center";
        ChromeText(ctx, "HOW TO DRIVE", LW / 2, y0 + 44, "22px Audiowide");

        const lx = 38, tx = 204;
        const label = (text : string, y : number, col = "#ffe6c4") =>
        {
            ctx.textAlign = "left"; ctx.font = FitFont(ctx, text, "Audiowide", 11, x0 + w - tx - 12); ctx.fillStyle = col; ctx.fillText(text, tx, y);
        };
        let y = y0 + 74;
        Keycap(ctx, "left", lx, y, 28); Keycap(ctx, "right", lx + 32, y, 28);
        ctx.textAlign = "center"; ctx.font = "11px Audiowide"; ctx.fillStyle = "#a79fb8"; ctx.fillText("or", lx + 78, y + 16);
        Keycap(ctx, "A", lx + 92, y, 28); Keycap(ctx, "D", lx + 124, y, 28);
        label("CHANGE LANES", y + 16);

        y += 50;
        Keycap(ctx, "SPACE", lx, y, 124);
        label("PULL IN FOR GAS", y + 9, "#fff0a8"); label("OR A MOTEL, DRIVE ON", y + 24, "#fff0a8");

        y += 52;
        ctx.textAlign = "left"; ctx.font = "11px Audiowide"; ctx.fillStyle = "#ffe6c4";
        Keycap(ctx, "P", lx, y, 26); ctx.fillText("PAUSE", lx + 32, y + 16);
        Keycap(ctx, "M", lx + 100, y, 26); ctx.fillText("MUTE", lx + 132, y + 16);
        Keycap(ctx, "N", lx + 192, y, 26); ctx.fillText("SONG", lx + 224, y + 16);

        y += 60;
        ctx.textAlign = "center";
        ctx.font = FitFont(ctx, "Brush past cars for points, and mind the fuel", "'Kaushan Script'", 17, w - 30);
        ctx.fillStyle = "#ffd7ea"; ctx.fillText("Brush past cars for points, and mind the fuel", LW / 2, y);
        ctx.font = "10px Audiowide"; ctx.fillStyle = "#a79fb8"; ctx.fillText("The mouse works too: click left or right, or click a sign", LW / 2, y + 24);

        ctx.save(); ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 4);
        KeyHint(ctx, v, "SPACE", this.m_controlsBack ? "BACK" : "START", LW / 2, y0 + h - 44, "#fff0a8");
        ctx.restore();
    }

    private paintPause(ctx : CanvasRenderingContext2D, v : View) : void
    {
        ctx.fillStyle = "rgba(14,6,26,0.6)"; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        ctx.textAlign = "center";
        ChromeText(ctx, "PAUSED", LW / 2, 246, "34px Audiowide");
        this.m_pauseButtons.forEach((b, i) => PaintPill(ctx, v, b, this.focus === i, b === this.pressed));
        ctx.textAlign = "left";
    }

    private paintResults(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        const sim = this.m_sim, age = t - this.m_resT, save = this.game.save.data;
        ctx.save(); ctx.globalAlpha = Math.min(1, age * 3);
        ctx.fillStyle = "rgba(14,6,26,0.72)"; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        ctx.restore();
        ctx.textAlign = "center";
        BrushStroked(ctx, "Out of gas", LW / 2, 110, 44, -0.05, "#ff5aa5");

        ctx.font = "19px 'Kaushan Script'"; ctx.fillStyle = "#ffd7ea";
        const dreams = sim.days === 1 ? "and dreamed once" : sim.days > 1 ? `and dreamed ${sim.days} times` : "";
        const line = `You drove ${FormatKm(sim.dist)} km${dreams ? " " + dreams : ""}`;
        Wrap(ctx, line, LW - 70).forEach((l, i) => ctx.fillText(l, LW / 2, 166 + i * 26));

        ChromeText(ctx, FormatScore(sim.score), LW / 2, 262, "34px Audiowide");
        if(this.m_newBest) BrushText(ctx, v, "New best!", LW / 2, 296, 22, "#ff6fae");
        else { ctx.font = "11px Audiowide"; ctx.fillStyle = "#ffe6c4"; ctx.fillText(`BEST ${FormatScore(save.best)}   ${save.bestKm.toFixed(1)} KM`, LW / 2, 292); }

        ctx.font = "10px Audiowide"; ctx.fillStyle = "rgba(255,230,240,0.78)";
        const fills = sim.fillUps === 1 ? "1 FILL UP" : `${sim.fillUps} FILL UPS`;
        ctx.fillText(`${sim.nears} NEAR MISSES   BEST CHAIN X${Math.max(1, sim.bestChain)}`, LW / 2, 334);
        ctx.fillText(`${fills}   ${sim.crashes} ${sim.crashes === 1 ? "BUMP" : "BUMPS"}`, LW / 2, 352);

        if(age > 0.5) this.m_resultButtons.forEach((b, i) => PaintPill(ctx, v, b, this.focus === i, b === this.pressed));
        ctx.textAlign = "left";
    }
}

// A keyboard key, drawn: `left` and `right` are arrow keys. x, y is the top left; 24 tall.
function Keycap(ctx : CanvasRenderingContext2D, label : string, x : number, y : number, w : number, h : number = 24) : void
{
    ctx.save();
    ctx.fillStyle = "#0c0614"; RoundRect(ctx, x, y + 3, w, h, 5); ctx.fill();
    const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, "#f2eaff"); g.addColorStop(1, "#bcaed8");
    ctx.fillStyle = g; RoundRect(ctx, x, y, w, h, 5); ctx.fill();
    ctx.fillStyle = "#2a1640";
    if(label === "left" || label === "right")
    {
        const cx = x + w / 2, cy = y + h / 2, d = label === "left" ? -1 : 1;
        ctx.beginPath(); ctx.moveTo(cx + d * 5, cy); ctx.lineTo(cx - d * 4, cy - 5); ctx.lineTo(cx - d * 4, cy + 5); ctx.closePath(); ctx.fill();
    }
    else
    {
        ctx.font = `${label.length > 1 ? 10 : 13}px Audiowide`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    }
    ctx.restore();
}

// A key and what it does, centred on x, its top at y: "[SPACE] PULL IN".
function KeyHint(ctx : CanvasRenderingContext2D, v : View, key : string, text : string, x : number, y : number, col : string) : void
{
    ctx.save();
    ctx.font = "12px Audiowide";
    const kw = key.length > 1 ? 54 : 22, tw = ctx.measureText(text).width, x0 = x - (kw + 8 + tw) / 2;
    Keycap(ctx, key, x0, y, kw, 20);
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = col;
    ctx.shadowColor = "rgba(20,0,30,0.9)"; ctx.shadowBlur = 4 * v.k;
    ctx.fillText(text, x0 + kw + 8, y + 15);
    ctx.restore();
}
