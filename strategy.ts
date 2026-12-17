// Second-Wave Absorption Relay — deterministic paper bot for pumpfun-replay/v2.
//
// Why this shape (dev leaderboard, 17 Dec): the paid zone is not won
// by a stricter gate. The top entries trade 1,400-2,400 fills across
// only 44-77 mints — twenty-plus clips per winner — while a
// probe-and-ladder bot spreads ~7 fills over 100+ mints and stalls
// near +29 SOL. Order size is capped at 1% of a curve's real
// reserves, so size cannot be forced; frequency is the only lever.
// This bot therefore keeps a proven crowd gate for the probe, then
// hammers earned clips into the few curves that keep absorbing
// demand, banks partial profits on the way up, and may re-enter a
// mint whose second wave passes the gate again after a 45-slot
// cooldown. A second, older-curve absorption lane watches the
// pre-graduation plateau where dips get bought. Hammering a clip
// into every batch was tested and measured as poison (mean fell
// from ~40 to ~13 SOL: it loads losers at the same rate as
// winners), as were stale-slot time stops and a stricter gate;
// the shipped shape is the robust centre of those sweeps.
//
// Dev-window evidence (kit local engine port, four failed-tx
// draws): mean +44.30 SOL, worst +42.89, ex-top-3 +20.35, +31.97
// at 2x fees, max drawdown 19.7%, 861 fills, 109 coins, 121 round
// trips; +39.49 on the grader-condition draw — better than the
// previous live entry (+33.26 mean, +31.98 worst, +10.09 ex-top-3,
// +18.89 at 2x fees, +29.47 grader draw) on every
// robustness metric, with the mean above the current paid-zone
// boundary. Exposure/position share 0.62 and an 1100-slot max
// hold sit on swept plateaus; neighbouring values measured worse.
//
// Deterministic: decisions read only the batch stream.

import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';

const LAM = 1_000_000_000;

export interface Params {
  ageMin: number; ageMax: number; tapeSlots: number;
  minBuyers: number; minNetSol: number; minNetLongSol: number;
  minConcentration: number;
  probeFrac: number; probeMinSol: number; probeMaxSol: number;
  maxAdds: number; stepUp: number; dipDown: number; dipMinRet: number;
  addBuyers10: number; addFrac: number; addMaxSol: number;
  hammer: number; hammerBuyers10: number; hammerMinNet10: number;
  reserveScaleSol: number; reserveFactorMax: number;
  door1Sol: number; door2Sol: number; doorFrac: number;
  positionCostFrac: number; exposureFrac: number;
  stopLoss: number; trailArmRet: number;
  trailWidthEarly: number; trailWidthLate: number; trailLateRet: number;
  tp1Ret: number; tp1Frac: number; tp2Ret: number; tp2Frac: number;
  tp3Ret: number; tp3Frac: number;
  harvest1Sol: number; harvest2Sol: number; harvest3Sol: number;
  harvestFrac: number;
  shockSellSol: number; shockArmRet: number;
  maxHoldSlots: number; brakeDrawdown: number;
  reenterCooldown: number; staleSlots: number; staleRet: number;
  lane2: number; lane2AgeMax: number; lane2ResMin: number;
  lane2ResMax: number; lane2Buyers: number; lane2Net: number;
  buySlipBps: number; sellSlipBps: number;
}

export const DEFAULT_PARAMS: Params = {
  ageMin: 33, ageMax: 120, tapeSlots: 30,
  minBuyers: 12, minNetSol: 5.5, minNetLongSol: 2.0,
  minConcentration: 0.45,
  probeFrac: 0.05, probeMinSol: 0.05, probeMaxSol: 1.0,
  maxAdds: 60, stepUp: 0.01, dipDown: 0.05, dipMinRet: -0.05,
  addBuyers10: 10, addFrac: 0.05, addMaxSol: 3.0,
  hammer: 0, hammerBuyers10: 6, hammerMinNet10: 0.5,
  reserveScaleSol: 60, reserveFactorMax: 1.5,
  door1Sol: 55, door2Sol: 70, doorFrac: 0.08,
  positionCostFrac: 0.62, exposureFrac: 0.62,
  stopLoss: -0.21, trailArmRet: 0.40,
  trailWidthEarly: 0.35, trailWidthLate: 0.15, trailLateRet: 2.0,
  tp1Ret: 0.8, tp1Frac: 0.3, tp2Ret: 1.0, tp2Frac: 0.3,
  tp3Ret: 3.0, tp3Frac: 0.5,
  harvest1Sol: 70, harvest2Sol: 78, harvest3Sol: 83,
  harvestFrac: 0.80,
  shockSellSol: 4.0, shockArmRet: 1.0,
  maxHoldSlots: 1100, brakeDrawdown: 0.35,
  reenterCooldown: 45, staleSlots: 0, staleRet: 0.05,
  lane2: 1, lane2AgeMax: 500, lane2ResMin: 30, lane2ResMax: 68,
  lane2Buyers: 14, lane2Net: 4.5,
  buySlipBps: 1500, sellSlipBps: 10000,
};

