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
    it("offers every option, in the viewer's language", async () => {
        const found = form(await editor());
        expect(names(found.schema)).toEqual([
            "entity",
            "layout",
            "show_header",
            "animate_sun",
            "show_level",
            "show_advice",
            "show_peaks",
            "border_colour",
            "show_daily_chart",
            "show_hourly_chart",
            "tap_action",
            "hold_action",
            "double_tap_action",
        ]);
        expect(found.computeLabel({ name: "entity" })).toBe("UV-indeksin anturi");
        expect(found.computeHelper({ name: "animate_sun" })).toBe("Auringon säteet hehkuvat, kun aurinko on ylhäällä.");
        expect(found.computeHelper({ name: "show_advice" })).toBeUndefined();
        expect(found.computeHelper({ name: "border_colour" })).toBeUndefined();
    });

    it("offers a chart's own settings under its toggle, in one column, only while the chart is shown", async () => {
        const found = form(await editor({ show_hourly_chart: true }));
        expect(names(found.schema).filter((name) => name.includes("chart"))).toEqual([
            "show_daily_chart",
            "show_hourly_chart",
            "hourly_chart_hours",
            "hourly_chart_rows",
        ]);
        const both = form(await editor({ show_daily_chart: true, show_hourly_chart: true }));
        expect(names(both.schema).filter((name) => name.includes("chart"))).toEqual([
            "show_daily_chart",
            "daily_chart_days",
            "daily_chart_rows",
            "show_hourly_chart",
            "hourly_chart_hours",
            "hourly_chart_rows",
        ]);
        expect(JSON.stringify(both.schema)).not.toContain('"grid"');
    });

    it("offers half a row for a chart in every layout", async () => {
        const rows = (found: Form) => {
            const entry = names(found.schema).includes("daily_chart_rows")
                ? (JSON.parse(JSON.stringify(found.schema)) as Array<Record<string, unknown>>)
                : [];
            const flat = (entries: Array<Record<string, unknown>>): Array<Record<string, unknown>> =>
                entries.flatMap((each) => (Array.isArray(each.schema) ? flat(each.schema as Array<Record<string, unknown>>) : [each]));
            const select = flat(entry).find((each) => each.name === "daily_chart_rows") as {
                selector: { select: { options: Array<{ value: string }> } };
            };
            return select.selector.select.options.map((option) => option.value);
        };
        expect(rows(form(await editor({ show_daily_chart: true })))).toEqual(["0.5", "1", "2", "3"]);
        expect(rows(form(await editor({ show_daily_chart: true, layout: "compact" })))).toEqual(["0.5", "1", "2", "3"]);
        expect(
            formData({ type: "custom:compact-uv-index-card", entity: "sensor.uv", daily_chart_rows: 0.5 } as never).daily_chart_rows,
        ).toBe("0.5");
    });

    it("offers the header's title and icon only while the header is shown", async () => {
        expect(names(form(await editor()).schema)).not.toContain("title");
        const shown = names(form(await editor({ show_header: true })).schema);
        expect(shown.slice(shown.indexOf("show_header"), shown.indexOf("animate_sun"))).toEqual([
            "show_header",
            "title",
            "show_icon",
            "icon",
        ]);
        expect(names(form(await editor({ show_header: true, show_icon: false })).schema)).not.toContain("icon");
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
                        show_daily_chart: true,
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
