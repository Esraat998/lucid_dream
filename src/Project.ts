import {
    CanvasScaleMode,
    Logger,
    Scene,
    SpriteComponent,
    System,
    SystemPhase,
    type Engine,
    type IEngine,
    type IProject,
} from "tanvir-engine";

import { Game, DESIGN_H, DESIGN_W } from "./Game/Game";
import { Platform } from "./Game/Platform";
import { PlayScreen } from "./Game/Screens/PlayScreen";
import { TitleScreen } from "./Game/Screens/TitleScreen";
import { TrailerScreen } from "./Game/Screens/TrailerScreen";


// Runs the game's fixed-step logic: screens, the drive Sim, music fades.
class LogicSystem extends System
{
    constructor(private m_game : Game) { super(); }
    public GetName() : string { return "NightDrive.Logic"; }
    public GetPhase() : SystemPhase { return SystemPhase.Update; }
    public OnUpdate(_scene : Scene, dt : number) : void { this.m_game.Tick(dt); }
}

// Paints the frame into the surface canvas before the sprite render system draws it.
class PaintSystem extends System
{
    constructor(private m_game : Game) { super(); }
    public GetName() : string { return "NightDrive.Paint"; }
    public GetPhase() : SystemPhase { return SystemPhase.PreRender; }
    public OnRender() : void { this.m_game.Paint(); }
}


export class Project implements IProject
{
    public readonly name : string = "Lucid Drive";
    public readonly version : string = "0.2.0";

    private m_scene : Scene = new Scene("Main");

    public async OnInit(engine : IEngine) : Promise<boolean>
    {
        Logger.Log(`${this.name} v${this.version}: OnInit`);

        // The whole picture is one painted sprite filling the visible area (see Game.ts).
        const canvas = this.m_scene.CreateCanvas("Canvas", DESIGN_W, DESIGN_H, CanvasScaleMode.Fit);
        const camera = this.m_scene.CreateCamera("MainCamera", cam => { cam.clearColor = 0x12061f; });
        this.m_scene.SetParent(camera, canvas);
        const surface = this.m_scene.CreateEntity("Surface", canvas);
        surface.AddComponent(SpriteComponent);

        const game = new Game(engine, surface);
        await game.save.Load();
        const params = new URLSearchParams(location.search);
        if(import.meta.env.DEV && params.has("reset")) game.save.Reset();
        game.sound.SetUserMuted(game.save.data.muted);
        await game.sound.LoadFirst();

        const sys = engine as Engine;
        sys.RegisterSystem(new LogicSystem(game));
        sys.RegisterSystem(new PaintSystem(game));

        Platform.OnPause(() => { game.Suspend(); game.sound.SetPaused(true); });
        Platform.OnResume(() => game.sound.SetPaused(false));
        document.addEventListener("visibilitychange", () => { if(!document.hidden) game.sound.SetPaused(false); });

        game.onFirstFrame = () =>
        {
            Platform.FirstFrameReady();
            Platform.GameReady();
            game.sound.LoadRest();
        };

        // Dev switches: ?play starts driving at once (with ?seed, ?auto=1, ?look in PlayScreen).
        // The first launch opens on the trailer (behind a click, so its music can play).
        let first : import("./Game/Game").Screen = game.save.data.seenTrailer ? new TitleScreen(game) : new TrailerScreen(game, true);
        if(import.meta.env.DEV)
        {
            if(params.has("play")) first = new PlayScreen(game);
            if(params.has("trailer")) first = new TrailerScreen(game, true);
            (window as unknown as { __nd : unknown }).__nd = {
                game,
                sim : () => (game.screen as PlayScreen).GetSim?.(),
                forward : (seconds : number, motels? : boolean) => (game.screen as PlayScreen).DevForward?.(seconds, motels),
            };
        }
        game.Go(first);
        return true;
    }

    public OnClose() : void
    {
        this.m_scene.Clear();
    }

    public GetActiveScene() : Scene | null
    {
        return this.m_scene;
    }
}
