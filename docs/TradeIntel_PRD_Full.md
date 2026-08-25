# TradeIntel Extension — PRD End-to-End

> **Product Requirement Document:** Multi-Asset Screening & Trading AI Extension (IDX, Global Stocks, Crypto, Gold)  
> **Versi:** 1.0.0-FINAL  
> **Repo Base:** `tradingview-mcp`  
> **Target Runtime:** Chrome Manifest V3  
> **Tanggal:** 24 Agustus 2026

---

# 1. Product Overview & Core Architecture

## 1.1 Ringkasan Produk

TradeIntel Extension adalah peramban Web Extension (Chrome/Edge Manifest V3) yang berfungsi sebagai asisten analisis dan screening saham (IDX & Global), crypto, dan komoditas emas (XAUUSD). Extension ini berintegrasi langsung dengan TradingView MCP (Model Context Protocol) Server untuk mengeksekusi 37+ alat analisis teknikal/fundamental, lalu memproses data tersebut menggunakan Multi-Agent AI Consensus Engine untuk menghasilkan sinyal perdagangan otomatis yang presisi.

## 1.2 Arsitektur Sistem End-to-End

```text
┌────────────────────────────────────────────────────────────────────────┐
│ Browser UI (Chrome Manifest V3)                                       │
│ [ Sidepanel View ] [ Popup Screener ] [ Web Broker Overlay ]          │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ JSON-RPC / WebSockets
┌───────────────────────────────────▼────────────────────────────────────┐
│ AI Consensus & Reasoning Engine                                       │
│ ┌──────────────────────┐ ┌────────────────────┐ ┌───────────────────┐ │
│ │ Technical Agent (60%)│ │ Sentiment Agent    │ │ Risk Agent (15%)  │ │
│ │                      │ │ (25%)              │ │                   │ │
│ └──────────────────────┘ └────────────────────┘ └───────────────────┘ │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ Local Protocol Bridge
┌───────────────────────────────────▼────────────────────────────────────┐
│ TradingView MCP Server Runtime                                        │
│ (Executes get_indicators, get_ticker_details, scan_market, etc.)     │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ Scrapers & Official APIs
┌───────────────────────────────────▼────────────────────────────────────┐
│ Data Sources: TradingView, IDX, Exchange Web                          │
└────────────────────────────────────────────────────────────────────────┘
```

---

# 2. Pembagian Phase Development (Iterative Roadmap)

Pengembangan dilakukan dalam 4 Phase utama secara bertahap untuk memastikan stabilitas teknis dan pengujian terukur.

| Phase | Fokus Utama | Modul Utama | Target Output |
|---|---|---|---|
| **Phase 1** | Core Foundation & MCP Bridge | Manifest V3 Engine, Local Bridge Protocol, Single Ticker Technical Viewer | MVP Extension dapat menampilkan indikator teknikal dari TradingView MCP secara real-time. |
| **Phase 2** | AI Consensus Engine & Screener | Technical/Sentiment/Risk Agents, Auto-Screener (IDX/Crypto/Emas), Decision Cards | Sistem rekomendasi otomatis BUY/SELL/HOLD lengkap dengan TP, SL, dan Risk/Reward. |
| **Phase 3** | Broker Overlay & Live Trading Helper | DOM Injection Engine, Auto Order Filler, Dynamic Alert Push System | Overlay interaktif pada web broker/exchange (Indodax, Binance, TradingView Web) untuk eksekusi. |
| **Phase 4** | Historical Backtest & Automation | Strategy Backtester, Natural Language Screener Builder, Auto Risk Guardrail | Pengujian performa sinyal AI historis dan pembuat screener berbasis kueri bahasa alami. |

---

# 3. Detail Spesifikasi Teknis per Phase

# PHASE 1 — Core Foundation, MCP Protocol Bridge & Basic UI

## 3.1 Fitur & Requirement Spesifik

### [REQ-1.1] Manifest V3 Extension Architecture

Membangun extension berbasis Chrome Extension Manifest V3 dengan:

- Service Worker background script
- Options Page
- Sidepanel UI

### [REQ-1.2] TradingView MCP Bridge Connection

Membangun koneksi WebSocket/HTTP JSON-RPC antara Extension Background Script dengan server lokal `tradingview-mcp`.

### [REQ-1.3] Single Ticker Technical Dashboard

Pencarian emiten dengan autocomplete yang mendukung simbol:

- `IDX:BBCA`
- `NASDAQ:NVDA`
- `BINANCE:BTCUSDT`
- `TVC:GOLD`

