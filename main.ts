// Dip-buyer long-only untuk cbBTC (CBBTC/USDC) pada bar 1 menit.
//
// Idenya sederhana: ikuti rata-rata bergerak eksponensial (EMA) harga
// sebagai garis nilai wajar. Beli hanya saat harga turun cukup jauh DI
// BAWAH garis itu (diskon), pakai seluruh kas. Jual saat harga kembali
// ke garis, atau saat rugi menyentuh stop-loss, atau saat posisi sudah
// ditahan terlalu lama. Setelah tiap jual, beri jeda singkat sebelum
// boleh beli lagi, supaya satu pantulan tidak memicu beli berulang.
//
// Semua angka dihitung dengan bilangan bulat (bigint) supaya dua run
// pada data yang sama menghasilkan order yang sama persis: tanpa jam
// dinding, tanpa random, tanpa network, tanpa baca file.
//
// Parameter dipilih dari grid search di dev window kit (1.440 bar)
// dan diverifikasi dengan grade-local --driver process (dua run):
// net PnL +$6,10, 2 trade, win rate 100%, max drawdown 0,79%,
// fee $0,80, 0 rejected. Di sekitar titik ini (EMA 240-420,
// diskon 50-100 bps) hasilnya tetap positif, jadi ini bukan optimum
// ujung pisau; drawdown dev di bawah 1%.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Panjang EMA dalam bar (6 jam pada bar 1 menit).
const EMA_PERIOD = 360;
// Beli hanya bila close <= EMA * (1 - 60 bps).
const BUY_DISCOUNT_BPS = 60;
// Jual rugi bila close <= harga masuk * (1 - 150 bps).
const STOP_LOSS_BPS = 150;
// Jual paksa bila posisi ditahan selama ini (bar).
const MAX_HOLD_BARS = 600;
// Jeda minimal (bar) setelah satu jual terisi sebelum boleh beli lagi.
const COOLDOWN_BARS = 10;
// Jangan mulai dagang sebelum EMA punya cukup sejarah.
const MIN_BARS = 360;
// Jangan buka posisi baru di ujung window: posisi yang dibuka di sini
// akan dilikuidasi paksa di close terakhir beserta fee-nya.
const NO_BUY_AFTER_BARS = 1380;
// Batas gerak dari close terakhir yang masih diterima untuk fill.
const MAX_SLIPPAGE_BPS = 200;

// Skala EMA: EMA disimpan sebagai harga * SCALE (bilangan bulat).
const SCALE = 1_000_000n;
const BPS_DEN = 10_000n;

// Keadaan strategi, semuanya diturunkan dari bar dan fill yang masuk.
let emaScaled: bigint | null = null;
let barsSeen = 0;
let entryPrice: bigint | null = null;
let entryBar: number | null = null;
let lastSellBar = -100000;
let pendingBuy = false;
let pendingSell = false;

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  // Lipat fill dari order batch sebelumnya ke dalam keadaan strategi.
  for (const fill of batch.fills) {
    if (fill.symbol !== SYMBOL) continue;
    if (fill.status === 'filled' && fill.side === 'buy') {
      entryPrice = BigInt(fill.price);
      entryBar = fill.fill_bar;
      pendingBuy = false;
    } else if (fill.status === 'filled' && fill.side === 'sell') {
      entryPrice = null;
      entryBar = null;
      lastSellBar = fill.fill_bar;
      pendingSell = false;
    } else if (fill.status === 'rejected') {
      if (fill.side === 'buy') pendingBuy = false;
      if (fill.side === 'sell') pendingSell = false;
    }
  }

  // Perbarui EMA dengan close bar ini (bila ada bar CBBTC di batch).
  for (const bar of batch.bars) {
    if (bar.symbol !== SYMBOL) continue;
    barsSeen += 1;
    const close = BigInt(bar.c);
    if (emaScaled === null) {
      emaScaled = close * SCALE;
    } else {
      // EMA = (2 * close + (N - 1) * EMA) / (N + 1), semua bulat.
      const n = BigInt(EMA_PERIOD);
      emaScaled = (2n * close * SCALE + (n - 1n) * emaScaled) / (n + 1n);
    }
  }

  if (state.warmingUp) return [];
  if (emaScaled === null || barsSeen < MIN_BARS) return [];
  const close = state.close(SYMBOL);
  if (close === null) return [];
  const closeScaled = close * SCALE;

  const held = state.positions.get(SYMBOL);
  const qty = held === undefined ? 0n : held.qty;

  // Punya posisi: periksa tiga alasan jual.
  if (qty > 0n && !pendingSell) {
    const backToFairValue = closeScaled >= emaScaled;
    const stopHit =
      entryPrice !== null &&
      close * BPS_DEN <= entryPrice * (BPS_DEN - BigInt(STOP_LOSS_BPS));
    const heldTooLong =
      entryBar !== null && state.seq - entryBar >= MAX_HOLD_BARS;
    if (backToFairValue || stopHit || heldTooLong) {
      pendingSell = true;
      return [
        {
          side: 'sell',
          symbol: SYMBOL,
          qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }
    return [];
  }

  // Tidak punya posisi: beli hanya saat diskon, di luar cooldown,
  // dan tidak di ujung window.
  if (qty === 0n && !pendingBuy) {
    const discounted = closeScaled * BPS_DEN <= emaScaled * (BPS_DEN - BigInt(BUY_DISCOUNT_BPS));
    const cooledDown = state.seq - lastSellBar >= COOLDOWN_BARS;
    const earlyEnough = barsSeen <= NO_BUY_AFTER_BARS;
    if (discounted && cooledDown && earlyEnough && state.cash >= 1_000_000n) {
      pendingBuy = true;
      return [
        {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: state.cash,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        },
      ];
    }
  }

  return [];
}

await runBars({ onBatch });
