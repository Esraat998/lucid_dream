// Music and sound effects. Nothing plays until the player has tapped or pressed a key (the title
// waits for it), and the mute follows both the game's own toggle and YouTube's audio setting.
// Only the title song and the effects load before the first frame; the drive songs follow in the
// background so the first download stays small.

import type { IAssetLoader, IEngine } from "tanvir-engine";

import musicTitleUrl from "../assets/audio/music_title.mp3";
import musicBoardwalkUrl from "../assets/audio/music_boardwalk.mp3";
import musicEndlessUrl from "../assets/audio/music_endless.mp3";
import musicDay1Url from "../assets/audio/music_day1.mp3";
import musicDay2Url from "../assets/audio/music_day2.mp3";
import musicDay3Url from "../assets/audio/music_day3.mp3";
import musicDay4Url from "../assets/audio/music_day4.mp3";
import musicDay5Url from "../assets/audio/music_day5.mp3";
import musicDay6Url from "../assets/audio/music_day6.mp3";
import musicDay7Url from "../assets/audio/music_day7.mp3";
import musicDay8Url from "../assets/audio/music_day8.mp3";
import ambRainUrl from "../assets/audio/amb_rain.mp3";
import musicMeta from "../assets/audio/music.json";
import sfxNearUrl from "../assets/audio/sfx_near.wav";
import sfxCrashUrl from "../assets/audio/sfx_crash.wav";
import sfxClickUrl from "../assets/audio/sfx_click.wav";
import sfxBellUrl from "../assets/audio/sfx_bell.wav";
import sfxClearUrl from "../assets/audio/sfx_clear.wav";
import sfxStarUrl from "../assets/audio/sfx_star.wav";
import { Platform } from "./Platform";

export type SfxName = 'near' | 'crash' | 'click' | 'bell' | 'clear' | 'star';
export type Track = 'title' | 'boardwalk' | 'endless' | 'day1' | 'day2' | 'day3' | 'day4' | 'day5' | 'day6' | 'day7' | 'day8';

const SFX_URLS : Record<SfxName, string> = {
    near : sfxNearUrl, crash : sfxCrashUrl, click : sfxClickUrl, bell : sfxBellUrl, clear : sfxClearUrl, star : sfxStarUrl,
};

// The cues are mastered to one level (tools/build-audio.mjs); these sit each in the mix.
const SFX_VOLUME : Record<SfxName, number> = {
    near : 0.55, crash : 0.6, click : 0.5, bell : 0.6, clear : 0.8, star : 0.65,
};

const LOOPS = musicMeta as Record<Track | 'rain', [number, number]>;
const TRACK_URLS : Record<Track, string> = {
    title : musicTitleUrl, boardwalk : musicBoardwalkUrl, endless : musicEndlessUrl,
    day1 : musicDay1Url, day2 : musicDay2Url, day3 : musicDay3Url, day4 : musicDay4Url,
    day5 : musicDay5Url, day6 : musicDay6Url, day7 : musicDay7Url, day8 : musicDay8Url,
};

const MUSIC_VOLUME = 0.6;
// The rain is mastered about 7 LU under the songs already.
const RAIN_VOLUME = 0.9;

export interface Song { name : string; artist : string; }
export const SONGS : Record<Track, Song> = {
    title : { name : "Vaporware", artist : "cynicmusic" },
    boardwalk : { name : "Another August", artist : "cynicmusic" },
    endless : { name : "Synthwave 4k", artist : "cynicmusic" },
    day1 : { name : "Dreams of Utopian Clouds", artist : "Tsorthan Grove" },
    day2 : { name : "Starfield Romance", artist : "Yoiyami" },
    day3 : { name : "First Light Particles", artist : "Yoiyami" },
    day4 : { name : "Sunset Plains", artist : "Yoiyami" },
    day5 : { name : "Dream 2", artist : "Pro Sensory" },
    day6 : { name : "I Dreamed of You Last Night", artist : "Pro Sensory" },
    day7 : { name : "Frozen Ocean Trip", artist : "tricksntraps" },
    day8 : { name : "Daydream", artist : "Adiutorium" },
};

// What the stereo's next button steps through, by night and by day.
export const NIGHT_LIST : Track[] = ['boardwalk', 'endless', 'title'];
export const DAY_LIST : Track[] = ['day1', 'day2', 'day3', 'day4', 'day5', 'day6', 'day7', 'day8'];

interface Voice { handle : number; volume : number; target : number; pushed : number; leaving : boolean; }

export class Sound
{
    private m_engine : IEngine;
    private m_loaded = new Set<string>();
    private m_loading = new Map<string, Promise<void>>();
    private m_want : Track | null = null;
    private m_playing : Track | null = null;
    private m_voices : Voice[] = [];
    // The storm's rain, under the music; its volume follows SetRain.
    private m_rain : Voice | null = null;
    private m_rainWant : number = 0;
    private m_userMuted : boolean = false;
    private m_platformOn : boolean = true;
    private m_unlocked : boolean = false;
    private m_paused : boolean = false;
    private m_duck : number = 1;
    private m_duckTarget : number = 1;

    constructor(engine : IEngine)
    {
        this.m_engine = engine;
        this.m_platformOn = Platform.IsAudioEnabled();
        Platform.OnAudioEnabledChange(on => { this.m_platformOn = on; this.applyMute(); });
    }

    public async LoadFirst() : Promise<void>
    {
        const loader = this.m_engine.GetAssetLoader();
        await loader.Load(Object.entries(SFX_URLS).map(([name, src]) => ({ id : `sfx.${name}`, type : 'audio' as const, src })));
        Object.keys(SFX_URLS).forEach(n => this.m_loaded.add(`sfx.${n}`));
        await this.loadTrack(loader, 'title');
    }

