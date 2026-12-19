/**
 * The card's visual editor, in one column in the order the card is read: the layout, the header, the UV sensor, what
 * the card shows with each part's own settings under the choice, and what tapping it does. Home Assistant's own form
 * draws it, so the card bundles no form components.
 */
import { LitElement, html, nothing } from "lit";
import type { TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import { helperOf, interactionsSection, layoutField, shownField } from "./editor-parts";
import type { Text } from "./editor-parts";
import { numberFormat } from "./format";
import type { HomeAssistant } from "./hass";
import { MAX_HOURLY_CHART_HOURS } from "./history";
import { browserLanguage, translate } from "./localize/localize";
import { LAYOUTS } from "./size";
import { CHART_ROWS, DEFAULTS, checkOptions, layoutOf, option } from "./types";
import type { CompactUvIndexCardConfig } from "./types";

interface SchemaEntry {
    name: string;
}

/** The form's data: the configuration with its defaults filled in, and the parts shown as a list of ticks. */
type FormData = Record<string, unknown>;

/** Keys that are left out of the configuration when they are emptied, so it stays short. */
const OPTIONAL = ["border_colour", "icon", "daily_chart_days", "hourly_chart_hours"] as const;

/** The options that are a chart's rows. The form holds them as texts, as its dropdown does, and the configuration as numbers. */
const ROWS = ["daily_chart_rows", "hourly_chart_rows"] as const;

/** The parts that can be left out, in the order the card shows them. */
const PARTS = ["show_level", "show_advice", "show_peaks", "show_daily_chart", "show_hourly_chart"] as const;

function schema(viewer: string, data: FormData, text: Text) {
    const toggle = (name: string) => ({ name, selector: { boolean: {} } });
    const count = (name: string, min: number, max: number) => ({ name, selector: { number: { min, max, step: 1, mode: "box" } } });
    const number = numberFormat(viewer);
    const rows = (name: string) => ({
        name,
        required: true,
        selector: {
            select: { mode: "dropdown", options: CHART_ROWS.map((value) => ({ value: String(value), label: number.format(value) })) },
        },
    });
    const shown = data.shown as string[];
    return [
        layoutField(LAYOUTS, text),
        toggle("show_header"),
        ...(data.show_header
            ? [
                  { name: "title", selector: { text: {} } },
                  { name: "icon", selector: { icon: {} } },
              ]
            : []),
        { name: "entity", required: true, selector: { entity: { domain: "sensor" } } },
        shownField(PARTS, (part) => text(`editor.${part}`)),
        ...(shown.includes("show_daily_chart") ? [count("daily_chart_days", 2, 60), rows("daily_chart_rows")] : []),
        ...(shown.includes("show_hourly_chart") ? [count("hourly_chart_hours", 1, MAX_HOURLY_CHART_HOURS), rows("hourly_chart_rows")] : []),
        toggle("animate_sun"),
        { name: "border_colour", selector: { text: {} } },
        interactionsSection(),
    ];
}

/** What the form shows for a configuration. */
export function formData(config: CompactUvIndexCardConfig): FormData {
    const data: FormData = { ...DEFAULTS, ...config, layout: layoutOf(config) };
    for (const key of ROWS) {
        data[key] = String(data[key]);
    }
    data.shown = PARTS.filter((part) => option(config, part));
    return data;
}

/** The configuration for what the form holds: short, without defaults or emptied options. */
function configOf(data: FormData): CompactUvIndexCardConfig {
    const { shown, ...rest } = data;
    const config = rest as CompactUvIndexCardConfig;
    for (const part of PARTS) {
        config[part] = (shown as string[]).includes(part);
    }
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
    // Only an empty title is left out: a blank one asks for no title.
    if (!config.title) {
        delete config.title;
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
    private form?: { config: CompactUvIndexCardConfig; language: string; data: FormData; schema: ReturnType<typeof schema> };

    /** An option the form can't show sends Home Assistant to the YAML editor instead. */
    public setConfig(config: CompactUvIndexCardConfig): void {
        checkOptions(config);
        this.config = { ...config };
    }

    protected render(): TemplateResult | typeof nothing {
        if (!this.hass) {
            return nothing;
        }
        const language = this.hass.locale?.language ?? this.hass.language ?? browserLanguage();
        const text: Text = (key) => translate(language, key);
        // Home Assistant hands the editor every state change in the house, and the form changes only with the
        // configuration or the language.
        let form = this.form;
        if (!form || form.config !== this.config || form.language !== language) {
            const data = formData(this.config);
            form = { config: this.config, language, data, schema: schema(language, data, text) };
            this.form = form;
        }
        return html`
            <ha-form
                .hass=${this.hass}
                .data=${form.data}
                .schema=${form.schema}
                .computeLabel=${(entry: SchemaEntry) => text(`editor.${entry.name}`)}
                .computeHelper=${(entry: SchemaEntry) => helperOf(text, entry.name, text("common.index"))}
                @value-changed=${this.valueChanged}
            ></ha-form>
        `;
    }

    private valueChanged(event: CustomEvent<{ value: FormData }>): void {
        this.config = configOf(event.detail.value);
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this.config }, bubbles: true, composed: true }));
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "compact-uv-index-card-editor": CompactUvIndexCardEditor;
    }
}
