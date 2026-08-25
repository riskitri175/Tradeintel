import React, { useState, useEffect, useRef } from 'react';
import { AssetInfo } from '../types';
import { TrendingUp, TrendingDown, Layers, BarChart2 } from 'lucide-react';

interface TickerHeaderProps {
  assetInfo: AssetInfo;
  priceSource?: 'tradingview' | 'spot-calibrated' | 'yahoo';
}

const PRICE_SOURCE_LABELS: Record<string, { text: string; cls: string; title: string }> = {
  tradingview: {
    text: 'TV SOURCE',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    title: 'Harga real-time langsung dari server TradingView — identik dengan tradingview.com',
  },
  'spot-calibrated': {
    text: 'SPOT CALIBRATED',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    title: 'Harga futures Yahoo dikalibrasi ke harga spot pasar',
  },
  yahoo: {
    text: 'YAHOO RAW',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    title: 'GAGAL ambil harga TradingView & spot — menampilkan data mentah Yahoo yang bisa berbeda dari pasar!',
  },
};

export const TickerHeader: React.FC<TickerHeaderProps> = ({ assetInfo, priceSource }) => {
  const isPositive = assetInfo.change_24h >= 0;
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const prevPriceRef = useRef<number>(assetInfo.current_price);

  useEffect(() => {
    if (prevPriceRef.current !== assetInfo.current_price) {
      if (assetInfo.current_price > prevPriceRef.current) {
        setPriceFlash('up');
      } else if (assetInfo.current_price < prevPriceRef.current) {
        setPriceFlash('down');
      }
      prevPriceRef.current = assetInfo.current_price;

      const timer = setTimeout(() => setPriceFlash(null), 1200);
      return () => clearTimeout(timer);
    }
  }, [assetInfo.current_price]);

  const formatPrice = (price: number, currency: string) => {
    if (currency === 'IDR') {
      return `Rp ${price.toLocaleString('id-ID')}`;
    }
    return `${currency === 'USDT' ? '₮' : '$'} ${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const getMarketBadge = () => {
    switch (assetInfo.market) {
      case 'IDX':
        return <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-500/20 text-blue-400 border border-blue-500/40">IDX SAHAM</span>;
      case 'US':
        return <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/40">US GLOBAL</span>;
      case 'CRYPTO':
        return <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-purple-500/20 text-purple-400 border border-purple-500/40">CRYPTO</span>;
      case 'COMMODITY':
        return <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40">GOLD / KOMODITAS</span>;
    }
  };

  return (
    <div className="bg-trade-card border border-trade-border rounded-2xl p-4 shadow-lg relative overflow-hidden">
      {/* Symbol & market badge bar */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center space-x-2">
          <span className="text-lg font-mono font-bold text-white tracking-wide">
            {assetInfo.symbol}
          </span>
          {getMarketBadge()}
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
        <span className="truncate max-w-[240px]">{assetInfo.name}</span>
        <span className="text-[10px] font-mono text-slate-500 flex items-center">
          <Layers className="w-3 h-3 mr-1 text-slate-500" />
          {assetInfo.market}
        </span>
      </div>

      {/* Main Live Price with Flash Animation */}
      <div className="flex items-baseline justify-between pt-1 border-t border-trade-border/60">
        <div>
          <div
            className={`text-2xl md:text-3xl font-mono font-extrabold tracking-tight transition-all duration-300 px-2 py-0.5 rounded-lg -ml-2 ${
              priceFlash === 'up'
                ? 'bg-emerald-500/30 text-emerald-300 scale-105'
                : priceFlash === 'down'
                ? 'bg-rose-500/30 text-rose-300 scale-105'
                : 'text-white'
            }`}
          >
            {formatPrice(assetInfo.current_price, assetInfo.currency)}
          </div>
          {priceSource && PRICE_SOURCE_LABELS[priceSource] && (
            <span
              title={PRICE_SOURCE_LABELS[priceSource].title}
              className={`inline-block mt-1.5 px-2 py-0.5 rounded text-[9px] font-mono font-bold border tracking-wider ${PRICE_SOURCE_LABELS[priceSource].cls}`}
            >
              {PRICE_SOURCE_LABELS[priceSource].text}
            </span>
          )}
        </div>

        <div className={`flex items-center space-x-1 font-mono text-sm font-semibold px-2.5 py-1 rounded-xl border transition-colors ${
          isPositive
            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
            : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
        }`}>
          {isPositive ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
          <span>{isPositive ? '+' : ''}{assetInfo.change_percent_24h}%</span>
          <span className="text-[11px] opacity-80">({isPositive ? '+' : ''}{formatPrice(assetInfo.change_24h, assetInfo.currency)})</span>
        </div>
      </div>

      {/* 24h High, Low & Volume stats */}
      <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-trade-border/40 text-[11px] font-mono">
        <div className="bg-trade-surface/60 p-1.5 rounded-lg text-center">
          <div className="text-slate-500 text-[10px]">24h High</div>
          <div className="text-slate-200 font-semibold">{formatPrice(assetInfo.high_24h, assetInfo.currency)}</div>
        </div>
        <div className="bg-trade-surface/60 p-1.5 rounded-lg text-center">
          <div className="text-slate-500 text-[10px]">24h Low</div>
          <div className="text-slate-200 font-semibold">{formatPrice(assetInfo.low_24h, assetInfo.currency)}</div>
        </div>
        <div className="bg-trade-surface/60 p-1.5 rounded-lg text-center">
          <div className="text-slate-500 text-[10px] flex items-center justify-center">
            <BarChart2 className="w-3 h-3 mr-0.5 text-slate-500" /> Vol
          </div>
          <div className="text-slate-200 font-semibold">{assetInfo.volume_24h.toLocaleString()}</div>
        </div>
      </div>
    </div>
  );
};