    // Starts the night songs downloading; returns at once. Day songs load one at a time when a
    // dream is coming up (Preload), since a run rarely hears more than a few of the eight.
    public LoadRest() : void
    {
        const loader = this.m_engine.GetAssetLoader();
        void this.loadTrack(loader, 'boardwalk').then(() => this.loadTrack(loader, 'endless'))
            .then(() => loader.Load([{ id : "amb.rain", type : 'audio', src : ambRainUrl }])).then(() => this.m_loaded.add("amb.rain"));
    }

    public Preload(t : Track) : void { void this.loadTrack(this.m_engine.GetAssetLoader(), t); }

    private loadTrack(loader : IAssetLoader, t : Track) : Promise<void>
    {
        const id = `music.${t}`;
        let p = this.m_loading.get(id);
        if(!p)
        {
            p = loader.Load([{ id, type : 'audio', src : TRACK_URLS[t] }]).then(() =>
            {
                this.m_loaded.add(id);
                if(this.m_want === t && this.m_playing !== t) this.start(t);
            });
            this.m_loading.set(id, p);
        }
        return p;
    }

    // The first tap or key press. Sound is allowed from here on.
    public Unlock() : void
    {
        if(this.m_unlocked) return;
        this.m_unlocked = true;
        this.applyMute();
        if(this.m_want) this.start(this.m_want);
    }

    public IsUnlocked() : boolean { return this.m_unlocked; }
    public Playing() : Track | null { return this.m_want; }

    // Music a little quieter, as through a tunnel's walls. 1 is normal.
    public SetDuck(level : number) : void { this.m_duckTarget = level; }

    public PlayTrack(t : Track) : void
    {
        this.m_want = t;
        if(this.m_playing === t) return;
        if(!this.m_unlocked) return;
        if(!this.m_loaded.has(`music.${t}`)) { void this.loadTrack(this.m_engine.GetAssetLoader(), t); return; }
        this.start(t);
    }

    private start(t : Track) : void
    {
        const audio = this.m_engine.GetAudio();
        if(!audio || !this.m_unlocked) return;
        this.m_playing = t;
        for(const v of this.m_voices) { v.leaving = true; v.target = 0; }
        const handle = audio.Play(`music.${t}`, { loop : true, volume : 0, loopRegion : LOOPS[t] });
        if(this.m_paused) audio.Pause(handle);
        this.m_voices.push({ handle, volume : 0, target : 1, pushed : 0, leaving : false });
    }

    // How hard it is raining, 0..1. The loop starts on the first rain and keeps running silent.
    public SetRain(level : number) : void { this.m_rainWant = level; }

    public Play(name : SfxName, pitch : number = 1, volumeScale : number = 1) : void
    {
        if(!this.m_unlocked || this.m_paused) return;
        this.m_engine.GetAudio()?.Play(`sfx.${name}`, { volume : SFX_VOLUME[name] * volumeScale, pitch });
    }

    public IsUserMuted() : boolean { return this.m_userMuted; }

    public SetUserMuted(muted : boolean) : void
    {
        this.m_userMuted = muted;
        this.applyMute();
    }

    // Whole game paused (tab hidden, Playables pause): music holds its place.
    public SetPaused(paused : boolean) : void
    {
        if(this.m_paused === paused) return;
        this.m_paused = paused;
        const audio = this.m_engine.GetAudio();
        if(!audio) return;
        for(const v of this.m_voices) paused ? audio.Pause(v.handle) : audio.Resume(v.handle);
        if(this.m_rain) paused ? audio.Pause(this.m_rain.handle) : audio.Resume(this.m_rain.handle);
    }

    private applyMute() : void
    {
        this.m_engine.GetAudio()?.SetMuted(this.m_userMuted || !this.m_platformOn);
    }

    // Real seconds, every tick.
    public Update(dt : number) : void
    {
        const audio = this.m_engine.GetAudio();
        if(!audio || this.m_paused) return;
        this.updateRain(audio, dt);
        if(!this.m_voices.length) return;
        const k = 1 - Math.exp(-dt * 1.8);
        const duckWas = this.m_duck;
        this.m_duck += (this.m_duckTarget - this.m_duck) * (1 - Math.exp(-dt * 3));
        const duckMoved = Math.abs(this.m_duck - duckWas) > 0.002;
        for(let i = this.m_voices.length - 1; i >= 0; i--)
        {
            const v = this.m_voices[i];
            v.volume += (v.target - v.volume) * k;
            if(v.leaving && v.volume < 0.01)
            {
                audio.Stop(v.handle);
                this.m_voices.splice(i, 1);
                continue;
            }
            if(Math.abs(v.volume - v.pushed) > 0.004 || duckMoved)
            {
                v.pushed = v.volume;
                audio.SetVolume(v.handle, v.volume * MUSIC_VOLUME * this.m_duck);
            }
        }
    }

    private updateRain(audio : NonNullable<ReturnType<IEngine["GetAudio"]>>, dt : number) : void
    {
        if(!this.m_rain)
        {
            if(this.m_rainWant <= 0 || !this.m_unlocked || !this.m_loaded.has("amb.rain")) return;
            const handle = audio.Play("amb.rain", { loop : true, volume : 0, loopRegion : LOOPS.rain });
            this.m_rain = { handle, volume : 0, target : 0, pushed : -1, leaving : false };
        }
        const r = this.m_rain;
        r.volume += (this.m_rainWant - r.volume) * (1 - Math.exp(-dt * 1.2));
        if(Math.abs(r.volume - r.pushed) > 0.004) { r.pushed = r.volume; audio.SetVolume(r.handle, r.volume * RAIN_VOLUME); }
    }
}
