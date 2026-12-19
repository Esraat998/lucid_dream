import { AttachResponsiveCanvas, Engine, RendererType } from "tanvir-engine";
import { PixiBackend } from "tanvir-engine/backend-pixi";
import { HowlerAudioBackend } from "tanvir-engine/audio-howler";
import audiowideUrl from "@fontsource/audiowide/files/audiowide-latin-400-normal.woff2?url";
import kaushanUrl from "@fontsource/kaushan-script/files/kaushan-script-latin-400-normal.woff2?url";
import vt323Url from "@fontsource/vt323/files/vt323-latin-400-normal.woff2?url";
import { Project } from "./Project";


// Canvas text doesn't trigger web font loading, so every face loads (from the bundle, no network)
// before the first frame is painted.
async function loadFonts() : Promise<void>
{
    const faces = [new FontFace("Audiowide", `url(${audiowideUrl})`), new FontFace("Kaushan Script", `url(${kaushanUrl})`), new FontFace("VT323", `url(${vt323Url})`)];
    await Promise.all(faces.map(async f =>
    {
        try { document.fonts.add(await f.load()); }
        catch { /* a missing face falls back to the system font rather than blocking the game */ }
    }));
}

(async () =>
{
    const container = document.getElementById("game")!;
    const fonts = loadFonts();

    const engine = new Engine({
        backend : new PixiBackend(),
        audio : new HowlerAudioBackend(),
        targetTps : 60,
    });

    const ok = await engine.Init({
        RendererType : RendererType.WEB_GL_V2,
        Width : container.clientWidth,
        Height : container.clientHeight,
        Background : '#12061f',
        AntiAlias : false,
    });
    if(!ok)
    {
        console.error("Engine failed to initialize");
        return;
    }

    AttachResponsiveCanvas(engine, container, { maxResolution : 3 });
    // The picture is painted once per frame; more frames than ticks would only repaint the same one.
    engine.SetFrameRateCap(60);

    await fonts;
    const project = new Project();
    await project.OnInit(engine);
    engine.Run(project);
})();