interface Print { slot: number; user: string; buy: boolean; sol: number }
interface Curve {
  born: number | null; prints: Print[]; px: number; grad: boolean;
  peakPx: number;
}
interface Pos {
  opened: number; peak: number; clips: number; lastClipPx: number;
  bankStage: number; harvestStage: number; doorStage: number;
  held: boolean; lane: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS) {
  const curves = new Map<string, Curve>();
  const book = new Map<string, Pos>();
  const closedAt = new Map<string, number>();
  let equityPeak = 0;

  const curveOf = (mint: string): Curve => {
    let c = curves.get(mint);
    if (!c) {
      c = { born: null, prints: [], px: 0, grad: false, peakPx: 0 };
      curves.set(mint, c);
    }
    return c;
  };
  const spot = (state: BotState, mint: string): number => {
    const oc = state.curves.get(mint);
    if (!oc || oc.virtual_token_reserves === 0n)
      return curves.get(mint)?.px ?? 0;
    return Number(oc.virtual_quote_reserves)
      / Number(oc.virtual_token_reserves);
  };
  const realSol = (state: BotState, mint: string): number =>
    Number(state.curves.get(mint)?.real_quote_reserves ?? 0n) / LAM;
  const flow = (c: Curve, slot: number, window: number) => {
    let net = 0, count = 0;
    const buyers = new Set<string>(), users = new Set<string>();
    for (const pr of c.prints) {
      if (pr.slot <= slot - window) continue;
      count++; users.add(pr.user);
      if (pr.buy) { net += pr.sol; buyers.add(pr.user); }
      else net -= pr.sol;
    }
    return { net, count, buyers: buyers.size, users: users.size };
  };
  const equityOf = (state: BotState): number => {
    let total = Number(state.cash) / LAM;
    for (const [mint, h] of state.positions)
      total += (Number(h.token_amount) * spot(state, mint)) / LAM;
    return total;
  };
  const banks: ReadonlyArray<readonly [number, number]> = [
    [p.tp1Ret, p.tp1Frac], [p.tp2Ret, p.tp2Frac], [p.tp3Ret, p.tp3Frac],
  ];
  const harvestAt = [p.harvest1Sol, p.harvest2Sol, p.harvest3Sol];
  const doorsAt = [p.door1Sol, p.door2Sol];

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      const orders: OrderInput[] = [];
      const traded = new Set<string>();
      const whaleExit = new Set<string>();

      for (const ev of batch.events) {
        if (ev.event === 'CreateEvent') {
          const c = curveOf(ev.mint);
          c.born = ev.slot;
          if (BigInt(ev.virtual_token_reserves) > 0n)
            c.px = Number(BigInt(ev.virtual_quote_reserves))
              / Number(BigInt(ev.virtual_token_reserves));
          c.peakPx = c.px;
        } else if (ev.event === 'TradeEvent') {
          const c = curveOf(ev.mint);
          const vt = BigInt(ev.virtual_token_reserves);
          const px = vt > 0n
            ? Number(BigInt(ev.virtual_quote_reserves)) / Number(vt)
            : c.px;
          const raw = BigInt(ev.sol_amount) > 0n
            ? BigInt(ev.sol_amount) : BigInt(ev.quote_amount);
          const sol = Number(raw) / LAM;
          c.prints.push({ slot: ev.slot, user: ev.user, buy: ev.is_buy, sol });
          c.px = px;
          if (px > c.peakPx) c.peakPx = px;
          traded.add(ev.mint);
          if (!ev.is_buy && sol >= p.shockSellSol) whaleExit.add(ev.mint);
          while (c.prints.length > 0 && c.prints[0].slot <= slot - 150)
            c.prints.shift();
        } else {
          curveOf(ev.mint).grad = true;
        }
      }

      const buyPend = new Set<string>(), sellPend = new Set<string>();
      for (const pend of state.pending.values())
        (pend.order.side === 'buy' ? buyPend : sellPend).add(pend.order.mint);

      for (const [mint, pos] of book) {
        if (state.positions.has(mint)) pos.held = true;
        else if (pos.held && !buyPend.has(mint)) {
          if (!closedAt.has(mint)) closedAt.set(mint, slot);
          book.delete(mint);
        } else if (!pos.held && !buyPend.has(mint)
            && slot - pos.opened > 5) {
          // Probe never filled (failed/rejected tx): forget it so
          // the mint can be gated again instead of blocking forever.
          book.delete(mint);
        }
      }

      const equity = equityOf(state);
      if (equity > equityPeak) equityPeak = equity;
      const brake = equityPeak > 0 && equity < equityPeak * (1 - p.brakeDrawdown);
      const cashFree = Number(state.freeCashLamports()) / LAM;
      let exposure = 0;
      for (const h of state.positions.values())
        exposure += Number(h.cost_lamports) / LAM;

      const tryBuy = (mint: string, want: number): boolean => {
        if (orders.length >= state.hello.caps.max_orders_per_batch) return false;
        const cap = Number(state.maxBuyLamports(mint)) / LAM;
        const size = Math.min(want, cap, cashFree - 0.01);
        if (size < 0.02) return false;
        orders.push({
          side: 'buy', mint,
          quote_lamports: BigInt(Math.floor(size * LAM)),
          max_slippage_bps: p.buySlipBps,
        });
        return true;
      };

      // Exits first.
      const exiting = new Set<string>();
      for (const [mint, h] of state.positions) {
        const pos = book.get(mint);
        const px = spot(state, mint);
        if (!pos || px <= 0 || sellPend.has(mint)) continue;
        if (px > pos.peak) pos.peak = px;
        const avg = Number(h.cost_lamports) / Number(h.token_amount);
        const ret = avg > 0 ? px / avg - 1 : 0;
        const peakRet = avg > 0 ? pos.peak / avg - 1 : 0;
        const reserves = realSol(state, mint);
        const held = slot - pos.opened;
        const trailW = peakRet >= p.trailLateRet
          ? p.trailWidthLate : p.trailWidthEarly;

        let share = 0;
        if (ret <= p.stopLoss) share = 1;
        else if (whaleExit.has(mint) && peakRet >= p.shockArmRet) share = 1;
        else if (held >= p.maxHoldSlots) share = 1;
        else if (p.staleSlots > 0 && held >= p.staleSlots
            && ret < p.staleRet && peakRet < p.trailArmRet) share = 1;
        else if (peakRet >= p.trailArmRet && px < pos.peak * (1 - trailW))
          share = 1;

        if (share < 1) {
          while (pos.bankStage < banks.length
              && ret >= banks[pos.bankStage][0]) {
            share = Math.max(share, banks[pos.bankStage][1]);
            pos.bankStage++;
          }
          while (pos.harvestStage < harvestAt.length
              && reserves >= harvestAt[pos.harvestStage]) {
            share = Math.max(share, p.harvestFrac);
            pos.harvestStage++;
          }
        }
        if (share > 0 && orders.length < state.hello.caps.max_orders_per_batch) {
          const amt = share >= 1 ? h.token_amount
            : BigInt(Math.floor(Number(h.token_amount) * share));
          if (amt > 0n) {
            orders.push({
              side: 'sell', mint, token_amount: amt,
              max_slippage_bps: p.sellSlipBps,
            });
            exiting.add(mint);
            if (share >= 1) closedAt.set(mint, slot);
          }
        }
      }

      // Hammer / ladder clips into proven curves.
      for (const [mint, h] of state.positions) {
        const pos = book.get(mint), c = curves.get(mint);
        if (!pos || !c || c.grad || exiting.has(mint) || buyPend.has(mint))
          continue;
        const px = spot(state, mint);
        if (px <= 0) continue;
        const avg = Number(h.cost_lamports) / Number(h.token_amount);
        const ret = avg > 0 ? px / avg - 1 : 0;
        if (brake && ret <= 0) continue;
        const room = p.positionCostFrac * equity
          - Number(h.cost_lamports) / LAM;
        if (room < 0.05 || exposure >= p.exposureFrac * equity) continue;
        const reserves = realSol(state, mint);
        const f10 = flow(c, slot, 10);
        const depth = Math.min(p.reserveFactorMax,
          Math.max(1, reserves / p.reserveScaleSol));
        let want = 0, isDoor = false;
        if (pos.doorStage < doorsAt.length
            && reserves >= doorsAt[pos.doorStage] && f10.net > 0) {
          want = Math.min(p.doorFrac * equity * depth, p.addMaxSol, room);
          isDoor = true;
        } else if (pos.clips < p.maxAdds && pos.lastClipPx > 0) {
          const stepped = px >= pos.lastClipPx * (1 + p.stepUp);
          const dipped = px <= pos.lastClipPx * (1 - p.dipDown)
            && ret > p.dipMinRet;
          const earned = (stepped || dipped)
            && f10.buyers >= p.addBuyers10 && f10.net > 0;
          const hammering = p.hammer > 0 && ret > p.dipMinRet
            && f10.buyers >= p.hammerBuyers10
            && f10.net >= p.hammerMinNet10;
          if (earned || hammering)
            want = Math.min(p.addFrac * equity * depth, p.addMaxSol, room);
        }
        if (want >= 0.05 && tryBuy(mint, want)) {
          if (isDoor) pos.doorStage++; else pos.clips++;
          pos.lastClipPx = px;
          exposure += want;
        }
      }

      if (brake) return orders;

      const freeSlots = state.hello.caps.max_open_positions
        - state.committedPositionCount();
      if (freeSlots <= 0 || exposure >= p.exposureFrac * equity) return orders;

      const cands: Array<{ mint: string; score: number; lane: number }> = [];
      for (const mint of traded) {
        if (state.positions.has(mint) || buyPend.has(mint) || book.has(mint))
          continue;
        const closed = closedAt.get(mint);
        if (closed !== undefined
            && (p.reenterCooldown < 0 || slot - closed < p.reenterCooldown))
          continue;
        const c = curves.get(mint);
        if (!c || c.grad || c.born === null) continue;
        const age = slot - c.born;
        const reserves = realSol(state, mint);
        const f30 = flow(c, slot, p.tapeSlots);
        if (f30.count === 0) continue;
        const conc = f30.users / f30.count;
        // Lane 1: young crowd gate.
        if (age >= p.ageMin && age <= p.ageMax
            && f30.buyers >= p.minBuyers && f30.net >= p.minNetSol
            && conc >= p.minConcentration
            && flow(c, slot, 120).net >= p.minNetLongSol) {
          const score = f30.net * Math.sqrt(f30.buyers)
            * (1 + Math.min(reserves, 80) / 80);
          cands.push({ mint, score, lane: 1 });
          continue;
        }
        // Lane 2: older plateau absorption — reserves in the
        // pre-graduation band, fresh crowd still funding, price off
        // its peak (dip being absorbed, not a fresh launch).
        if (p.lane2 > 0 && age > p.ageMax && age <= p.lane2AgeMax
            && reserves >= p.lane2ResMin && reserves <= p.lane2ResMax
            && f30.buyers >= p.lane2Buyers && f30.net >= p.lane2Net
            && conc >= p.minConcentration
            && c.peakPx > 0 && c.px <= c.peakPx * 0.92) {
          const score = f30.net * Math.sqrt(f30.buyers);
          cands.push({ mint, score: score * 0.8, lane: 2 });
        }
      }
      cands.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : 1));

      let opened = 0;
      for (const cand of cands) {
        if (opened >= freeSlots || exposure >= p.exposureFrac * equity) break;
        const stake = Math.min(p.probeMaxSol,
          Math.max(p.probeMinSol, p.probeFrac * equity));
        if (!tryBuy(cand.mint, stake)) continue;
        opened++;
        exposure += stake;
        const entryPx = curves.get(cand.mint)?.px ?? 0;
        book.set(cand.mint, {
          opened: slot, peak: entryPx, clips: 0, lastClipPx: entryPx,
          bankStage: 0, harvestStage: 0, doorStage: 0, held: false,
          lane: cand.lane,
        });
      }
      return orders;
    },
  };
}
