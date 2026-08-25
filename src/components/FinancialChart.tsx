import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  createChart,
  ColorType,
  CrosshairMode,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  IPriceLine,
} from 'lightweight-charts';
import { CandleData, TechnicalIndicators, Timeframe } from '../types';
import { timeframeSeconds } from '../lib/timeframe';
import { formatTickTime, formatFullTime } from '../lib/timeFormat';
import { BarChart3, MoreHorizontal } from 'lucide-react';

interface FinancialChartProps {
  candles?: CandleData[];
  symbol: string;
  currency: string;
  timeframe: string;
  indicators?: TechnicalIndicators;
  /**
   * Identity of the dataset that produced `candles` (symbol|timeframe from the
   * RESPONSE, not from UI selection). Full reload happens only when this key
   * changes, preventing half-switched states while a fetch is in flight.
   */
  datasetKey?: string;
  /**
   * Bumped by the parent on every wholesale dataset commit (cache-seed, HTTP
   * refresh, gateway baseline). When it changes with the SAME datasetKey (e.g.
   * stale cache painted first, then fresh candles for the same symbol|tf),
   * the series must be FULLY re-set — treating it as a live tick and calling
   * update() wrecks the chart during rapid timeframe switching.
   */
  dataEpoch?: number;
  /** Pemicu penggantian timeframe dari header chart */
  onSelectTimeframe?: (tf: Timeframe) => void;
  /** Perubahan harga 24 jam (dari asset_info) agar konsisten dgn kartu kiri */
  change24h?: number;
  changePct24h?: number;
  /** Nama aset & market untuk badge header (mis. "Gold Spot (XAU/USD)", "COMMODITY") */
  name?: string;
  market?: string;
  /** Indikator sedang memuat dataset (ganti TF / simbol baru) — overlay spinner */
  loading?: boolean;
}

const CHART_TIMEFRAMES: { label: string; value: Timeframe }[] = [
  { label: '1m', value: '1m' },
  { label: '5m', value: '5m' },
  { label: '15m', value: '15m' },
  { label: '1h', value: '1h' },
  { label: '4h', value: '4h' },
  { label: '1D', value: '1D' },
];

