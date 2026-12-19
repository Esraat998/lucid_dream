// The YouTube Playables hooks, behind one small layer. When the page runs inside Playables the
// host has loaded the SDK as the global `ytgame`; anywhere else every call falls back to plain
// browser behaviour. Nothing here fetches from the network.

interface YtGame
{
    IN_PLAYABLES_ENV? : boolean;
    game? : {
        firstFrameReady?() : void;
        gameReady?() : void;
        loadData?() : Promise<string>;
        saveData?(data : string) : Promise<void>;
    };
    system? : {
        isAudioEnabled?() : boolean;
        onAudioEnabledChange?(cb : (enabled : boolean) => void) : void;
        onPause?(cb : () => void) : void;
        onResume?(cb : () => void) : void;
    };
}

function sdk() : YtGame | null
{
    const g = (globalThis as { ytgame? : YtGame }).ytgame;
    return g && g.IN_PLAYABLES_ENV !== false ? g : null;
}

export const Platform = {
    InPlayables() : boolean { return sdk() !== null; },

    FirstFrameReady() : void { sdk()?.game?.firstFrameReady?.(); },

    GameReady() : void { sdk()?.game?.gameReady?.(); },

    // YouTube's own mute. Outside Playables audio is always allowed (the game has its own toggle).
    IsAudioEnabled() : boolean
    {
        const f = sdk()?.system?.isAudioEnabled;
        return f ? f() : true;
    },

    OnAudioEnabledChange(cb : (enabled : boolean) => void) : void { sdk()?.system?.onAudioEnabledChange?.(cb); },

    OnPause(cb : () => void) : void
    {
        sdk()?.system?.onPause?.(cb);
        document.addEventListener("visibilitychange", () => { if(document.hidden) cb(); });
    },

    OnResume(cb : () => void) : void { sdk()?.system?.onResume?.(cb); },

    async LoadData() : Promise<string | null>
    {
        const f = sdk()?.game?.loadData;
        if(!f) return null;
        try { return await f(); }
        catch { return null; }
    },

    async SaveData(data : string) : Promise<boolean>
    {
        const f = sdk()?.game?.saveData;
        if(!f) return false;
        try { await f(data); return true; }
        catch { return false; }
    },
};
