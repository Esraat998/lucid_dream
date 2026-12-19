# What's in Lucid Drive

A quick list for checking. Run `npm run dev`, then open a link from the **Check** column (add
`&seed=11` to any of them to get the same road every time). Each link drives ahead by itself and
stops right at that piece.

Base address: `http://localhost:5173/` (if Vite picks another port, use that one).

## Night: set pieces on the road

They come one after another, shuffled, so every piece shows up before any repeats.

| Piece | What you see | Check |
|---|---|---|
| Sharp bend | Warning sign, chevron boards, the sky swings with the turn | `?play&at=bend` |
| Tunnel | Hillside mouth with the lit road inside, sodium lamps, fans, signs | `?play&at=tunnel` |
| Pier fair | Ferris wheel and coaster lights on the far shore | `?play&at=pier` |
| Roadside strip | Diner, arcade, drive-in, video shop, maybe gas and a motel | `?play&at=strip` |
| Bay bridge | Water both sides, towers, cables of pink bulbs, the city across the bay | `?play&at=bridge` |
| Downtown | Tower blocks, neon signs, its own gas station and motel | `?play&at=city` |
| Roadworks | Warning sign, arrow board, cones close the right lane | `?play&at=works` |
| Night train | A lit train runs beside the road and falls behind | `?play&at=train` |
| Car meet | A lot of underglow cars, people, string lights | `?play&at=meet` |

## Night: sky events

One at a time, laid over whatever is on the road, about every 75 seconds. Fireworks, meteors and
the lighthouse never come in downtown or a tunnel, where the sky is hidden.

| Event | What you see and hear | Check |
|---|---|---|
| Summer storm | Rain, splashes, wet reflections, lightning, soft rain sound | `?play&at=storm` |
| Fireworks | Bursts over the bay, mirrored in the water | `?play&at=fireworks` |
| Meteor shower | Neon shooting stars in pink and cyan, passing behind the hills, sun and moon | `?play&at=meteors` |
| Fog bank | Only tail lights and lamps show through | `?play&at=fog` |
| Lighthouse | A lighthouse across the water, its beam sweeping the road | `?play&at=lighthouse` |

## Night: stops

| Stop | What happens | Check |
|---|---|---|
| Gas station | Space as soon as it's in sight books it ("Pulling in for gas"); the car slows, pulls in, and a glow ring fills round it. Clicking the ring works too | `?play&at=gas` |
| Motel | Same way in; "Good night", a dreamy fade, then a one minute dream day | `?play&at=motel` |

## Day: dream worlds

Each motel stay wakes up in the next one, in this order. A day lasts one minute, has no gas
stations, burns little fuel and has bubbles to drive through for fuel and points.

| # | World | Check |
|---|---|---|
| 1 | Cloud road | `?play&day=cloud` |
| 2 | Endless mall | `?play&day=mall` |
| 3 | Pool daydream | `?play&day=pool` |
| 4 | Liminal playground | `?play&day=play` |
| 5 | Flower hills | `?play&day=flower` |
| 6 | Bedroom sky | `?play&day=bedroom` |
| 7 | Candy land | `?play&day=candy` |
| 8 | Bubble bath ocean | `?play&day=bath` |
| 9 | Sky aquarium | `?play&day=aqua` |
| 10 | Old TV world (near misses ring a jackpot) | `?play&day=tv` |
| 11 | Butterfly garden at dusk | `?play&day=garden` |
| 12 | Frozen arcade | `?play&day=arcade` |
| 13 | Upside down city | `?play&day=upside` |
| 14 | Strawberry milk lake | `?play&day=milk` |
| 15 | Childhood hallway | `?play&day=hall` |

## Everything else

| Thing | Check |
|---|---|
| Trailer (10 s, first launch, or the title's Trailer button) | `?trailer` |
| Keys card (first drive, or Pause, Controls) | `?play&reset` |
| Title screen | `/` after the trailer has been seen once |
| Music: three night songs on the car stereo, eight day songs (one per dream) | press N to skip |

Controls on a computer: arrow keys or A and D change lanes, Space pulls in and drives on, P
pauses, M mutes, N skips the song. The mouse works too.
