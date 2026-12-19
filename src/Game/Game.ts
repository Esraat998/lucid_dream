// The game's hub: owns the painted surface, routes input to the current screen and switches
// screens. Everything on screen is painted with Canvas 2D (the art direction's own painters) into
// one canvas that the engine shows as a full-screen sprite, re-uploaded each frame.
//
// The surface covers the whole visible area. Its logical space is the mockup's 360 x 640 column,
// centred; wider screens see more sky and sea at the sides, taller ones more above and below.

import { SpriteComponent, SpriteSizeMode, UITransformComponent, type Entity, type IEngine } from "tanvir-engine";
import { LW, LH, PaintGrain, PaintNightSky, type View } from "./Art/Airbrush";
import type { NightArt } from "./Art/Night";
import { Save } from "./Save";
import { Sound } from "./Sound";
import { Hit, type Button } from "./Ui";

export const DESIGN_W = 720, DESIGN_H = 1280;
const DESIGN_PER_LOGICAL = DESIGN_W / LW;

// Device pixels per frame we are willing to paint. Lowered once if painting proves slow, but never
// below the floor: the owner reads soft text as low resolution.
const MAX_PIXELS = 2.6e6;
const MIN_PIXELS = 1.5e6;

export abstract class Screen
{
    protected game : Game;
    public buttons : Button[] = [];
    public focus : number = -1;
    public pressed : Button | null = null;

    constructor(game : Game) { this.game = game; }

    public Enter() : void {}
    public Exit() : void {}
    public Update(_dt : number) : void {}
    public abstract Paint(ctx : CanvasRenderingContext2D, v : View, t : number) : void;
    // Pointer pressed where no button is.
    public Press(_x : number, _y : number) : void {}
    public Release() : void {}
    public Key(_code : string) : void {}
    public KeyUp(_code : string) : void {}
    // The game paused from outside (tab hidden, Playables pause).
    public Suspend() : void {}
}

export class Game
{
    public readonly engine : IEngine;
    public readonly sound : Sound;
    public readonly save : Save;
    public grain : HTMLCanvasElement;
    public night : NightArt | null = null;
    public view : View = { k : 1, x0 : 0, y0 : 0, x1 : LW, y1 : LH };
    public time : number = 0;
    public screen : Screen | null = null;
    public touchSeen : boolean = false;

    private m_canvas : HTMLCanvasElement | null = null;
    private m_ctx : CanvasRenderingContext2D | null = null;
    private m_texId : string = "";
    private m_texN : number = 0;
    private m_sprite : Entity;
    private m_cssW : number = -1;
    private m_cssH : number = -1;
    private m_dpr : number = -1;
    private m_scale : number = 1;
    private m_maxPixels : number = MAX_PIXELS;
    private m_slowFrames : number = 0;
    private m_frames : number = 0;
    private m_firstFrame : boolean = true;

    constructor(engine : IEngine, sprite : Entity)
    {
        this.engine = engine;
        this.m_sprite = sprite;
        this.sound = new Sound(engine);
        this.save = new Save("nightdrive.v1");
        this.grain = PaintGrain();

        const input = engine.GetInput();
        input.OnPointerDown(e => this.onPress(e.x, e.y, e.pointerId));
        input.OnPointerUp(() => this.onRelease());
        input.OnKeyDown(e =>
        {
            if(e.repeat) return;
            this.sound.Unlock();
            if(e.code === "KeyM") { this.ToggleMute(); return; }
            this.screen?.Key(e.code);
        });
        input.OnKeyUp(e => this.screen?.KeyUp(e.code));
    }

    public Go(screen : Screen) : void
    {
        this.screen?.Exit();
        this.screen = screen;
        screen.Enter();
    }

    public ToggleMute() : void
    {
        const m = !this.sound.IsUserMuted();
        this.sound.SetUserMuted(m);
        this.save.data.muted = m;
        this.save.Write();
    }

    public Suspend() : void
    {
        this.screen?.Suspend();
    }

    // Screen pixels (renderer logical) to the surface's logical space.
    public ToLogical(x : number, y : number) : [number, number]
    {
        return [this.view.x0 + x / this.m_scale, this.view.y0 + y / this.m_scale];
    }