export const FinancialChart: React.FC<FinancialChartProps> = ({
  candles = [],
  symbol,
  currency,
  timeframe,
  datasetKey,
  dataEpoch = 0,
  onSelectTimeframe,
  change24h,
  changePct24h,
  name,
  market,
  indicators,
  loading = false,
}) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const lineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  // Track dataset identity changes to only fitContent on symbol/timeframe switch
  const prevDatasetKeyRef = useRef<string>('');
  // Newest timestamp currently applied to the chart. Live ticks must never
  // move the series backwards, otherwise lightweight-charts throws
  // "Cannot update oldest data".
  const lastAppliedTimeRef = useRef<number | null>(null);
  // Epoch of the last wholesale commit seen by the chart effect
  const prevEpochRef = useRef<number>(-1);
  // Live timeframe mirror for chart formatters (init effect runs once, so it
  // must read the CURRENT timeframe through a ref instead of a stale closure)
  const timeframeRef = useRef(timeframe);
  useEffect(() => {
    timeframeRef.current = timeframe;
  }, [timeframe]);

  // ── Unified price badge: live price on top, next-candle countdown below ──
  // Replaces lightweight-charts' native last-value label (disabled above).
  const lastBarInfoRef = useRef<{ time: number; close: number } | null>(null);
  // ── Garis Support / Resistance (indikator area) ──
  const srPriceLinesRef = useRef<IPriceLine[]>([]);
  const [showSr, setShowSr] = useState<boolean>(true);
  const [priceBadge, setPriceBadge] = useState<{
    priceText: string;
    timeText: string;
    top: number;
    right: number;
  } | null>(null);

  const updatePriceBadge = useCallback(() => {
    const info = lastBarInfoRef.current;
    const series = candleSeriesRef.current;
    const chart = chartRef.current;
    const container = chartContainerRef.current;
    if (!info || !series || !chart || !container || container.clientHeight === 0) {
      return;
    }

    // Countdown until the current bar closes and the next one opens
    const stepSec = timeframeSeconds(timeframeRef.current);
    const remainMs = Math.max(0, (Number(info.time) + stepSec) * 1000 - Date.now());
    const totalSec = Math.floor(remainMs / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const timeText =
      h > 0
        ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
        : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

    try {
      const coord = series.priceToCoordinate(info.close);
      if (typeof coord !== 'number') return;

      const scaleW = chart.priceScale('right').width();
      const chipH = 40; // two-line badge
      // Center the badge vertically ON the price line
      let top = coord - chipH / 2;
      top = Math.min(Math.max(top, 6), Math.max(container.clientHeight - chipH - 6, 6));
      const right = Math.max(4, scaleW - 66);

      setPriceBadge((prev) =>
        prev &&
        prev.timeText === timeText &&
        prev.top === top &&
        prev.right === right ? prev : { priceText: formatPrice(info.close), timeText, top, right }
      );
    } catch {}
  }, [currency]);

  // Harga header market yang kelap-kelip hijau/merah saat bergerak naik/turun
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const prevHeaderPriceRef = useRef<number | null>(null);
  const [showEma20, setShowEma20] = useState<boolean>(true);
  const [showEma50, setShowEma50] = useState<boolean>(true);
  const [showEma200, setShowEma200] = useState<boolean>(false);
  // Menu ⋮ untuk layar sempit (kontrol disembunyikan agar tidak bertumpuk)
  const [chartMenuOpen, setChartMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    const last = candles.length > 0 ? Number(candles[candles.length - 1].close) : null;
    if (last === null || !Number.isFinite(last)) return;
    const prev = prevHeaderPriceRef.current;
    prevHeaderPriceRef.current = last;
    if (prev !== null && last !== prev) {
      setPriceFlash(last > prev ? 'up' : 'down');
      const t = setTimeout(() => setPriceFlash(null), 800);
      return () => clearTimeout(t);
    }
  }, [candles]);
  const [hoveredCandle, setHoveredCandle] = useState<CandleData | null>(null);

  // Helper to ensure clean, deduplicated, sorted candles
  const getProcessedCandles = (rawList: CandleData[]): CandleData[] => {
    let list = rawList;

    // Synthesize fallback candles if empty so chart is never blank
    if (!list || list.length === 0) {
      const now = Math.floor(Date.now() / 1000);
      const step =
        timeframe === '1m'
          ? 60
          : timeframe === '5m'
          ? 300
          : timeframe === '15m'
          ? 900
          : timeframe === '1h'
          ? 3600
          : timeframe === '4h'
          ? 14400
          : 86400;
      let base = 4645;
      if (symbol.includes('NVDA')) base = 128;
      if (symbol.includes('BTC')) base = 64000;
      if (symbol.includes('BBCA')) base = 10000;

      list = Array.from({ length: 30 }).map((_, i) => {
        const offset = 30 - i;
        const t = now - offset * step;
        const c = base * (1 + Math.sin(i * 0.5) * 0.01);
        const o = c * (1 + Math.cos(i * 0.3) * 0.005);
        const h = Math.max(o, c) * 1.005;
        const l = Math.min(o, c) * 0.995;
        return {
          time: t,
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: Math.floor(Math.random() * 1000000 + 100000),
        };
      });
    }

    const seen = new Set<number>();
    const clean: CandleData[] = [];

    for (const c of list) {
      const t = typeof c.time === 'number' ? Math.floor(c.time) : Math.floor(new Date(c.time).getTime() / 1000);
      if (!isNaN(t) && !seen.has(t)) {
        seen.add(t);
        clean.push({
          time: t,
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          volume: c.volume || 0,
        });
      }
    }

    clean.sort((a, b) => Number(a.time) - Number(b.time));
    return clean;
  };

  // Helper to calculate EMA arrays from candles
  const calculateEmaSeries = (data: CandleData[], period: number) => {
    if (!data || data.length === 0) return [];
    const k = 2 / (period + 1);
    const result: { time: any; value: number }[] = [];

    const initialSlice = data.slice(0, Math.min(period, data.length));
    let ema = initialSlice.reduce((sum, c) => sum + c.close, 0) / initialSlice.length;
    result.push({ time: data[0].time, value: Number(ema.toFixed(2)) });

    for (let i = 1; i < data.length; i++) {
      ema = data[i].close * k + ema * (1 - k);
      result.push({ time: data[i].time, value: Number(ema.toFixed(2)) });
    }
    return result;
  };

  // Gambar ulang garis Support / Resistance dari indikator server (area S1/S2/R1/R2)
  const syncSrLines = useCallback(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    for (const line of srPriceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {}
    }
    srPriceLinesRef.current = [];
    if (!showSr) return;
    const sr = indicators?.support_resistance;
    if (!sr) return;
    const levels: Array<{ price: number; color: string; title: string }> = [
      { price: sr.support_2, color: 'rgba(16, 185, 129, 0.45)', title: 'S2' },
      { price: sr.support_1, color: 'rgba(16, 185, 129, 0.85)', title: 'S1' },
      { price: sr.resistance_1, color: 'rgba(239, 68, 68, 0.85)', title: 'R1' },
      { price: sr.resistance_2, color: 'rgba(239, 68, 68, 0.45)', title: 'R2' },
    ];
    for (const lv of levels) {
      if (!Number.isFinite(lv.price) || lv.price <= 0) continue;
      try {
        const line = series.createPriceLine({
          price: lv.price,
          color: lv.color,
          lineWidth: 1,
          lineStyle: 2, // dashed — area support/resistance
          axisLabelVisible: true,
          title: lv.title,
        });
        srPriceLinesRef.current.push(line);
      } catch {}
    }
  }, [indicators, showSr]);

  // Initialize Chart on Mount
  useEffect(() => {
    if (!chartContainerRef.current) return;

    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    const container = chartContainerRef.current;
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
    const initialHeight = isDesktop ? 400 : 300;

    const chart = createChart(container, {
      width: container.clientWidth || 500,
      height: initialHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#151A23' },
        textColor: '#94A3B8',
        fontSize: 11,
        fontFamily: 'JetBrains Mono, monospace',
      },
      // Render axis/crosshair times in the BROWSER-LOCAL timezone (raw data
      // stays epoch UTC — conversion happens only here at render time)
      localization: {
        timeFormatter: (time: any) => {
          const sec = Number(time);
          return Number.isFinite(sec) ? formatFullTime(sec) : '';
        },
      },
      grid: {
        vertLines: { color: 'rgba(38, 47, 63, 0.4)' },
        horzLines: { color: 'rgba(38, 47, 63, 0.4)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#3B82F6',
          width: 1,
          style: 3,
          labelBackgroundColor: '#1E293B',
        },
        horzLine: {
          color: '#3B82F6',
          width: 1,
          style: 3,
          labelBackgroundColor: '#1E293B',
        },
      },
      rightPriceScale: {
        borderColor: '#262F3F',
        scaleMargins: {
          top: 0.1,
          bottom: 0.25,
        },
        autoScale: true,
      },
      timeScale: {
        borderColor: '#262F3F',
        timeVisible: true,
        secondsVisible: false,
        // Axis ticks in browser-local time: HH:mm intraday, dd MMM for 1D
        tickMarkFormatter: (time: any) => {
          const sec = Number(time);
          if (!Number.isFinite(sec)) return '';
          return formatTickTime(sec, timeframeRef.current === '1D');
        },
        shiftVisibleRangeOnNewBar: false, // Never disrupt manual zoom or pan on new ticks
        rightOffset: 6,
        barSpacing: 8,
        minBarSpacing: 1.5,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    chartRef.current = chart;

    // 1. Volume Series
    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: '#3B82F6',
      priceFormat: {
        type: 'volume',
      },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.8,
        bottom: 0,
      },
    });
    volumeSeriesRef.current = volumeSeries;

    // 2. Candlestick Series — native last-value label disabled; a unified
    // custom badge (price + next-bar countdown) replaces it on the price scale.
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#EF4444',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#EF4444',
      lastValueVisible: false,
      priceLineVisible: true,
      priceLineWidth: 1,
      priceLineStyle: 2, // Dashed price line
      priceLineColor: '#3B82F6',
    });
    candleSeriesRef.current = candleSeries;

    // 3. Line Series
    const lineSeries = chart.addSeries(LineSeries, {
      color: '#3B82F6',
      lineWidth: 2,
      lastValueVisible: false,
      priceLineVisible: true,
      visible: false,
    });
    lineSeriesRef.current = lineSeries;

    // 4. EMA 20 (Cyan)
    const ema20Series = chart.addSeries(LineSeries, {
      color: '#06B6D4',
      lineWidth: 1,
      title: 'EMA 20',
      lastValueVisible: false,
      priceLineVisible: false,
      visible: showEma20,
    });
    ema20SeriesRef.current = ema20Series;

    // 5. EMA 50 (Amber)
    const ema50Series = chart.addSeries(LineSeries, {
      color: '#F59E0B',
      lineWidth: 1,
      title: 'EMA 50',
      lastValueVisible: false,
      priceLineVisible: false,
      visible: showEma50,
    });
    ema50SeriesRef.current = ema50Series;

    // 6. EMA 200 (Purple)
    const ema200Series = chart.addSeries(LineSeries, {
      color: '#8B5CF6',
      lineWidth: 2,
      title: 'EMA 200',
      lastValueVisible: false,
      priceLineVisible: false,
      visible: showEma200,
    });
    ema200SeriesRef.current = ema200Series;

    // Crosshair move handler
    chart.subscribeCrosshairMove((param) => {
      if (param.time && param.seriesData && candleSeriesRef.current) {
        const data = param.seriesData.get(candleSeriesRef.current) as any;
        if (data) {
          setHoveredCandle({
            time: param.time as any,
            open: data.open,
            high: data.high,
            low: data.low,
            close: data.close,
          });
        }
      } else {
        setHoveredCandle(null);
      }
    });

    // Resize observer for responsive layout
    const resizeObserver = new ResizeObserver((entries) => {
      if (entries.length > 0 && chartRef.current) {
        const { width } = entries[0].contentRect;
        if (width > 0) {
          chartRef.current.applyOptions({ width });
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, []);

  // Price badge ticker: refresh price anchor + countdown twice a second
  useEffect(() => {
    updatePriceBadge();
    const id = setInterval(updatePriceBadge, 500);
    return () => clearInterval(id);
  }, [updatePriceBadge, candles, timeframe]);

  useEffect(() => {
    if (ema20SeriesRef.current) ema20SeriesRef.current.applyOptions({ visible: showEma20 });
    if (ema50SeriesRef.current) ema50SeriesRef.current.applyOptions({ visible: showEma50 });
    if (ema200SeriesRef.current) ema200SeriesRef.current.applyOptions({ visible: showEma200 });
  }, [showEma20, showEma50, showEma200]);

  // Resync garis Support/Resistance saat toggle on/off atau indikator baru
  useEffect(() => {
    syncSrLines();
  }, [syncSrLines]);

  // Update chart data: Full dataset load on symbol/timeframe switch; incremental update on live ticks
  useEffect(() => {
    if (!chartRef.current || !candleSeriesRef.current) return;

    const processed = getProcessedCandles(candles);
    if (processed.length === 0) return;

    // Mirror the newest candle for the countdown chip
    const lastBar = processed[processed.length - 1];
    lastBarInfoRef.current = { time: Number(lastBar.time), close: Number(lastBar.close) };

    const formattedCandles = processed.map((c) => ({
      time: c.time as any,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    }));

    const formattedVolume = processed.map((c) => ({
      time: c.time as any,
      value: c.volume || 0,
      color: c.close >= c.open ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)',
    }));

    const formattedLine = processed.map((c) => ({
      time: c.time as any,
      value: c.close,
    }));

    // Dataset identity comes from the response (symbol|timeframe), so the chart
    // only performs a full switch when genuinely different data has arrived.
    const dsKey = datasetKey ?? `${symbol}|${timeframe}`;
    const isFirstLoad = prevDatasetKeyRef.current === '';
    const isDatasetChanged = !isFirstLoad && prevDatasetKeyRef.current !== dsKey;
    // A wholesale commit with the SAME key (stale cache painted first, then a
    // fresh fetch for the identical symbol|tf) must also resync fully — the
    // incoming candles are a brand-new series, NOT a live-tick mutation.
    const isNewCommit = prevEpochRef.current !== dataEpoch;

    // Full (re)sync of every series. Used on symbol/timeframe switch AND as a
    // recovery path when incoming data would move time backwards.
    const applyFullDataset = () => {
      if (!candleSeriesRef.current) return;
      candleSeriesRef.current.setData(formattedCandles);
      if (lineSeriesRef.current) lineSeriesRef.current.setData(formattedLine);
      if (volumeSeriesRef.current) volumeSeriesRef.current.setData(formattedVolume);

      if (ema20SeriesRef.current) ema20SeriesRef.current.setData(calculateEmaSeries(processed, 20));
      if (ema50SeriesRef.current) ema50SeriesRef.current.setData(calculateEmaSeries(processed, 50));
      if (ema200SeriesRef.current)
        ema200SeriesRef.current.setData(calculateEmaSeries(processed, Math.min(200, processed.length)));

      lastAppliedTimeRef.current = Number(formattedCandles[formattedCandles.length - 1].time) || null;
    };

    if (isFirstLoad || isDatasetChanged) {
      // 1. Initial Load / Symbol / Timeframe Switch: Load complete history and fit view
      applyFullDataset();
      syncSrLines();

      prevDatasetKeyRef.current = dsKey;
      prevEpochRef.current = dataEpoch;

      // Fit content only when changing asset or timeframe
      setTimeout(() => {
        if (chartRef.current) {
          chartRef.current.timeScale().fitContent();
        }
      }, 50);
    } else if (isNewCommit) {
      // 2. Same symbol|timeframe but a WHOLESALE dataset arrived (cache-seed →
      // fresh fetch, watchdog refresh, gateway baseline). Re-set the full
      // series WITHOUT fitContent so user zoom/pan is preserved. Never route
      // this through update() — that is what wrecked the chart when the user
      // switched timeframes rapidly.
      try {
        applyFullDataset();
        syncSrLines();
        prevDatasetKeyRef.current = dsKey;
        prevEpochRef.current = dataEpoch;
      } catch {}
    } else {
      // 3. Real-Time Live Tick: Update ONLY the active running candle per millisecond
      // User's zoom, scroll, and pan are 100% PRESERVED without refreshing or resetting!
      const lastCandle = formattedCandles[formattedCandles.length - 1];
      const newLastTime = Number(lastCandle.time);

      // Data regression guard: a stale snapshot (fallback/mock source, gateway
      // replay, or market-closed resample) can end at an OLDER timestamp than
      // what is already on the chart. Calling update() with an older time makes
      // lightweight-charts throw "Cannot update oldest data", so resync fully instead.
      const stepSec = timeframeSeconds(timeframe);
      const maxForwardStep = Math.round(stepSec * 1.5);
      const isTimeJump =
        lastAppliedTimeRef.current !== null &&
        newLastTime - lastAppliedTimeRef.current > maxForwardStep;

      if (!Number.isFinite(newLastTime) || (lastAppliedTimeRef.current !== null && newLastTime < lastAppliedTimeRef.current) || isTimeJump) {
        try {
          applyFullDataset();
          syncSrLines();
          prevDatasetKeyRef.current = dsKey;
          prevEpochRef.current = dataEpoch;
        } catch {}
        return;
      }

      const lastVol = formattedVolume[formattedVolume.length - 1];
      const lastLn = formattedLine[formattedLine.length - 1];

      try {
        candleSeriesRef.current.update(lastCandle);
        if (lineSeriesRef.current) lineSeriesRef.current.update(lastLn);
        if (volumeSeriesRef.current) volumeSeriesRef.current.update(lastVol);

        // Smooth incremental EMA update
        if (ema20SeriesRef.current && showEma20) {
          const ema20Arr = calculateEmaSeries(processed, 20);
          if (ema20Arr.length > 0) ema20SeriesRef.current.update(ema20Arr[ema20Arr.length - 1]);
        }

        if (ema50SeriesRef.current && showEma50) {
          const ema50Arr = calculateEmaSeries(processed, 50);
          if (ema50Arr.length > 0) ema50SeriesRef.current.update(ema50Arr[ema50Arr.length - 1]);
        }

        if (ema200SeriesRef.current && showEma200) {
          const ema200Arr = calculateEmaSeries(processed, Math.min(200, processed.length));
          if (ema200Arr.length > 0) ema200SeriesRef.current.update(ema200Arr[ema200Arr.length - 1]);
        }
        lastAppliedTimeRef.current = newLastTime;
      } catch {
        // Safety net: any unexpected series inconsistency -> full resync
        try {
          applyFullDataset();
          syncSrLines();
          prevDatasetKeyRef.current = dsKey;
          prevEpochRef.current = dataEpoch;
        } catch {}
      }
    }
  }, [candles, symbol, timeframe, showEma20, showEma50, showEma200, dataEpoch]);

  const formatPrice = (val?: number) => {
    if (typeof val !== 'number') return '-';
    if (currency === 'IDR') return `Rp ${val.toLocaleString('id-ID')}`;
    return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const getMarketBadge = () => {
    switch (market) {
      case 'IDX':
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-blue-500/20 text-blue-400 border border-blue-500/40">IDX SAHAM</span>;
      case 'US':
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/40">US GLOBAL</span>;
      case 'CRYPTO':
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-purple-500/20 text-purple-400 border border-purple-500/40">CRYPTO</span>;
      case 'COMMODITY':
        return <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40">GOLD / KOMODITAS</span>;
      default:
        return market ? (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-500/20 text-slate-300 border border-slate-500/40">{market}</span>
        ) : null;
    }
  };

  const processed = getProcessedCandles(candles);
  const latestCandle = processed.length > 0 ? processed[processed.length - 1] : null;
  const activeCandle = hoveredCandle || latestCandle;

  // Perubahan harga untuk indikator % di header.
  // Prioritas: nilai 24 jam dari asset_info (sama dgn kartu kiri), fallback
  // ke perbandingan per-candle bila data 24 jam tidak tersedia.
  const prevCandle = processed.length > 1 ? processed[processed.length - 2] : null;
  const has24h = typeof changePct24h === 'number' && Number.isFinite(changePct24h);
  const changeAbs = has24h
    ? (change24h ?? 0)
    : latestCandle && prevCandle
      ? Number(latestCandle.close) - Number(prevCandle.close)
      : 0;
  const changePct = has24h
    ? (changePct24h ?? 0)
    : latestCandle && prevCandle && Number(prevCandle.close) > 0
      ? (changeAbs / Number(prevCandle.close)) * 100
      : 0;
  const isChangeUp = changePct >= 0;

  // Render tombol TF (dipakai inline & di dropdown mobile)
  const renderTfButtons = (onPick?: (tf: Timeframe) => void) =>
    CHART_TIMEFRAMES.map((tf) => {
      const isActive = timeframe === tf.value;
      return (
        <button
          key={tf.value}
          onClick={() => onPick?.(tf.value)}
          className={`px-1.5 py-0.5 rounded transition-all font-mono ${
            isActive ? 'bg-trade-accent text-white font-bold shadow-sm' : 'text-slate-400 hover:text-white'
          }`}
        >
          {tf.label}
        </button>
      );
    });

  // Render tombol EMA (dipakai inline & di dropdown mobile)
  const renderEmaButtons = (onPick?: () => void) => (
    <>
      <button
        onClick={() => {
          setShowEma20(!showEma20);
          onPick?.();
        }}
        className={`shrink-0 px-1.5 py-0.5 rounded border transition-all ${
          showEma20
            ? 'bg-cyan-950/60 border-cyan-500/50 text-cyan-300 font-bold'
            : 'bg-trade-surface border-trade-border text-slate-500'
        }`}
      >
        EMA 20
      </button>
      <button
        onClick={() => {
          setShowEma50(!showEma50);
          onPick?.();
        }}
        className={`shrink-0 px-1.5 py-0.5 rounded border transition-all ${
          showEma50
            ? 'bg-amber-950/60 border-amber-500/50 text-amber-300 font-bold'
            : 'bg-trade-surface border-trade-border text-slate-500'
        }`}
      >
        EMA 50
      </button>
      <button
        onClick={() => {
          setShowEma200(!showEma200);
          onPick?.();
        }}
        className={`shrink-0 px-1.5 py-0.5 rounded border transition-all ${
          showEma200
            ? 'bg-purple-950/60 border-purple-500/50 text-purple-300 font-bold'
            : 'bg-trade-surface border-trade-border text-slate-500'
        }`}
      >
        EMA 200
      </button>
      <button
        onClick={() => {
          setShowSr(!showSr);
          onPick?.();
        }}
        className={`shrink-0 px-1.5 py-0.5 rounded border transition-all ${
          showSr
            ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300 font-bold'
            : 'bg-trade-surface border-trade-border text-slate-500'
        }`}
      >
        S/R
      </button>
    </>
  );

  return (
    <div className="bg-trade-card border border-trade-border rounded-2xl p-3.5 shadow-xl font-mono">
      {/* Chart Top Toolbar — 1 baris di desktop, wrap ke baris kedua di mobile */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 pb-2.5 mb-2 border-b border-trade-border">
        {/* Baris 1: identitas aset + harga + % */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0 flex-1">
          <BarChart3 className="w-4 h-4 text-trade-accent shrink-0" />
          {/* Identitas aset: simbol + badge market + nama */}
          <span className="text-sm font-mono font-extrabold text-white tracking-wide">{symbol}</span>
          {getMarketBadge()}
          {name && (
            <span className="hidden sm:inline text-[10px] text-slate-400 font-sans truncate max-w-[160px]">
              {name}
            </span>
          )}

          {/* Harga market kelap-kelip hijau/merah */}
          {latestCandle && (
            <span
              className={`px-1.5 py-0.5 rounded-lg font-mono font-extrabold text-xs sm:text-sm tabular-nums transition-all ${
                priceFlash === 'up'
                  ? 'bg-emerald-500/30 text-emerald-300 scale-105'
                  : priceFlash === 'down'
                    ? 'bg-rose-500/30 text-rose-300 scale-105'
                    : latestCandle.close >= latestCandle.open
                      ? 'text-emerald-400'
                      : 'text-rose-400'
              }`}
            >
              {formatPrice(latestCandle.close)}
            </span>
          )}

          {/* Indikator persentase naik/turun (24 jam, konsisten dgn kartu kiri) */}
          {latestCandle && (
            <span
              title="Perubahan harga 24 jam terakhir"
              className={`px-1.5 py-0.5 rounded-lg font-mono font-bold text-[11px] tabular-nums border ${
                isChangeUp
                  ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                  : 'text-rose-400 bg-rose-500/10 border-rose-500/30'
              }`}
            >
              {isChangeUp ? '▲ +' : '▼ '}
              {changePct.toFixed(2)}%&nbsp;({isChangeUp ? '+' : '−'}
              {formatPrice(Math.abs(changeAbs))})
            </span>
          )}
        </div>

        {/* Kontrol: inline di ≥sm; tombol ⋮ + dropdown di <sm agar tidak bertumpuk */}
        <div className="hidden sm:flex items-center gap-1.5 text-[10px] ml-auto">
          {onSelectTimeframe && (
            <div className="flex items-center shrink-0 bg-trade-surface rounded-lg p-0.5 border border-trade-border">
              {renderTfButtons((tf) => onSelectTimeframe(tf))}
            </div>
          )}
          {renderEmaButtons()}
        </div>

        {/* Dropdown mobile (⋮) */}
        <div className="sm:hidden relative ml-auto">
          <button
            onClick={() => setChartMenuOpen((v) => !v)}
            title="Opsi chart"
            className="flex items-center justify-center h-7 w-7 rounded-lg bg-trade-surface border border-trade-border text-slate-300 hover:text-white hover:border-trade-accent transition-colors"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {chartMenuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setChartMenuOpen(false)} />
              <div className="absolute right-0 top-full mt-1 z-30 w-56 rounded-xl bg-trade-card border border-trade-border shadow-2xl p-2.5 font-mono">
                <div className="text-[9px] text-slate-500 uppercase tracking-wider mb-1">Timeframe</div>
                <div className="flex flex-wrap gap-1">
                  {renderTfButtons((tf) => {
                    onSelectTimeframe?.(tf);
                    setChartMenuOpen(false);
                  })}
                </div>
                <div className="text-[9px] text-slate-500 uppercase tracking-wider mt-2 mb-1">Overlay</div>
                <div className="flex flex-wrap gap-1">
                  {renderEmaButtons(() => setChartMenuOpen(false))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Real-time OHLC Legend Banner (Updates dynamically per millisecond tick) */}
      {activeCandle && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pb-2 px-1">
          <div>
            <span className="text-slate-500 mr-1">O:</span>
            <span className="text-slate-200 font-semibold">{formatPrice(activeCandle.open)}</span>
          </div>
          <div>
            <span className="text-slate-500 mr-1">H:</span>
            <span className="text-emerald-400 font-semibold">{formatPrice(activeCandle.high)}</span>
          </div>
          <div>
            <span className="text-slate-500 mr-1">L:</span>
            <span className="text-rose-400 font-semibold">{formatPrice(activeCandle.low)}</span>
          </div>
          <div>
            <span className="text-slate-500 mr-1">C:</span>
            <span className={`font-bold ${activeCandle.close >= activeCandle.open ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatPrice(activeCandle.close)}
            </span>
          </div>
          {typeof activeCandle.volume === 'number' && activeCandle.volume > 0 && (
            <div>
              <span className="text-slate-500 mr-1">Vol:</span>
              <span className="text-slate-300">{activeCandle.volume.toLocaleString()}</span>
            </div>
          )}
        </div>
      )}

      {/* Chart Canvas Container */}
      <div className="relative">
        <div
          ref={chartContainerRef}
          className="w-full h-[300px] md:h-[400px] rounded-xl overflow-hidden relative border border-trade-border/60"
        />
        {/* Unified price badge: live price + next-bar countdown in one pill */}
        {priceBadge && (
          <div
            className="absolute pointer-events-none z-10"
            style={{ top: priceBadge.top, right: priceBadge.right }}
          >
            <div className="flex flex-col items-center rounded-md bg-blue-600 border border-blue-400/70 px-1.5 py-0.5 shadow-lg min-w-[62px]">
              <span className="text-[11px] font-mono font-bold text-white tabular-nums leading-tight">
                {priceBadge.priceText}
              </span>
              <span className="text-[9px] font-mono text-blue-100 tabular-nums leading-tight">
                {priceBadge.timeText}
              </span>
            </div>
          </div>
        )}

        {/* Overlay loading: tampil saat ganti TF / membuka emiten baru */}
        {loading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl bg-trade-bg/70 backdrop-blur-[2px]">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <span className="h-4 w-4 border-2 border-trade-accent border-t-transparent rounded-full animate-spin" />
              Memuat {symbol} {timeframe}...
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