Menampilkan indikator utama:

- RSI (14)
- MACD (12, 26, 9)
- EMA (20, 50, 200)
- Bollinger Bands
- Stochastic

Mendukung analisis multi-timeframe:

- 15m
- 1h
- 4h
- 1D

### [REQ-1.4] Local Storage Caching Layer

Menyimpan respons indikator dalam Chrome Local Storage dengan TTL 60 detik untuk mencegah over-query dan rate limiting.

## 3.2 Data Schema: Request & Response MCP Bridge

### Request JSON-RPC ke TradingView MCP Server

```json
{
  "jsonrpc": "2.0",
  "id": "req-001",
  "method": "call_tool",
  "params": {
    "name": "get_indicators",
    "arguments": {
      "symbol": "IDX:BBCA",
      "interval": "1D",
      "indicators": [
        "RSI",
        "MACD",
        "EMA_20",
        "EMA_50",
        "EMA_200"
      ]
    }
  }
}
```

### Format Response yang Diproses Extension

```json
{
  "symbol": "IDX:BBCA",
  "timeframe": "1D",
  "indicators": {
    "rsi_14": 34.2,
    "macd": {
      "macd_line": 120.5,
      "signal_line": 150.0,
      "histogram": -29.5
    },
    "ema": {
      "ema_20": 10200,
      "ema_50": 10100,
      "ema_200": 9800
    }
  },
  "summary": {
    "recommendation": "BUY_DIVERGENCE"
  }
}
```

## 3.3 AI Developer Execution Prompt (Phase 1)

**Prompt untuk Agent AI Coding (Cursor / Claude Code):**

```text
Build a Chrome Extension Manifest V3 in React + Vite + TailwindCSS. Implement background service worker that acts as a client bridge to a local Model Context Protocol (MCP) server running at http://localhost:8000. Create a sidepanel component to query symbol 'IDX:BBCA' using tool 'get_indicators' from tradingview-mcp repo, parse RSI and MACD output, and render a high-density financial metrics card.
```

---

# PHASE 2 — AI Consensus Engine & Smart Screener Module

## 2.1 Fitur & Requirement Spesifik

### [REQ-2.1] Multi-Agent Consensus Scoring Engine

**Technical Agent — Bobot 60%**

Mengevaluasi:

- Indikator RSI
- MACD
- Support/Resistance breakout
- MA Crossover

**Sentiment Agent — Bobot 25%**

Melakukan scraping dan sentiment scoring pada berita terkini emiten.

Rentang skor:

```text
-1.0 hingga +1.0
```

**Risk Agent — Bobot 15%**

Mengkalkulasi:

- Average True Range (ATR)
- Volatilitas harian
- Rasio Risk-to-Reward minimum 1:2

### [REQ-2.2] Multi-Asset Auto-Screener

Prescreening otomatis untuk:

- 500+ Saham Indonesia (IDX)
- Saham US Top 100
- Crypto Top 50
- Gold

Filter preset:

- Bullish Reversal (RSI Oversold + Golden Cross)
- Breakout Volume Tinggi
- Dividend Yield + Value Momentum

### [REQ-2.3] Trade Decision Card Output Generator

Menghasilkan rekomendasi konkret dalam tampilan visual yang ringkas.

## 2.2 Schema Spesifikasi Output AI Consensus

```json
{
  "asset_info": {
    "symbol": "TVC:GOLD",
    "market": "COMMODITY",
    "current_price": 2480.50
  },
  "ai_consensus": {
    "action": "STRONG_BUY",
    "confidence_score": 87.5,
    "breakdown": {
      "technical_score": 90.0,
      "sentiment_score": 80.0,
      "risk_score": 85.0
    }
  },
  "trade_parameters": {
    "entry_zone": [2475.00, 2482.00],
    "take_profit_1": 2510.00,
    "take_profit_2": 2535.00,
    "stop_loss": 2455.00,
    "risk_reward_ratio": 2.24
  },
  "reasoning_bullet_points": [
    "RSI 14 pada Timeframe 4H menunjukkan Bullish Divergence.",
    "Harga memantul tepat dari garis Support EMA 200 di $2,472.",
    "Sentimen makroekonomi (ekspektasi penurunan suku bunga Fed) mendukung penguatan emas."
  ]
}
```

## 2.3 AI Developer Execution Prompt (Phase 2)

**Prompt untuk Agent AI Coding (Cursor / Claude Code):**

