// Headless checks for the drive: determinism, fairness (a careful bot never crashes), that gas
// stops keep a run going, that a motel night leads to a dream day and night falls again after it,
// and that skipping gas ends the run.
//
//   npm run check-sim

import assert from "node:assert";
import { Bot, type BotKind, type BotPlan } from "../src/Game/Bot";
import { FeatureKind, Route, StopKind } from "../src/Game/Route";
import { DAY_LENGTH, FUEL_PER_UNIT, Phase, Sim, World, type SimInput } from "../src/Game/Sim";

const DT = 1 / 60;

interface Run { sim : Sim; nights : number; dayTime : number; minutes : number; }

function run(seed : number, kind : BotKind, plan : BotPlan, maxMinutes = 20) : Run
{
    const sim = new Sim(seed), bot = new Bot(kind, plan), input : SimInput = { left : false, right : false, pull : false, go : false };
    let nights = 1, dayTime = 0;
    for(let i = 0; i < maxMinutes * 3600 && sim.phase !== Phase.Done; i++)
    {
        sim.Step(DT, bot.Decide(sim, DT, input));
        if(sim.world === World.Day) dayTime += DT;
        for(const e of sim.events) if(e.type === 'night') nights++;
    }
    return { sim, nights, dayTime, minutes : sim.elapsed / 60 };
}

function row(name : string, r : Run) : string
{
    const s = r.sim;
    return `${name.padEnd(8)} ${s.phase === Phase.Done ? "out of gas" : "still going"}  min ${r.minutes.toFixed(1).padStart(5)}  km ${s.Km().toFixed(1).padStart(5)}  score ${Math.round(s.score).toString().padStart(7)}  near ${String(s.nears).padStart(4)}  chain ${String(s.bestChain).padStart(2)}  crashes ${String(s.crashes).padStart(2)}  fills ${s.fillUps}  days ${s.days}  fuel ${s.fuel.toFixed(2)}`;
}

const loose = process.env.LOOSE === "1";
for(const seed of [11, 202, 3003])
{
    const a = run(seed, 'late', { gasBelow : 0.65, motels : true }, 8);
    const b = run(seed, 'late', { gasBelow : 0.65, motels : true }, 8);
    assert.strictEqual(a.sim.Hash(), b.sim.Hash(), `seed ${seed}: two runs differ`);

    const careful = run(seed, 'careful', { gasBelow : 0.65, motels : true });
    const steady = run(seed, 'steady', { gasBelow : 0.5, motels : true });
    const noGas = run(seed, 'steady', { gasBelow : -1, motels : false });
    console.log(`seed ${seed}`);
    console.log("  " + row("careful", careful));
    console.log("  " + row("steady", steady));
    console.log("  " + row("late", a));
    console.log("  " + row("no gas", noGas));

    if(!loose)
    {
        assert.ok(careful.sim.crashes === 0, `seed ${seed}: the careful bot crashed, traffic may be unfair`);
        assert.ok(careful.sim.phase !== Phase.Done, `seed ${seed}: a careful bot that stops for gas should still be driving after 20 minutes`);
        assert.ok(careful.sim.days >= 2, `seed ${seed}: motels should come round, got ${careful.sim.days} days in 20 minutes`);
        assert.ok(careful.nights >= 2, `seed ${seed}: night should fall again after a day`);
        assert.ok(Math.abs(careful.dayTime - careful.sim.days * DAY_LENGTH) < careful.sim.days * 6 + DAY_LENGTH, `seed ${seed}: days should last about ${DAY_LENGTH} s`);
        assert.ok(noGas.sim.phase === Phase.Done && noGas.minutes < 3.5, `seed ${seed}: skipping every gas station should end the run within a few minutes`);
    }
}
// The night road on its own: gas spacing (one skipped station must stay survivable, even past a
// tunnel), how often motels and tunnels come round, and how long tunnels are.
for(const seed of [11, 202, 3003])
{
    const route = new Route(seed), seen = new Set<object>();
    const gas : number[] = [], motels : number[] = [], tunnels : number[] = [], kinds = new Map<number, number>();
    let hiddenSky = 0;
    for(let d = 0; d < 300000; d += 50)
    {
        route.Ensure(d);
        for(const s of route.stops) if(!seen.has(s)) { seen.add(s); (s.kind === StopKind.Gas ? gas : motels).push(s.d); }
        for(const f of route.features)
        {
            if(seen.has(f)) continue;
            seen.add(f);
            kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1);
            if(f.kind === FeatureKind.Tunnel) tunnels.push(f.len);
        }
        // Fireworks, meteors or the lighthouse in view while downtown or a tunnel hides the sky.
        const covered = route.features.some(f => (f.kind === FeatureKind.City && d >= f.start - 160 || f.kind === FeatureKind.Tunnel && d >= f.start - 60) && d <= f.start + f.len);
        const open = route.features.some(f =>
        {
            if(f.kind === FeatureKind.Lighthouse) { const at = f.start + f.len * 0.55; return d >= at - 520 && d <= at - 140; }
            return (f.kind === FeatureKind.Fireworks || f.kind === FeatureKind.Meteors) && d >= f.start && d <= f.start + f.len;
        });
        if(covered && open) hiddenSky++;
    }
    let maxGap = 0, maxTwo = 0;
    for(let i = 1; i < gas.length; i++) maxGap = Math.max(maxGap, gas[i] - gas[i - 1]);
    for(let i = 2; i < gas.length; i++) maxTwo = Math.max(maxTwo, gas[i] - gas[i - 2]);
    const motelGap = (motels[motels.length - 1] - motels[0]) / (motels.length - 1);
    const tunnelLen = tunnels.reduce((a, b) => a + b, 0) / tunnels.length;
    console.log(`route ${seed}: gas gap max ${maxGap.toFixed(0)}, two gaps max ${maxTwo.toFixed(0)} (tank ${(1 / FUEL_PER_UNIT).toFixed(0)}), motel every ${motelGap.toFixed(0)}, tunnels ${tunnels.length} per 300k, mean length ${tunnelLen.toFixed(0)}, min ${Math.min(...tunnels).toFixed(0)}`);
    const names = ["bend", "tunnel", "pier", "strip", "bridge", "city", "works", "train", "storm", "fireworks", "meteors", "fog", "lighthouse", "meet"];
    console.log("  per 10 km: " + names.map((n, k) => `${n} ${((kinds.get(k) ?? 0) / 300000 * 5000).toFixed(1)}`).join(", "));
    if(!loose)
    {
        for(let k = 1; k < names.length; k++) assert.ok((kinds.get(k) ?? 0) / 300000 * 5000 > 0.25, `route ${seed}: ${names[k]} hardly ever comes round`);
        assert.ok(maxTwo < 1 / FUEL_PER_UNIT * 0.95, `route ${seed}: skipping one gas station can strand a full tank`);
        assert.ok(tunnels.length >= 30, `route ${seed}: tunnels should come round, got ${tunnels.length}`);
        assert.ok(Math.min(...tunnels) >= 400, `route ${seed}: a tunnel came out short`);
        assert.ok(hiddenSky === 0, `route ${seed}: a sky event plays where downtown or a tunnel hides it (${hiddenSky} times)`);
    }
}
console.log("check-sim OK");
