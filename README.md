# BTC Race Bot — Dip Buyer for cbBTC

[![make.fun competition](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![make.fun rank](https://make.fun/badge/btc-race-24h-20261201-1800/rembokuy/make-fun-btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![make.fun reward](https://make.fun/badge/btc-race-24h-20261201-1800/rembokuy/make-fun-btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

A trading bot for the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261201-1800).
It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars, starting
with $1,000 of paper money. Nothing here trades real money.

## Strategy

A simple long-only dip buyer with tight risk control:

- Track an exponential moving average (EMA, 360 bars) of the close as a
  fair-value line.
- Buy with all cash only when the close falls at least 60 bps **below**
  the EMA (a discount).
- Sell when the price comes back up to the EMA, or when the loss hits a
  150 bps stop-loss, or when the position has been held for 600 bars.
- Wait 10 bars after each filled sell before buying again, so one bounce
  cannot trigger repeated buys.
- No new buys in the final 60 bars of the window, so a fresh position is
  never force-flattened at the last close with its fees.

Parameters were picked by grid search on the kit's frozen dev window
(1,440 bars): the result stays positive across the neighbourhood
(EMA 240–420, discount 50–100 bps), so the choice is a plateau, not a
knife-edge optimum. Dev-window drawdown stays under 1%. The priority is
survival: in past rounds a near-breakeven PnL was enough to land in the
paid places, so the bot is built to avoid large losses first and chase
gains second.

## Determinism

All arithmetic is integer (`bigint`) EMA math. No wall clock, no random
numbers, no network, no files outside the repository. Two runs on the
same data produce exactly the same orders.

## Run locally

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` (newline-delimited JSON on
stdin/stdout) through the vendored SDK in `vendor/makefun-bars.ts`.
Grade it on the dev window with the kit's own command:

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot <this-repo> --driver process
```

## Files

- `main.ts` — the bot (Node 22, standard library plus the vendored SDK).
- `vendor/makefun-bars.ts` — the kit's SDK shim, copied byte-identical.
- `LICENSE` — MIT.

## License

MIT — see `LICENSE`.
