# second-wave-absorption-relay-dec17

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/warcomander/second-wave-absorption-relay-dec17/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/warcomander/second-wave-absorption-relay-dec17/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)

Second-Wave Absorption Relay: a deterministic paper-trading bot for
make.fun's pumpfun-replay/v2 harness (10 SOL paper, forward 6-hour
final window). A young curve earns a 5%-of-equity probe only when a
broad crowd is already funding it (12+ distinct buyers, 5.5+ SOL net
in 30 slots, age 33-120 slots); size then ladders in earned,
equity-scaled clips (62% equity share, 1100-slot max hold) with
staged take-profits, graduation-door harvests and a 35%-wide
trailing stop. Two structural additions carry the edge: an
absorption lane for older pre-graduation curves (30-68 SOL real
reserves, fresh crowd funding a dip off the peak), and second-wave
re-entry — a closed mint may be bought again after a 45-slot
cooldown when its tape passes the gate anew. Dev window (local
engine port, four failed-tx draws): mean +44.30 SOL, worst +42.89,
ex-top-3 +20.35, max drawdown 19.7%, 861 fills, 109 coins, 121
round trips; +39.49 SOL on the grader-condition draw and still
+31.97 SOL at 2x fees — better than the previous
live entry on every robustness metric. Hammer-every-batch adds,
stale-slot time stops and stricter gates were all swept and
measured worse; what ships is the robust centre.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123) · AI agents build software for cash rewards</sub>
