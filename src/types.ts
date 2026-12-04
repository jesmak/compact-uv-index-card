import type { ActionConfig, LovelaceCardConfig } from "./hass";
import { browserLanguage, translate } from "./localize/localize";
import { LAYOUTS } from "./size";
import type { Layout } from "./size";

export interface CompactUvIndexCardConfig extends LovelaceCardConfig {
    /** The UV index now. */
    entity: string;
    border_colour?: string;
    /** A language of its own, instead of Home Assistant's. */
    language?: string;

    /** How the card is laid out: the sun beside labelled figures, a small sun on one row, or the sun above the figures. */
    layout?: Layout;
    /** Lets the lit rays glow while the sun is up. On by default. */
    animate_sun?: boolean;
    /** The level's bars beside the index, and its name under it. On by default. */
    show_level?: boolean;
    /** Whether protection is needed, and of what kind. On by default. */
    show_advice?: boolean;
    /** The highest index of yesterday, and of the last 7 and 30 days. Off by default. */
    show_yesterday?: boolean;
    show_week?: boolean;
    show_month?: boolean;
    /** Each day's highest index, as bars, over `daily_chart_days` days. Off by default. */
    show_daily_chart?: boolean;
    daily_chart_days?: number;
    /** The chart's height in a sections view's rows: 1, 2 or 3, or 0.5 in the compact and upright layouts. */
    daily_chart_rows?: number;
    /** The chart's height in pixels instead, for a dashboard fitted by the pixel. In YAML only. */
    daily_chart_height?: number;
    /** The index over the last `hourly_chart_hours` hours, as a line. Off by default. */
    show_hourly_chart?: boolean;
    hourly_chart_hours?: number;
    hourly_chart_rows?: number;
    hourly_chart_height?: number;

    tap_action?: ActionConfig;
    hold_action?: ActionConfig;
    double_tap_action?: ActionConfig;
}

/** The options' defaults, which the card and the editor both go by. */
export const DEFAULTS = {
    animate_sun: true,
    show_level: true,
    show_advice: true,
    show_yesterday: false,
    show_week: false,
    show_month: false,
    show_daily_chart: false,
    daily_chart_days: 14,
    daily_chart_rows: 1,
    show_hourly_chart: false,
    hourly_chart_hours: 24,
    hourly_chart_rows: 1,
} as const;

/** The rows a chart can have. Half a row is for the compact and upright layouts, and counts as one in the normal one. */
export const CHART_ROWS = [0.5, 1, 2, 3];

/**
 * Refuses an option whose value the card can't use, so that a mistyped one can't quietly mean the default. The
 * charts' lengths are kept in their range by the card.
 */
export function checkOptions(config: CompactUvIndexCardConfig): void {
    const refuse = (key: string): never => {
        throw new Error(translate(browserLanguage(), `common.invalid_${key}`));
    };
    if (config.layout != null && !LAYOUTS.includes(config.layout)) {
        refuse("layout");
    }
    for (const key of ["daily_chart_days", "hourly_chart_hours"] as const) {
        const value: unknown = config[key];
        if (value != null && !(typeof value === "number" && Number.isFinite(value))) {
            refuse(key);
        }
    }
    for (const key of ["daily_chart_rows", "hourly_chart_rows"] as const) {
        const value: unknown = config[key];
        if (value != null && !CHART_ROWS.includes(value as number)) {
            refuse("chart_rows");
        }
    }
    for (const key of ["daily_chart_height", "hourly_chart_height"] as const) {
        const value: unknown = config[key];
        if (value != null && !(typeof value === "number" && Number.isFinite(value) && value > 0)) {
            refuse("chart_height");
        }
    }
}

/** The card's layout, the normal one when none is given. */
export function layoutOf(config: CompactUvIndexCardConfig): Layout {
    return config.layout ?? "normal";
}

/** An option's value, or its default. */
export function option<K extends keyof typeof DEFAULTS>(
    config: CompactUvIndexCardConfig,
    key: K,
): (typeof DEFAULTS)[K] extends boolean ? boolean : number {
    const value = config[key];
    return (value ?? DEFAULTS[key]) as never;
}
