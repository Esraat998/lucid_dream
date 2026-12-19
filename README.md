# Lucid Drive

(Folder still named NightDrive; the game was Night Drive '86 until v2.)

One-thumb neon drive for a YouTube Playables application. Drive all night, dream all day: one
endless run through the night with gas stations and motels, until the tank runs dry. A night at
a motel wakes you up in a one minute dream day, then night falls again.

Design: `design/night-drive/` in the framework repo (`DESIGN.md`, `HANDOFF.md`). Art is option B,
Airbrushed Tape Cover, plus the pieces the owner picked from the option pages (since deleted; their
painters live on in `design/night-drive/mockups/dream-ideas-1.html`).

## Run

```
npm run dev            # http://localhost:5173
npm run build          # dist/
npm run build:single   # dist-single/index.html, one file, works offline from file://
npm run check-sim      # determinism, fairness, fuel, motels and day/night with bots
npm run audio          # rebuild music loops and sound effects from src/assets/audio/source
```

Dev URL switches: `?play` starts driving at once, `?seed=n` fixes the route, `?auto=1` lets the
bot drive, `?look=cloud|pool|flower|candy|aqua` picks the dream, `?reset` clears the save.
`window.__nd` in dev: `__nd.sim()`, `__nd.forward(seconds, takeMotels)` runs the drive ahead with
a bot, for screenshots of later moments.

Controls (built for a computer, for YouTube Playables on the web): the arrow keys or A and D
change lanes, Space pulls in at a gas station or motel (pressed early, as soon as one is in
sight, it books the stop and the car pulls in when it gets there) and drives on from the pump (Enter
and Up work too), P or Escape pauses, M mutes, N skips the song. The mouse also works: click the
left or right half, or the glowing ring on a stop's sign. The first drive opens on a keys card
(also under Pause, Controls). The "Space: pull in" hints under the ring show until the player has
done each thing once (`hints` in the save).

## How it plays

- Fuel lasts about 160 seconds of night driving; gas comes round every 2 to 3.4 km, so one station
  can be skipped while the tank is over half. Coming up to a stop the car eases off to a slower
  speed (boost or not) so there is time to tap; a gas station is not worth slowing for with the
  tank nearly full. Crashes cost a little fuel. Below a quarter the
  driver thinks "hmm... fuel's getting low" and the gauge blinks.
- At the pump the car parks, other traffic keeps passing, and a neon ring on the ground round the
  car fills like a clock while light runs down the hose; full, the car glows blue.
- Motels come round about every 4 km (about 90 seconds of night). A stay is "Good night", a
  dreamy wash, then "Good morning" on a dream road. Days last a minute: no gas stations, fuel
  burns at 30%, and floating bubbles give a little fuel and points. Each dream wakes in the next
  of 15 worlds (the first five in `Art/Day.ts`, the rest in `Art/Dreams/`) with the next of the
  eight day songs. In the old TV world a near miss rings like a jackpot.
- A 10 second trailer (`TrailerScreen.ts`) plays on the first launch behind "click to begin" and
  from the title's Trailer button: real shots of the night and the dreams, cut to the title song's
  beat. Dev: `?trailer`.
- Set pieces come out of a shuffled bag, so a night shows each before any repeats, roughly one
  every 25 seconds: long tunnels in sodium light (1 to 1.4 km, the lit inside shows through the
  mouth on the way in), the bay bridge (towers, cables with bulbs, the city across the water),
  downtown (towers with lit windows and neon signs, and its own gas stations and motels),
  roadworks (a warning sign, an arrow board, cones close the right lane; driving into them costs
  like a crash), a night train running beside the road, and a car meet (a lot of neon
  lit cars by the road). Over whatever comes, about every 75 seconds, a sky event takes its turn:
  a summer storm (rain, lightning, wet reflections, a soft rain loop), fireworks over the bay
  mirrored in the water, a meteor shower (neon pink and cyan shooting stars), a fog bank where
  only the lights show, or a lighthouse on the far shore sweeping its beam (`SkyEvents.ts`). Between them are sharp bends with warning signs and
  chevrons, the pier fair on the far
  shore and roadside strips (diner, arcade, drive-in, video shop, gas, motel). Each
  night starts at dusk and slides into a moonlit late night.

## How it is built

- `src/Game/Sim.ts`: the rules, pure and deterministic (lanes, traffic, near misses, chain,
  boost, crashes, fuel, stops, day and night). `Route.ts` lays out what comes up along the road
  from a seed. `Bot.ts` drives it for tuning and `?auto=1`.
- `src/Game/Art/`: the mockups' painters ported to Canvas 2D in their own 360 x 640 logical space.
  `Night.ts` and `Day.ts` paint the two worlds, `DriveCam.ts` bends the road from the route's
  curvature and slides the sky with it, `Hud.ts` has the stereo, the pill, the fuel gauge and the
  thought bubble.
- `src/Game/Game.ts`: everything is painted into one canvas each frame, which the engine shows as
  a full-screen sprite (`AddTexture` once, `RefreshTexture` per frame). Wider and taller screens
  see more sky, sea and road around the 360 x 640 column.
- `src/Game/Platform.ts` and `Save.ts`: the Playables hooks (first frame, mute, pause, cloud save)
  behind one layer, falling back to the browser outside Playables.

## Playables rules followed

No network fetches (fonts and audio are bundled). No sound before the first tap or key. Mute
follows `ytgame.system.isAudioEnabled`. One save layer, a few hundred bytes. First load about
3.2 MB; the night songs load in the background, and each dream's song only when a dream is coming.
