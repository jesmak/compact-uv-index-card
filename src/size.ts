/**
 * The card's height in a sections view's rows, which follows from its layout and the parts its options turn on and
 * from nothing else: not from its width, and not from what the sensor says.
 */

export type Layout = "normal" | "compact" | "upright";

export const LAYOUTS: Layout[] = ["normal", "compact", "upright"];

/** A sections view's row and the gap between two, in pixels. */
const ROW = 56;
const ROW_GAP = 8;
/** The gap between two parts of the card, in pixels. */
export const PART_GAP = 10;

/** The rows the sun and its figures take alone. */
const SUN_ROWS: Record<Layout, number> = { normal: 2, compact: 1, upright: 3 };

/** A chart's height: in rows, or in pixels when the configuration gives them. */
export interface ChartSize {
    rows: number;
    pixels?: number;
}

export interface Parts {
    layout: Layout;
    header: boolean;
    advice: boolean;
    peaks: boolean;
    charts: ChartSize[];
}

/**
 * The header, the advice and the peaks take a row each. The charts' rows are summed and rounded up, so that half rows make whole
 * ones, and a chart given in pixels counts by its height and the gap above it.
 */
export function rowsOf(parts: Parts): number {
    const fixed = SUN_ROWS[parts.layout] + (parts.header ? 1 : 0) + (parts.advice ? 1 : 0) + (parts.peaks ? 1 : 0);
    const charts = parts.charts.reduce(
        (sum, chart) => sum + (chart.pixels === undefined ? chart.rows : (chart.pixels + PART_GAP) / (ROW + ROW_GAP)),
        0,
    );
    return fixed + Math.ceil(charts - 1e-9);
}

/** The height of that many rows in pixels, the gaps between them included. */
export function heightOf(rows: number): number {
    return rows * (ROW + ROW_GAP) - ROW_GAP;
}