```text
Implement an AI Consensus Engine in Node.js/TypeScript that takes raw output from TradingView MCP tools ('get_analysis', 'get_indicators', 'scan_market'), applies weighted scoring (Technical 60%, Sentiment 25%, Risk 15%), and produces structured JSON containing ACTION (BUY/SELL), Entry Range, TP1, TP2, SL, and Risk/Reward ratio. Include preset screeners for IDX stocks and Gold (XAUUSD).
```

---

# PHASE 3 — Broker DOM Overlay & Dynamic Execution Helper

## 3.1 Fitur & Requirement Spesifik

### [REQ-3.1] DOM Injection Layer for Trading Web Apps

- Deteksi otomatis saat pengguna membuka Web TradingView, Indodax, Binance, atau Web Broker Saham.
- Menginjeksikan widget floating panel **"TradeIntel Smart Assistant"** di atas UI platform trading.

### [REQ-3.2] One-Click Auto Order Parameter Filler

Menyediakan tombol **"Auto Fill Order"** yang:

- Membaca sinyal AI
- Secara otomatis menyisipkan harga Limit Order
- Mengisi Stop Loss
- Mengisi Take Profit

Parameter dimasukkan ke form order platform target.

### [REQ-3.3] Push Notification & Alert Engine

Push alert di browser saat emiten di Watchlist:

- Menyentuh target Entry Zone
- Mencapai Breakout level

## 3.2 Diagram Alur DOM Injection

```text
[ User Navigates to binance.com / stockbit.com ]
                    │
                    ▼
[ Content Script Detects Target Host Domain ]
                    │
                    ▼
[ Inject Shadow DOM Overlay (Prevents CSS Pollution) ]
                    │
                    ▼
[ Query Background Service Worker for Active Ticker Consensus ]
                    │
                    ▼
[ Render Smart Action Panel & Fill Form Inputs on Click ]
```

---

# PHASE 4 — Backtest Engine, Automation & Advanced Security

## 4.1 Fitur & Requirement Spesifik

### [REQ-4.1] Historical Signal Backtest Engine

Pengujian performa histori sinyal konsensus AI:

- 1 bulan ke belakang
- 3 bulan ke belakang
- 6 bulan ke belakang

Menampilkan:

- Win Rate (%)
- Maximum Drawdown (%)
- Profit Factor

### [REQ-4.2] Natural Language Screener Query Builder

Memungkinkan pengguna mengetik screener berbasis bahasa alami.

Contoh:

> "Cari saham IDX perbankan yang RSI-nya di bawah 40 dan trailing PER di bawah 10."

AI menerjemahkan prompt bahasa alami menjadi sintaks filter MCP `scan_market`.

### [REQ-4.3] Local Encrypted Security Vault

Seluruh konfigurasi API Key:

- TradingView API Key
- LLM API Key

Disimpan menggunakan AES-GCM 256-bit encryption di Chrome Encrypted Storage.

---

# 4. Non-Functional Requirements & Security Matrix

| Kategori | Spesifikasi Requirement | Target Metric |
|---|---|---|
| **Performa** | Waktu eksekusi screening & parsing sinyal AI per ticker | < 2.5 Detik per Kueri |
| **Reliabilitas** | Failover handling jika MCP Server lokal terputus | Automatic Fallback ke Web Cached Data |
| **Keamanan Data** | Penyimpanan Kredensial & API Key Pengguna | Zero External Storage (Strictly Local Storage) |
| **Kompatibilitas** | Dukungan Browser Chromium Engine | Chrome 110+, Edge 110+, Brave, Opera |

---

# 5. Acceptance Criteria (User Acceptance Testing)

## UAT Test Case 1: Screening Saham IDX

**GIVEN** Pengguna memilih tab Screener dan memfilter pasar **"IDX"**.

**WHEN** Pengguna memilih strategi **"Bullish Momentum"**.

**THEN** Sistem harus menampilkan minimal 5 emiten IDX teratas dengan confidence score > 75% dalam waktu kurang dari 3 detik.

## UAT Test Case 2: Rekomendasi Emas (XAUUSD) & Execution Card

**GIVEN** Pengguna mengetik simbol `TVC:GOLD`.

**WHEN** Sistem menyelesaikan analisis teknikal dan sentimen.

**THEN** Tampilan Decision Card menampilkan:

- Rekomendasi BUY / SELL / NEUTRAL
- Rentang Entry
- TP1
- TP2
- SL
- Risk/Reward ratio

secara presisi.

---

> **TradeIntel PRD v1.0 — Confidential & Proprietary**
