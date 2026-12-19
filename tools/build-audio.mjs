// Builds Night Drive's music and sound effects from the licensed masters in
// src/assets/audio/source (see CREDITS.md). ffmpeg comes from the ffmpeg-static dev dependency.
//
//   npm run audio              build everything
//   npm run audio -- --scan    print each song's loudness envelope, build nothing
//
// Songs loop like a tape on auto-reverse: the whole song plays, and the last few seconds of its
// ring-out are folded under its opening so it starts over with no gap. Each loop is written
// periodically padded (a second of its own tail before it, its head after it) and played with an
// tanvir-engine `loopRegion` over the middle period, so MP3 encoder padding never reaches the seam.
// Regions go to src/assets/audio/music.json (the rain ambience loop too, under "rain").

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FFMPEG = process.env.FFMPEG || createRequire(import.meta.url)("ffmpeg-static");
const AUDIO = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "assets", "audio");
const SRC = join(AUDIO, "source");
const SR = 44100;
const PAD = SR;
const MUSIC_KBPS = 96;
const DAY_CUT = 80, DAY_KBPS = 80;
const TMP = mkdtempSync(join(tmpdir(), "nd-audio-"));


function decode(file, channels, af = null)
{
    const buf = execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-i", join(SRC, file), ...(af ? ["-af", af] : []),
        "-f", "f32le", "-ac", String(channels), "-ar", String(SR), "-"], { maxBuffer : 1 << 30 });
    return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
}

