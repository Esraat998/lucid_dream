// One save layer for everything the game keeps. Inside Playables it goes through the SDK (cloud
// save); elsewhere through the engine's SaveStore (localStorage). The whole save is one small
// JSON string, far under Playables' 500 KiB guideline. Saves from older versions must keep
// loading, so `upgrade` fills in anything a newer version added (v1 had tapes and stars; only
// the mute setting and the play count carry over).

import { SaveStore } from "tanvir-engine";
import { Platform } from "./Platform";

const VERSION = 2;
const KEY = "save";

export interface SaveData
{
    v : number;
    best : number;             // best score
    bestKm : number;           // longest run
    muted : boolean;
    plays : number;
    dreams : number;           // dream days seen, which picks the next day's look
    seenHelp : boolean;        // the first run's steering and fuel tips
    hints : number;            // stop prompts already used, so their text stops showing (Hint bits)
    seenTrailer : boolean;     // the trailer plays on the first launch only
}

// The "tap to ..." lines at stops show until the player has done each thing once.
export const enum Hint { PullGas = 1, PullMotel = 2, DriveOn = 4 }

function blank() : SaveData { return { v : VERSION, best : 0, bestKm : 0, muted : false, plays : 0, dreams : 0, seenHelp : false, hints : 0, seenTrailer : false }; }

function upgrade(raw : unknown) : SaveData
{
    const out = blank();
    if(!raw || typeof raw !== "object") return out;
    const r = raw as Partial<SaveData>;
    if(typeof r.muted === "boolean") out.muted = r.muted;
    if(typeof r.plays === "number") out.plays = r.plays;
    if(r.v === VERSION)
    {
        out.best = Number(r.best) || 0;
        out.bestKm = Number(r.bestKm) || 0;
        out.dreams = Number(r.dreams) || 0;
        out.seenHelp = r.seenHelp === true;
        out.hints = Number(r.hints) | 0;
        out.seenTrailer = r.seenTrailer === true;
    }
    return out;
}

export class Save
{
    public data : SaveData = blank();
    private m_store : SaveStore;

    constructor(ns : string)
    {
        this.m_store = new SaveStore(ns);
    }

    public async Load() : Promise<void>
    {
        const cloud = await Platform.LoadData();
        if(cloud)
        {
            try { this.data = upgrade(JSON.parse(cloud)); return; }
            catch { /* unreadable cloud save: fall through to the local copy */ }
        }
        this.data = upgrade(this.m_store.Get<unknown>(KEY, null));
    }

    public Reset() : void
    {
        this.data = blank();
        this.Write();
    }

    public Write() : void
    {
        this.data.v = VERSION;
        const json = JSON.stringify(this.data);
        this.m_store.Set(KEY, this.data);
        void Platform.SaveData(json);
    }
}
