# TastyBites Profit & Revenue Intelligence BI Deck

An executive-level, interactive, HTML-based BI presentation and dashboard report designed for the **TastyBites** food delivery platform case study.

Developed as a Power BI-style command deck featuring dynamic analytical computations, multi-dimensional cross-filtering, live in-browser data cleaning, category drill-downs, volume vs. profit quadrant mapping, empirical price elasticity modeling, and strategic bundle simulation.

---

## Quick Start (How to Run)

### Method 1: Double-Click (Zero Setup, 100% Offline)
Simply double-click **`index.html`** in this folder.
- The deck automatically loads the data from the auto-generated `data.js` backup.
- Apache ECharts and PapaParse are pre-packaged in the local `/lib` directory, so the presentation operates completely offline without internet or local web servers.

### Method 2: Local Web Server (Direct CSV Fetch)
If you prefer running via HTTP/HTTPS:
```bash
# Using Python 3:
python -m http.server 8000

# Or using Node.js:
npx serve
```
Then navigate to `http://localhost:8000` in your browser. The app will directly fetch and parse `./tastybites_orders.csv` on the fly.

### Method 3: Drag-and-Drop / Manual File Selection
If both direct fetch and `data.js` are unavailable, the presentation launches a built-in file picker and drag-and-drop zone. Select `tastybites_orders.csv` directly from your disk—all parsing and processing executes 100% locally in your browser.

---

## Project Structure

```
tastybites-profit-deck/
├── index.html                   # Master presentation shell & DOM layout
├── styles.css                   # Fluent / Power BI design system & print stylesheet
├── app.js                       # Analytical engine, live cleaning pipeline, slicers & chart controllers
├── tastybites_orders.csv        # 14,070 raw subscriber records
├── data.js                      # In-browser data backup for file:// protocol
├── README.md                    # Project documentation & operational guide
└── lib/
    ├── echarts.min.js           # Pinned Apache ECharts 5.5.0 local copy
    └── papaparse.min.js         # Pinned PapaParse 5.4.1 local copy
```

---

## Dataset & Business Snapshot (14,070 Orders)

- **Operating Window:** 2 operating years (Nov 22, 2024 to Nov 21, 2026).
- **Gross Sales Volume:** ₹42.64 Lakh
- **Realised Net Revenue:** ₹39.22 Lakh (AOV: ₹278.77)
- **Direct Food Production Cost:** ₹22.78 Lakh (platform logistics excluded per brief)
- **Net Operating Profit:** ₹16.44 Lakh
- **Blended Profit Margin:** 41.92%
- **Promotional Discount Leakage:** ₹3.42 Lakh (8.0% of Gross Sales)
- **Product Catalog:** 24 distinct items across 3 canonical categories (Meals, Snacks, Beverages)

---

## In-Browser Data Cleaning Engine

The application automatically audits and cleans raw input data live on load:
1. **Category Consolidation (1,125 Inconsistent Rows):** 
   - Normalises raw casing, trims whitespace, and assigns the mode canonical category per `ProductID`.
   - Resolves all 13 raw variants cleanly into **Beverages**, **Snacks**, or **Meals**.
2. **Missing Discount Values (703 Rows):** 
   - Interactive visible treatment toggle:
     - **Option A (Default):** Treat blank as 0.0% (standard full-price order).
     - **Option B:** Impute with each product's median non-missing discount rate.
     - All deck KPIs, charts, and tables dynamically re-calculate upon switching.
3. **Integrity & Sanity Audits:**
   - 0 duplicate OrderIDs verified.
   - 0 discounts exceed the 25% policy cap.
   - 439 negative-margin orders identified (Veg Burger Meal & Cold Coffee discounted at 20–25% below cost).

---

## Key Strategic Findings & Recommendations

1. **The Volume Trap:**
   - **Veg Burger Meal** and **Cold Coffee** represent the two highest-volume items (3,505 combined units) but suffer from razor-thin margins (&lt;9%). Heavy discounting triggers negative unit profitability.
2. **Snacks as the Profit MVP:**
   - Generates **31.1% of platform net profit** from only 26.5% of revenue with a **49.1% margin**, anchored by French Fries (62.7%) and Garlic Bread (62.9%).
3. **Discount Inefficacy:**
   - 25% discounts sacrifice **74% of profit margin** (falling from 50.9% to 13.2%) for a mere **+11% volume lift**.
4. **Actionable Roadmap:**
   - **Quick Wins (0–30 Days):** Enforce strict 15% discount caps on drain items and eliminate negative-margin promo codes (+₹45k/yr net profit lift).
   - **Long-Term Scaled Strategies (3–6 Months):** Implement smart combo bundling (Meal + Snack + Beverage) and selective +5% to +8% price adjustments on inelastic items (+₹82k/yr net profit lift).

---

## Keyboard Shortcuts
- **Right Arrow / Space / Page Down:** Next Slide
- **Left Arrow / Page Up:** Previous Slide
- **P:** Toggle Persistent Slicer Panel
- **F:** Toggle Fullscreen Presentation Mode
- **Ctrl + P:** Print Clean 1-Slide-per-Page Landscape PDF