    private onPress(sx : number, sy : number, pointerId : number) : void
    {
        if(pointerId !== 0) this.touchSeen = true;
        const [x, y] = this.ToLogical(sx, sy);
        const s = this.screen;
        if(!s) return;
        for(let i = s.buttons.length - 1; i >= 0; i--)
        {
            const b = s.buttons[i];
            if(Hit(b, x, y))
            {
                s.pressed = b;
                this.sound.Unlock();
                this.sound.Play('click');
                b.action();
                return;
            }
        }
        s.Press(x, y);
    }

    private onRelease() : void
    {
        // Touch screens grant audio permission on the lift, so unlock here as well.
        this.sound.Unlock();
        if(this.screen) { this.screen.pressed = null; this.screen.Release(); }
    }

    public Tick(dt : number) : void
    {
        this.time += dt;
        this.sound.Update(dt);
        this.screen?.Update(dt);
    }

    public Paint() : void
    {
        this.ensureSurface();
        const ctx = this.m_ctx!, v = this.view;
        const t0 = performance.now();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = "#12061f";
        ctx.fillRect(0, 0, this.m_canvas!.width, this.m_canvas!.height);
        ctx.setTransform(v.k, 0, 0, v.k, -v.x0 * v.k, -v.y0 * v.k);
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        this.screen?.Paint(ctx, v, this.time);
        this.engine.GetAssetLoader().RefreshTexture?.(this.m_texId);
        this.watchSpeed(performance.now() - t0);
        if(this.m_firstFrame) { this.m_firstFrame = false; this.onFirstFrame?.(); }
    }

    public onFirstFrame : (() => void) | null = null;

    // Painting slower than ~14 ms for a stretch of frames: drop the resolution one step.
    private watchSpeed(ms : number) : void
    {
        this.m_frames++;
        if(this.m_frames < 120) return;
        this.m_slowFrames = ms > 14 ? this.m_slowFrames + 1 : Math.max(0, this.m_slowFrames - 1);
        if(this.m_slowFrames > 90 && this.m_maxPixels > MIN_PIXELS)
        {
            this.m_maxPixels = Math.max(MIN_PIXELS, this.m_maxPixels * 0.75);
            this.m_slowFrames = 0;
            this.m_cssW = -1;
        }
    }

    private ensureSurface() : void
    {
        const r = this.engine.GetRenderer();
        const w = r.GetScreenWidth(), h = r.GetScreenHeight();
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        if(w === this.m_cssW && h === this.m_cssH && dpr === this.m_dpr && this.m_canvas) return;
        this.m_cssW = w; this.m_cssH = h; this.m_dpr = dpr;

        const s = Math.min(w / LW, h / LH);
        const vw = w / s, vh = h / s;
        let k = s * dpr;
        if(vw * vh * k * k > this.m_maxPixels) k = Math.sqrt(this.m_maxPixels / (vw * vh));
        this.m_scale = s;
        const x0 = (LW - vw) / 2, y0 = (LH - vh) / 2;
        this.view = { k, x0, y0, x1 : x0 + vw, y1 : y0 + vh };

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(vw * k));
        canvas.height = Math.max(1, Math.round(vh * k));
        this.m_canvas = canvas;
        this.m_ctx = canvas.getContext("2d")!;
        this.night = { dusk : PaintNightSky(this.view, 'dusk'), late : PaintNightSky(this.view, 'late'), grain : this.grain };

        const loader = this.engine.GetAssetLoader();
        const old = this.m_texId;
        this.m_texId = `nd.surface.${++this.m_texN}`;
        loader.AddTexture!(this.m_texId, canvas);
        const sprite = this.m_sprite.GetComponent(SpriteComponent);
        sprite.sizeMode = SpriteSizeMode.Custom;
        sprite.assetId = this.m_texId;
        const ui = this.m_sprite.GetComponent(UITransformComponent);
        ui.width = vw * DESIGN_PER_LOGICAL;
        ui.height = vh * DESIGN_PER_LOGICAL;
        // The sprite swaps texture during this frame's render; free the old one after that.
        if(old) setTimeout(() => void loader.Unload(old), 500);
    }
}