function runFfmpeg(pcm, channels, args, out)
{
    const raw = join(TMP, "in.f32");
    writeFileSync(raw, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
    return execFileSync(FFMPEG, ["-hide_banner", "-nostats", "-y", "-f", "f32le", "-ar", String(SR),
        "-ac", String(channels), "-i", raw, ...args, out], { stdio : ["ignore", "pipe", "pipe"], maxBuffer : 1 << 26 });
}

function measureLufs(pcm, channels)
{
    const raw = join(TMP, "in.f32");
    writeFileSync(raw, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
    const r = spawnSync(FFMPEG, ["-hide_banner", "-nostats", "-f", "f32le", "-ar", String(SR), "-ac", String(channels),
        "-i", raw, "-af", "ebur128", "-f", "null", "-"], { encoding : "utf8", maxBuffer : 1 << 28 });
    const m = /I:\s+(-?[\d.]+) LUFS/.exec(r.stderr.slice(r.stderr.lastIndexOf("Summary")));
    if(!m) throw new Error("loudness measurement failed");
    return parseFloat(m[1]);
}

// Scales to `lufs`, then keeps the peak under -1 dBFS.
function normalizeTo(pcm, channels, lufs, name)
{
    const now = measureLufs(pcm, channels);
    const gain = Math.pow(10, (lufs - now) / 20);
    let peak = 0;
    for(let i = 0; i < pcm.length; i++) { pcm[i] *= gain; peak = Math.max(peak, Math.abs(pcm[i])); }
    if(peak > 0.89)
    {
        const k = 0.89 / peak;
        for(let i = 0; i < pcm.length; i++) pcm[i] *= k;
        peak = 0.89;
    }
    console.log(`${name.padEnd(18)} ${now.toFixed(1)} -> ${lufs} LUFS  peak ${(20 * Math.log10(peak)).toFixed(1)} dBFS`);
    return pcm;
}

function writeMp3(name, pcm, channels, kbps = MUSIC_KBPS)
{
    const out = join(AUDIO, name);
    runFfmpeg(pcm, channels, ["-c:a", "libmp3lame", "-b:a", `${kbps}k`], out);
    console.log(`${name.padEnd(18)} ${(pcm.length / channels / SR).toFixed(2)}s  ${(readFileSync(out).length / 1024).toFixed(0)} KB`);
}

function writeWav(name, pcm)
{
    const out = join(AUDIO, name);
    runFfmpeg(pcm, 1, ["-c:a", "pcm_s16le", "-ar", "32000"], out);
    console.log(`${name.padEnd(18)} ${(pcm.length / SR).toFixed(2)}s  ${(readFileSync(out).length / 1024).toFixed(0)} KB`);
}


// ---------------------------------------------------------------------------------------------
// Music

// RMS of each second, in dB, for choosing cut points.
function envelope(pcm)
{
    const n = pcm.length / 2, out = [];
    for(let s = 0; s + SR <= n; s += SR)
    {
        let e = 0;
        for(let i = s; i < s + SR; i++) { const v = (pcm[i * 2] + pcm[i * 2 + 1]) * 0.5; e += v * v; }
        out.push(10 * Math.log10(e / SR + 1e-12));
    }
    return out;
}

function padPeriodic(body)
{
    const n = body.length / 2;
    const out = new Float32Array((n + PAD * 2) * 2);
    for(let i = 0; i < n + PAD * 2; i++)
    {
        const j = ((i - PAD) % n + n) % n;
        out[i * 2] = body[j * 2];
        out[i * 2 + 1] = body[j * 2 + 1];
    }
    return out;
}

// First and last sample louder than `db`.
function soundBounds(pcm, db)
{
    const th = Math.pow(10, db / 20), n = pcm.length / 2;
    let a = 0, b = n - 1;
    while(a < n && Math.abs(pcm[a * 2]) < th && Math.abs(pcm[a * 2 + 1]) < th) a++;
    while(b > a && Math.abs(pcm[b * 2]) < th && Math.abs(pcm[b * 2 + 1]) < th) b--;
    return [a, b + 1];
}

// The whole song as one loop. The last `fold` seconds (the ring-out) are mixed over the opening,
// faded so the ending's tail sinks under the new start.
// `start` and `max` cut an excerpt out of a long track: a dream day lasts 3 minutes.
// An excerpt cut out of the middle of a song gets a crossfade both ways at the seam (head
// fading in as the tail fades out), so the join doesn't swell; whole songs keep their own start.
function buildSong(file, out, fold, start = 0, max = Infinity, kbps = MUSIC_KBPS)
{
    const pcm = decode(file, 2);
    let [a, b] = soundBounds(pcm, -60);
    a = Math.max(a, Math.round(start * SR));
    b = Math.min(b, a + Math.round(max * SR));
    const f = Math.round(fold * SR);
    const body = pcm.slice(a * 2, (b - f) * 2);
    const n = body.length / 2;
    for(let i = 0; i < f && i < n; i++)
    {
        const g = Math.cos((i / f) * Math.PI / 2), h = max < Infinity ? Math.sin((i / f) * Math.PI / 2) : 1;
        body[i * 2] = body[i * 2] * h + pcm[(b - f + i) * 2] * g;
        body[i * 2 + 1] = body[i * 2 + 1] * h + pcm[(b - f + i) * 2 + 1] * g;
    }
    normalizeTo(body, 2, -19, out);
    writeMp3(out, padPeriodic(body), 2, kbps);
    return [1, 1 + n / SR];
}


// A steady bed cut from a long field recording. Rain is noise, not a song, so the fold is an
// equal-power crossfade (head fades in as the tail fades out) and the seam keeps its level.
// The double high-pass takes out the street rumble so nothing thumps under the music.
function buildAmbience(file, out, start, length, fold, highpass, lufs)
{
    const pcm = decode(file, 2, `highpass=f=${highpass}:poles=2,highpass=f=${highpass}:poles=2`);
    const a = Math.round(start * SR), n = Math.round(length * SR), f = Math.round(fold * SR);
    const body = pcm.slice(a * 2, (a + n) * 2);
    for(let i = 0; i < f; i++)
    {
        const t = (i / f) * Math.PI / 2, gIn = Math.sin(t), gOut = Math.cos(t);
        body[i * 2] = body[i * 2] * gIn + pcm[(a + n + i) * 2] * gOut;
        body[i * 2 + 1] = body[i * 2 + 1] * gIn + pcm[(a + n + i) * 2 + 1] * gOut;
    }
    normalizeTo(body, 2, lufs, out);
    writeMp3(out, padPeriodic(body), 2);
    return [1, 1 + n / SR];
}


// ---------------------------------------------------------------------------------------------
// Sound effects (mono WAV at 32 kHz: no MP3 start latency, small)

function unit(pcm)
{
    let peak = 0;
    for(const v of pcm) peak = Math.max(peak, Math.abs(v));
    if(peak > 0) for(let i = 0; i < pcm.length; i++) pcm[i] /= peak;
    return pcm;
}

function cut(pcm, seconds) { return pcm.slice(0, Math.min(pcm.length, Math.round(seconds * SR))); }

function trimLead(pcm, threshold)
{
    let s = 0;
    while(s < pcm.length && Math.abs(pcm[s]) < threshold) s++;
    return pcm.slice(Math.max(0, s - Math.round(0.004 * SR)));
}

function fadeEdges(pcm, inSec, outSec)
{
    const n = pcm.length, a = Math.round(inSec * SR), b = Math.round(outSec * SR);
    for(let i = 0; i < n; i++)
    {
        let g = 1;
        if(i < a) g = i / a;
        if(i >= n - b) g = Math.min(g, (n - 1 - i) / b);
        pcm[i] *= g;
    }
    return pcm;
}

function mixIn(dst, layer, at, db)
{
    const o = Math.round(at * SR), g = Math.pow(10, db / 20);
    for(let i = 0; i < layer.length && o + i < dst.length; i++) dst[o + i] += layer[i] * g;
    return dst;
}

// Short cues are matched on their loudest 100 ms, K-weighted, so bright and dull sounds compare fairly.
function biquad(x, b0, b1, b2, a0, a1, a2)
{
    const y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for(let i = 0; i < x.length; i++)
    {
        const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
        x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
}

function peakLoudness(pcm)
{
    let w = 2 * Math.PI * 38 / SR, c = Math.cos(w), al = Math.sin(w);
    let y = biquad(pcm, (1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
    const A = Math.pow(10, 4 / 40);
    w = 2 * Math.PI * 1681 / SR; c = Math.cos(w); al = Math.sin(w) / (2 * 0.707);
    const s = 2 * Math.sqrt(A) * al;
    y = biquad(y, A * ((A + 1) + (A - 1) * c + s), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - s),
        (A + 1) - (A - 1) * c + s, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - s);
    const win = Math.round(0.1 * SR);
    let best = 0, acc = 0;
    for(let i = 0; i < y.length; i++)
    {
        acc += y[i] * y[i];
        if(i >= win) acc -= y[i - win] * y[i - win];
        best = Math.max(best, acc / Math.min(i + 1, win));
    }
    return 10 * Math.log10(best + 1e-12);
}

function level(pcm, db, name)
{
    const now = peakLoudness(pcm);
    let gain = Math.pow(10, (db - now) / 20), peak = 0;
    for(let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i] * gain));
    if(peak > 0.89) gain *= 0.89 / peak;
    for(let i = 0; i < pcm.length; i++) pcm[i] *= gain;
    console.log(`${name.padEnd(18)} ${now.toFixed(1)} -> ${peakLoudness(pcm).toFixed(1)} dB (K, 100 ms)`);
    return pcm;
}

// All cues sit above ~200 Hz: soft air and shimmer, nothing that thumps.
const SOFT = -16;

function buildSfx()
{
    // Near miss: a soft rising shimmer whoosh. The game raises its pitch as the chain grows.
    const whoosh = trimLead(decode("whoosh-shimmer_cjdeets.mp3", 1, "highpass=f=260:poles=2,lowpass=f=9000"), 0.01);
    writeWav("sfx_near.wav", level(fadeEdges(cut(whoosh, 0.8), 0.004, 0.35), SOFT, "near"));

    // Crash: a muffled puff with a little crumple on top, high-passed so it is air, not a thud.
    const puff = unit(trimLead(decode("puff-of-smoke_qubodup.mp3", 1, "highpass=f=280:poles=2,highpass=f=280:poles=2,lowpass=f=5000"), 0.01));
    const crumple = unit(trimLead(decode("crumple_j1987.mp3", 1, "highpass=f=500"), 0.01));
    const crash = new Float32Array(Math.round(0.55 * SR));
    mixIn(crash, cut(puff, 0.55), 0, 0);
    mixIn(crash, fadeEdges(cut(crumple, 0.4), 0.002, 0.2), 0.02, -8);
    writeWav("sfx_crash.wav", level(fadeEdges(crash, 0.002, 0.2), SOFT, "crash"));

    // Buttons: a tiny click.
    const click = unit(decode("click-002_kenney.ogg", 1, "highpass=f=400"));
    writeWav("sfx_click.wav", level(fadeEdges(click, 0.001, 0.02), SOFT - 2, "click"));

    // Boost and checkpoint: a small bell with the click under it.
    const ding = unit(trimLead(decode("ding_mashedtatoes2.mp3", 1, "highpass=f=300"), 0.01));
    const bell = new Float32Array(Math.round(0.6 * SR));
    mixIn(bell, ding, 0.012, 0);
    mixIn(bell, click, 0, -9);
    writeWav("sfx_bell.wav", level(fadeEdges(bell, 0.002, 0.2), SOFT, "bell"));

    // Stage clear: four warm chimes climbing to a ring.
    const win = trimLead(decode("chimes-success_rob-marion.mp3", 1), 0.01);
    writeWav("sfx_clear.wav", level(fadeEdges(cut(win, 1.55), 0.003, 0.5), SOFT, "clear"));

    // One star on the results card. The game raises its pitch per star.
    const star = trimLead(decode("sparkling-star_lilmati.mp3", 1), 0.01);
    writeWav("sfx_star.wav", level(fadeEdges(cut(star, 1.1), 0.003, 0.6), SOFT - 1, "star"));
}


const SONGS = [
    ["another-august.mp3", "music_boardwalk.mp3", "boardwalk"],
    ["vaporware.mp3", "music_title.mp3", "title"],
    ["synthwave-4k.mp3", "music_endless.mp3", "endless"],
    // Day music, picked by the owner from the CC0 listening page (design/night-drive/day-music).
    // Long tracks are cut to an excerpt (start, length in seconds) to keep the download small.
    // A dream day lasts a minute, so each is an 80 second loop at 80 kbps to keep the download small.
    ["day-dreams-of-utopian-clouds.ogg", "music_day1.mp3", "day1", 0, DAY_CUT, DAY_KBPS],
    ["day-starfield-romance.mp3", "music_day2.mp3", "day2", 0, DAY_CUT, DAY_KBPS],
    ["day-first-light-particles.mp3", "music_day3.mp3", "day3", 0, DAY_CUT, DAY_KBPS],
    ["day-sunset-plains.mp3", "music_day4.mp3", "day4", 40, DAY_CUT, DAY_KBPS],
    ["day-dream-2.mp3", "music_day5.mp3", "day5", 60, DAY_CUT, DAY_KBPS],
    ["day-i-dreamt-of-you.mp3", "music_day6.mp3", "day6", 0, DAY_CUT, DAY_KBPS],
    ["day-frozen-ocean-trip.ogg", "music_day7.mp3", "day7", 30, DAY_CUT, DAY_KBPS],
    ["day-daydream.mp3", "music_day8.mp3", "day8", 0, DAY_CUT, DAY_KBPS],
];

try
{
    if(process.argv.includes("--scan"))
    {
        for(const [file] of SONGS)
        {
            const env = envelope(decode(file, 2));
            console.log(file, env.length, "s");
            console.log("  head", env.slice(0, 20).map(v => v.toFixed(0)).join(" "));
            console.log("  tail", env.slice(-20).map(v => v.toFixed(0)).join(" "));
        }
    }
    else
    {
        const meta = {};
        for(const [file, out, key, start, max, kbps] of SONGS) meta[key] = buildSong(file, out, 4, start, max, kbps);
        // Summer storm rain under the music: the steadiest 30 s of the recording (picked by
        // measured 100 ms level spread), well under the songs' -19 LUFS.
        meta.rain = buildAmbience("rain-soft_bonnyorbit.mp3", "amb_rain.mp3", 59.5, 30, 3, 170, -26);
        writeFileSync(join(AUDIO, "music.json"), JSON.stringify(meta, null, 4) + "\n");
        buildSfx();
    }
}
finally
{
    rmSync(TMP, { recursive : true, force : true });
}
