// Title: the Lucid Drive wordmark from the round 2 names page (drawName, option 0) over the dusk
// sky and sea. One tap starts the drive; the best run sits under it.

import { BrushText, ChromeText, DrawGrain, DrawSky, HY, LW, type View } from "../Art/Airbrush";
import { FormatScore } from "../Format";
import { Screen, type Game } from "../Game";
import { PaintPill, type Button, type IconKind } from "../Ui";
import { PlayScreen } from "./PlayScreen";
import { TrailerScreen } from "./TrailerScreen";

export class TitleScreen extends Screen
{
    constructor(game : Game)
    {
        super(game);
        this.buttons.push(MuteButton(game));
        const trailer : Button = { x : 14, y : 14, w : 82, h : 32, label : "Trailer", action : () => { game.sound.Unlock(); game.Go(new TrailerScreen(game, false)); } };
        Object.defineProperty(trailer, "y", { get : () => game.view.y0 + 14 });
        this.buttons.push(trailer);
    }

    public Enter() : void
    {
        this.game.sound.PlayTrack('title');
    }

    public Press(_x : number, _y : number) : void
    {
        this.game.sound.Unlock();
        this.game.sound.Play('click');
        this.game.Go(new PlayScreen(this.game));
    }

    public Key(code : string) : void
    {
        if(code === "Enter" || code === "Space") this.Press(LW / 2, 336);
    }

    public Paint(ctx : CanvasRenderingContext2D, v : View, t : number) : void
    {
        const g = this.game;
        PaintTitleBackdrop(ctx, v, g, t);
        ctx.textAlign = "center";
        PaintWordmark(ctx, LW / 2, 118);

        const save = g.save.data;
        if(save.best > 0)
        {
            ctx.font = "12px Audiowide"; ctx.fillStyle = "#ffe6c4";
            ctx.fillText(`BEST ${FormatScore(save.best)}   ${save.bestKm.toFixed(1)} KM`, LW / 2, 368);
        }
        ctx.save(); ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 3); ChromeText(ctx, "TAP TO DRIVE", LW / 2, 336, "20px Audiowide"); ctx.restore();

        BrushText(ctx, v, "drive all night, dream all day", LW / 2, 600, 18, "#ffd7ea");
        for(const b of this.buttons) PaintPill(ctx, v, b, false, b === this.pressed);
        DrawGrain(ctx, v, g.grain);
        ctx.textAlign = "left";
    }
}

export function PaintTitleBackdrop(ctx : CanvasRenderingContext2D, v : View, g : Game, t : number) : void
{
    DrawSky(ctx, g.night!.dusk, 14);
    const sea = ctx.createLinearGradient(0, HY, 0, 640); sea.addColorStop(0, "#b0457e"); sea.addColorStop(0.3, "#3c1456"); sea.addColorStop(1, "#12061f");
    ctx.fillStyle = sea; ctx.fillRect(v.x0, HY, v.x1 - v.x0, v.y1 - HY);
    // Slow glints under the sun.
    ctx.save();
    for(let i = 0; i < 18; i++)
    {
        const y = HY + 4 + Math.pow(i / 18, 1.7) * 200, w = 14 + i * 4.4, k = 0.5 + 0.5 * Math.sin(t * 1.3 + i * 1.7);
        ctx.fillStyle = `rgba(255,${200 - i * 4},${140 - i * 2},${(0.55 - i * 0.025) * (0.5 + k * 0.5)})`;
        ctx.fillRect(LW * 0.3 + 14 - w / 2 + Math.sin(i * 2.1) * 8, y, w, 1.4 + i * 0.07);
    }
    ctx.restore();
}

// "Lucid" in pastel brush script over chrome "DRIVE", with a row of little clouds.
export function PaintWordmark(ctx : CanvasRenderingContext2D, x : number, y : number) : void
{
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.06);
    ctx.font = "62px 'Kaushan Script'"; ctx.textAlign = "center"; ctx.lineWidth = 6; ctx.lineJoin = "round"; ctx.strokeStyle = "#2a0a24"; ctx.strokeText("Lucid", 0, 0);
    const g = ctx.createLinearGradient(0, -50, 0, 10); g.addColorStop(0, "#ffffff"); g.addColorStop(0.5, "#ffc8e8"); g.addColorStop(1, "#bfe2ff");
    ctx.fillStyle = g; ctx.fillText("Lucid", 0, 0);
    ctx.restore();
    ctx.textAlign = "center";
    ChromeText(ctx, "DRIVE", x, y + 66, "52px Audiowide");
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    for(let i = 0; i < 4; i++) { const cx = x - 100 + i * 70, cy = y + 94 + (i % 2) * 6; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, 7); ctx.arc(cx + 7, cy - 4, 7, 0, 7); ctx.arc(cx + 14, cy, 5, 0, 7); ctx.fill(); }
}

// Sound on and off, top right of the visible area.
export function MuteButton(game : Game) : Button
{
    const b = {
        x : LW - 46, y : 14, w : 32, h : 32, label : "", icon : 'sound' as IconKind,
        action : () => { game.ToggleMute(); },
    };
    Object.defineProperty(b, "y", { get : () => game.view.y0 + 14 });
    Object.defineProperty(b, "icon", { get : () => game.sound.IsUserMuted() ? 'muted' : 'sound' });
    return b;
}
