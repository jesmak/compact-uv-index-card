/**
 * The card's visual editor: the UV sensor, the layout, the language, what the card shows, its charts, and what
 * tapping it does. A chart's own settings are offered only while the chart is shown. Home Assistant's own form draws
 * it, so the card bundles no form components.
 */
import { LitElement, html, nothing } from "lit";
import type { TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import type { HomeAssistant } from "./hass";
import { MAX_HOURLY_CHART_HOURS } from "./history";
import { LANGUAGE_CODES, browserLanguage, translate } from "./localize/localize";
import { LAYOUTS } from "./size";
import { CHART_ROWS, DEFAULTS, checkOptions, layoutOf } from "./types";
import type { CompactUvIndexCardConfig } from "./types";

interface SchemaEntry {
    name: string;
}

/** The form's data: the configuration with its defaults filled in. */
type FormData = Record<string, unknown>;

/** Keys that are left out of the configuration when they are emptied, so it stays short. */
const OPTIONAL = ["border_colour", "language", "daily_chart_days", "hourly_chart_hours"] as const;

function languageName(code: string, viewer: string): string {
    try {
        const name = new Intl.DisplayNames([viewer], { type: "language" }).of(code);
        return name ? name.charAt(0).toUpperCase() + name.slice(1) : code;
    } catch {
        return code;
    }
}

/** The options that are a chart's rows. The form holds them as texts, as its dropdown does, and the configuration as numbers. */
const ROWS = ["daily_chart_rows", "hourly_chart_rows"] as const;

function schema(viewer: string, data: FormData) {
    const toggle = (name: string) => ({ name, selector: { boolean: {} } });
    const number = new Intl.NumberFormat(viewer);
    // Half a row is for the compact and upright layouts.
    const rows = (name: string) => ({
        name,
        selector: {
            select: {
                mode: "dropdown",
                options: CHART_ROWS.filter((count) => count >= 1 || data.layout !== "normal").map((count) => ({
                    value: String(count),
                    label: number.format(count),
                })),
            },
        },
    });
    return [
        { name: "entity", required: true, selector: { entity: { domain: "sensor" } } },
        {
            name: "layout",
            selector: {
                select: {
                    mode: "dropdown",
                    options: LAYOUTS.map((layout) => ({ value: layout, label: translate(viewer, `editor.layout_${layout}`) })),
                },
            },
        },
        {
            name: "language",
            selector: {
                select: {
                    mode: "dropdown",
                    options: LANGUAGE_CODES.map((code) => ({ value: code, label: languageName(code, viewer) })),
                },
            },
        },
        {
            type: "expandable",
            name: "display",
            flatten: true,
            schema: [
                {
                    type: "grid",
                    name: "",
                    schema: [
                        toggle("animate_sun"),
                        toggle("show_level"),
                        toggle("show_advice"),
                        toggle("show_yesterday"),
                        toggle("show_week"),
                        toggle("show_month"),
                    ],
                },
                { name: "border_colour", selector: { text: {} } },
            ],
        },
        {
            type: "expandable",
            name: "charts",
            flatten: true,
            schema: [
                {
                    type: "grid",
                    name: "",
                    schema: [
                        toggle("show_daily_chart"),
                        toggle("show_hourly_chart"),
                        ...(data.show_daily_chart
                            ? [
                                  { name: "daily_chart_days", selector: { number: { min: 2, max: 60, step: 1, mode: "box" } } },
                                  rows("daily_chart_rows"),
                              ]
                            : []),
                        ...(data.show_hourly_chart
                            ? [
                                  {
                                      name: "hourly_chart_hours",
                                      selector: { number: { min: 1, max: MAX_HOURLY_CHART_HOURS, step: 1, mode: "box" } },
                                  },
                                  rows("hourly_chart_rows"),
                              ]
                            : []),
                    ],
                },
            ],
        },
        {
            type: "expandable",
            name: "interactions",
            flatten: true,
            schema: [
                { name: "tap_action", selector: { ui_action: { default_action: "more-info" } } },
                { name: "hold_action", selector: { ui_action: { default_action: "none" } } },
                { name: "double_tap_action", selector: { ui_action: { default_action: "none" } } },
            ],
        },
    ];
}

/** What the form shows for a configuration: the defaults filled in, and half a row as one in the normal layout. */
export function formData(config: CompactUvIndexCardConfig): FormData {
    const data: FormData = { ...DEFAULTS, ...config, layout: layoutOf(config) };
    for (const key of ROWS) {
        data[key] = String(data.layout === "normal" ? Math.max(Number(data[key]), 1) : data[key]);
    }
    return data;
}

/** The configuration for what the form holds: short, without defaults or emptied options. */
function configOf(data: FormData): CompactUvIndexCardConfig {
    const config = { ...data } as CompactUvIndexCardConfig;
    for (const key of ROWS) {
        config[key] = Number(data[key]);
    }
    if (config.layout === "normal") {
        delete config.layout;
    }
    for (const key of OPTIONAL) {
        const value = config[key];
        if (value === undefined || value === null || String(value).trim() === "") {
            delete config[key];
        }
    }
    for (const [key, value] of Object.entries(DEFAULTS)) {
        if (config[key] === value) {
            delete config[key];
        }
    }
    return config;
}

@customElement("compact-uv-index-card-editor")
export class CompactUvIndexCardEditor extends LitElement {
    @property({ attribute: false }) public hass?: HomeAssistant;
    @state() private config: CompactUvIndexCardConfig = {
        type: "custom:compact-uv-index-card",
        entity: "",
    };

    /** An option the form can't show sends Home Assistant to the YAML editor instead. */
    public setConfig(config: CompactUvIndexCardConfig): void {
        checkOptions(config);
        this.config = { ...config };
    }

    protected render(): TemplateResult | typeof nothing {
        if (!this.hass) {
            return nothing;
        }
        const data = formData(this.config);
        return html`
            <ha-form
                .hass=${this.hass}
                .data=${data}
                .schema=${schema(this.language(), data)}
                .computeLabel=${(entry: SchemaEntry) => this.text(`editor.${entry.name}`)}
                .computeHelper=${(entry: SchemaEntry) => this.helper(entry.name)}
                @value-changed=${this.valueChanged}
            ></ha-form>
        `;
    }

    private valueChanged(event: CustomEvent<{ value: FormData }>): void {
        this.config = configOf(event.detail.value);
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this.config }, bubbles: true, composed: true }));
    }

    private text(key: string): string {
        return translate(this.language(), key);
    }

    private helper(name: string): string | undefined {
        const key = `editor.${name}_helper`;
        const helper = translate(this.language(), key);
        return helper === key ? undefined : helper;
    }

    /** The editor speaks the viewer's language, not the one chosen for the card. */
    private language(): string {
        return this.hass?.locale?.language ?? this.hass?.language ?? browserLanguage();
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "compact-uv-index-card-editor": CompactUvIndexCardEditor;
    }
}
