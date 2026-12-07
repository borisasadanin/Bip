# Biplane Bash

Two-player arcade biplane duel built with TypeScript + Phaser 3 (no audio). Play against a friend on one keyboard (or two gamepads), or against the computer.

## Run

```bash
npm install
npm run dev
```

Open the local Vite URL shown in the terminal. `npx tsc --noEmit` type-checks (Vite does not).

## How to win

- Each player has a colour. Pop balloons of **your** colour: +1 for you. Pop the **opponent's** colour: +1 for them.
- Crashing (ground, house, hot-air balloon basket) gives the opponent +1.
- Hot-air balloon: hit the envelope for a +3 jackpot.
- Rainbow balloon: a random power-up for 7 s — speed, shield (absorbs one crash or shot), magnet (pulls your balloons), or reversed controls for the opponent.
- Mid-air bump: the plane hitting from above or behind wins; head-on, both crash.
- Confetti cannon: a hit knocks the opponent into a stall.
- First to 7 wins a round, best of 3 rounds.

## Controls

| | Player 1 | Player 2 |
|---|---|---|
| Take off / pitch up | W | ↑ |
| Pitch down | S | ↓ |
| Flip direction (half loop) | A / D | ← / → |
| Confetti cannon | SPACE | ENTER |

- Gamepads: first pad = P1, second = P2. Stick or d-pad to fly, A/B/RB fire, Start pauses.
- ESC or P = pause (resume, restart, menu). After a match: R = rematch, M = menu.
- vs Computer: the human is P1 and may use either key set.
- 0 = toggle physics debug draw.

## Flight tips

Hold up on the ground to take off. Speed is only gained by diving; climbing steeply bleeds speed and you stall (recover by pointing the nose down). Flipping is a quick half loop, or a dive-under near the ceiling.

## Structure

- `src/main.ts` — Phaser config, scene list
- `src/config.ts` — all tunable constants
- `src/types.ts`, `src/players.ts` — shared types, plane catalogue, asset preloading
- `src/scenes/` — `StartScene` (menu, mode + plane select), `GameScene` (rules, rounds, power-ups, cannon), `PauseScene`
- `src/entities/` — `Plane` (flight model), `Balloon` / `BigBalloon`, `Cloud`
- `src/world/` — `Environment` (sky, parallax, house, flag), `CloudLayer`
- `src/fx/Effects.ts` — hit-stop, pops, crash, parachute, trails, confetti
- `src/ui/` — `Hud` (scores, rounds, win screen), `Hints` (first-time tips)
- `src/input/Controls.ts` — keyboard + gamepad; `src/ai/BotPilot.ts` — computer opponent
- `src/gfx/textures.ts` — procedural textures
