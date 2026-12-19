import { beforeEach, describe, expect, it } from "vitest";

import { formData } from "../src/editor";
import type { CompactUvIndexCardEditor } from "../src/editor";
import type { HomeAssistant } from "../src/hass";
import type { CompactUvIndexCardConfig } from "../src/types";

const hass: HomeAssistant = { locale: { language: "fi" }, states: {} };

async function editor(config: Partial<CompactUvIndexCardConfig> = {}): Promise<CompactUvIndexCardEditor> {
    const element = document.createElement("compact-uv-index-card-editor") as CompactUvIndexCardEditor;
    element.setConfig({ type: "custom:compact-uv-index-card", entity: "sensor.uv", ...config } as never);
    element.hass = hass;
    document.body.append(element);
    await element.updateComplete;
    return element;
}

type Form = HTMLElement & {
    schema: Array<Record<string, unknown>>;
    computeLabel: (entry: { name: string }) => string;
    computeHelper: (entry: { name: string }) => string | undefined;
};

function form(element: CompactUvIndexCardEditor): Form {
    const found = element.shadowRoot?.querySelector("ha-form");
    if (!found) {
        throw new Error("the editor rendered no form");
    }
    return found as Form;
}

function names(schema: Array<Record<string, unknown>>): string[] {
    return schema.flatMap((entry) =>
        Array.isArray(entry.schema) ? names(entry.schema as Array<Record<string, unknown>>) : [String(entry.name)],
    );
}

beforeEach(() => {
    document.body.innerHTML = "";
});

describe("the editor", () => {
    it("builds its form again for a new configuration or language, and not for a state change", async () => {
        const element = await editor();
        const first = form(element).schema;
        const layouts = () => JSON.stringify(form(element).schema.find((entry) => entry.name === "layout"));
        const finnish = layouts();
        element.hass = { ...hass, states: { "sensor.uv": { entity_id: "sensor.uv", state: "1", last_changed: "", attributes: {} } } };
        await element.updateComplete;
        expect(form(element).schema).toBe(first);
        element.setConfig({ type: "custom:compact-uv-index-card", entity: "sensor.uv", show_header: true } as never);
        await element.updateComplete;
        expect(names(form(element).schema)).toContain("title");
        element.hass = { ...hass, locale: { language: "en" } };
        await element.updateComplete;
        expect(layouts()).not.toBe(finnish);
    });

    it("has its fields in the order the card is read, in the viewer's language", async () => {
        const found = form(await editor());
        expect(names(found.schema)).toEqual([
            "layout",
            "show_header",
            "entity",
            "shown",
            "animate_sun",
            "border_colour",
            "tap_action",
            "hold_action",
            "double_tap_action",
        ]);
        expect(found.computeLabel({ name: "entity" })).toBe("UV-indeksin anturi");
        expect(found.computeHelper({ name: "animate_sun" })).toBe("Auringon säteet hehkuvat, kun aurinko on ylhäällä");
        expect(found.computeHelper({ name: "title" })).toContain("näytetään UV-indeksi.");
        expect(found.computeHelper({ name: "border_colour" })).toBeUndefined();
    });

    it("ticks the parts the card shows, and writes only what differs from the defaults", async () => {
        const base = { type: "custom:compact-uv-index-card", entity: "sensor.uv" };
        const data = formData({ ...base, show_level: false, show_peaks: true } as never);
        expect(data.shown).toEqual(["show_advice", "show_peaks"]);
        const element = await editor();
        const changes: CompactUvIndexCardConfig[] = [];
        element.addEventListener("config-changed", (event) => {
            changes.push((event as CustomEvent<{ config: CompactUvIndexCardConfig }>).detail.config);
        });
        const value = { ...data, shown: ["show_level", "show_hourly_chart"] };
        form(element).dispatchEvent(new CustomEvent("value-changed", { detail: { value } }));
        expect(changes).toEqual([{ ...base, show_advice: false, show_hourly_chart: true }]);
    });

    it("offers a chart's own settings only while the chart is shown", async () => {
        const charts = async (config: Partial<CompactUvIndexCardConfig>) =>
            names(form(await editor(config)).schema).filter((name) => name.includes("chart"));
        expect(await charts({ show_hourly_chart: true })).toEqual(["hourly_chart_hours", "hourly_chart_rows"]);
        expect(await charts({ show_daily_chart: true, show_hourly_chart: true })).toEqual([
            "daily_chart_days",
            "daily_chart_rows",
            "hourly_chart_hours",
            "hourly_chart_rows",
        ]);
    });

    it("offers a chart's rows as a choice, half a row included", async () => {
        const found = form(await editor({ show_daily_chart: true }));
        const rows = found.schema.find((entry) => entry.name === "daily_chart_rows") as {
            selector: { select: { options: Array<{ value: string }> } };
        };
        expect(rows.selector.select.options.map((option) => option.value)).toEqual(["0.5", "1", "2", "3"]);
        expect(formData({ type: "custom:compact-uv-index-card", entity: "sensor.uv", daily_chart_rows: 0.5 }).daily_chart_rows).toBe("0.5");
    });

    it("offers the header's title and icon only while the header is shown", async () => {
        expect(names(form(await editor()).schema)).not.toContain("title");
        const shown = names(form(await editor({ show_header: true })).schema);
        expect(shown.slice(shown.indexOf("show_header"), shown.indexOf("entity"))).toEqual(["show_header", "title", "icon"]);
    });

    it("leaves an emptied title or icon out, and keeps a blank title, which asks for none", async () => {
        const element = await editor({ show_header: true });
        const changes: CompactUvIndexCardConfig[] = [];
        element.addEventListener("config-changed", (event) => {
            changes.push((event as CustomEvent<{ config: CompactUvIndexCardConfig }>).detail.config);
        });
        const data = formData({ type: "custom:compact-uv-index-card", entity: "sensor.uv", show_header: true } as never);
        form(element).dispatchEvent(new CustomEvent("value-changed", { detail: { value: { ...data, title: " ", icon: "" } } }));
        expect(changes).toEqual([{ type: "custom:compact-uv-index-card", entity: "sensor.uv", show_header: true, title: " " }]);
    });

    it("leaves defaults and emptied options out of the configuration", async () => {
        const element = await editor({ daily_chart_days: 20 });
        const changes: CompactUvIndexCardConfig[] = [];
        element.addEventListener("config-changed", (event) => {
            changes.push((event as CustomEvent<{ config: CompactUvIndexCardConfig }>).detail.config);
        });
        form(element).dispatchEvent(
            new CustomEvent("value-changed", {
                detail: {
                    value: {
                        ...formData({ type: "custom:compact-uv-index-card", entity: "sensor.uv" } as never),
                        shown: ["show_level", "show_advice", "show_daily_chart"],
                        layout: "compact",
                        daily_chart_rows: "0.5",
                        hourly_chart_rows: "1",
                    },
                },
            }),
        );
        expect(changes).toEqual([
            { type: "custom:compact-uv-index-card", entity: "sensor.uv", show_daily_chart: true, layout: "compact", daily_chart_rows: 0.5 },
        ]);
    });

    it("sends an option the form can't show to the YAML editor", () => {
        const element = document.createElement("compact-uv-index-card-editor") as CompactUvIndexCardEditor;
        expect(() =>
            element.setConfig({ type: "custom:compact-uv-index-card", entity: "sensor.uv", daily_chart_days: "two" } as never),
        ).toThrow();
    });
});
