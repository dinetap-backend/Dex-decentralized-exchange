"use client";
import { CandlestickSeries, ColorType, createChart, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { type Candle, useCandles } from "@/lib/hooks";
import { displayPrice, type Pair } from "@/lib/pair";

const INTERVALS = ["5m", "1h", "1d"];

export function PriceChart({ pool, pair }: { pool: string; pair: Pair }) {
  const [interval, setInterval] = useState("5m");
  const candles = useCandles(pool, interval);
  return (
    <section className="panel p-4" aria-label="Price history">
      <div className="mb-3 flex items-center gap-1">
        <h2 className="mr-auto font-medium">{pair.base.symbol} price in {pair.quote.symbol}</h2>
        {INTERVALS.map((i) => (
          <button key={i} aria-pressed={i === interval} onClick={() => setInterval(i)}
            className={`min-h-9 rounded-lg px-3 text-sm ${i === interval ? "bg-soft font-medium" : "text-muted"}`}>{i}</button>
        ))}
      </div>
      {candles.data?.length ? <Chart candles={candles.data} pair={pair} />
        : <p className="grid h-72 place-items-center text-muted">
            {candles.isPending ? "Loading prices…" : candles.isError ? "Price history is unavailable right now." : "No trades yet."}
          </p>}
    </section>
  );
}

function Chart({ candles, pair }: { candles: Candle[]; pair: Pair }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(`--color-${name}`).trim();
    const chart = createChart(box.current!, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: color("muted") },
      grid: { vertLines: { visible: false }, horzLines: { color: color("line") } },
      timeScale: { timeVisible: true, borderColor: color("line") },
      rightPriceScale: { borderColor: color("line") },
    });
    const small = displayPrice(candles.at(-1)!.close, pair) < 1;
    const series = chart.addSeries(CandlestickSeries, {
      upColor: color("up"), wickUpColor: color("up"), downColor: color("down"), wickDownColor: color("down"), borderVisible: false,
      priceFormat: { type: "price", precision: small ? 6 : 2, minMove: small ? 0.000001 : 0.01 },
    });
    series.setData(candles.map((c) => {
      const [open, high, low, close] = [c.open, c.high, c.low, c.close].map((p) => displayPrice(p, pair)) as [number, number, number, number];
      // Inverting a price swaps its high and low.
      return { time: c.time as UTCTimestamp, open, close, high: Math.max(high, low), low: Math.min(high, low) };
    }));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [candles, pair]);
  return <div ref={box} className="h-72" />;
}
