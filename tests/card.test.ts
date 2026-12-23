import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fitAdvice } from "../src/compact-uv-index-card";
import type { CompactUvIndexCard } from "../src/compact-uv-index-card";
import type { HomeAssistant } from "../src/hass";
import type { CompactUvIndexCardConfig } from "../src/types";

const UV = "sensor.example_uv_index";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What the recorder answers: the peak of each of the last days, and the readings of the last hours. */
interface Recorder {
    /** A day's peak, or null for a day the statistics have no hours of. */
    days?: Array<number | null>;
    points?: Array<[number, number]>;
    calls?: Array<Record<string, unknown>>;
}

function recorder({ days = [], points = [], calls = [] }: Recorder) {
    return async <T>(message: Record<string, unknown>): Promise<T> => {
        calls.push(message);
        const now = Date.now();
        if (message.type === "recorder/statistics_during_period") {
            // days[0] is today, days[1] yesterday, and so on.
            return { [UV]: days.map((max, ago) => ({ start: now - ago * DAY, max })) } as T;
        }
        // Like Home Assistant, the answer starts with the state in force at the start, stamped with the start's time.
        const start = Date.parse(String(message.start_time));
        const rows = points
            .map(([hoursAgo, value]) => ({ time: now - hoursAgo * HOUR, value }))
            .sort((one, other) => one.time - other.time);
        const before = rows.filter((row) => row.time < start).pop();
        const inside = rows.filter((row) => row.time >= start);
        const answer = [...(before ? [{ ...before, time: start }] : []), ...inside];
        return { [UV]: answer.map((row) => ({ s: String(row.value), lu: row.time / 1000 })) } as T;
    };
}

async function settled(element: CompactUvIndexCard): Promise<void> {
    await element.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
    await element.updateComplete;
}

function hass(uv = "5.4", language = "en", history: Recorder = {}): HomeAssistant {
    return {
        locale: { language },
        states: { [UV]: { entity_id: UV, state: uv, last_changed: "2026-06-22", attributes: { unit_of_measurement: "UV index" } } },
        callWS: recorder(history),
    };
}

async function card(state: HomeAssistant, config: Partial<CompactUvIndexCardConfig> = {}): Promise<CompactUvIndexCard> {
    const element = document.createElement("compact-uv-index-card") as CompactUvIndexCard;
    element.setConfig({ type: "custom:compact-uv-index-card", entity: UV, ...config } as never);
    element.hass = state;
    document.body.append(element);
    await element.updateComplete;
    return element;
}

function root(element: CompactUvIndexCard): ShadowRoot {
    if (!element.shadowRoot) {
        throw new Error("the card rendered nothing");
    }
    return element.shadowRoot;
}

/** The index and today's peak, as the figures show them. */
function texts(element: CompactUvIndexCard): string[] {
    const nodes = [...(root(element).querySelector(".value")?.childNodes ?? [])];
    const index = nodes.find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())?.textContent?.trim() ?? "";
    return [index, root(element).querySelector(".peak b")?.textContent?.trim() ?? ""];
}

/** What the card says in place of the gauge. */
function words(element: CompactUvIndexCard): string | undefined {
    return root(element).querySelector(".look-message-words")?.textContent?.trim();
}

beforeEach(() => {
    document.body.innerHTML = "";
    // Midsummer noon, so that the readings of the last hours are today's whenever the tests run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 22, 12, 0));
});

afterEach(() => {
    vi.useRealTimers();
});

describe("the gauge", () => {
    it("shows the index, its level and today's peak, with their labels", async () => {
        const element = await card(
            hass("5.4", "en", {
                points: [
                    [3, 2.5],
                    [1, 6.1],
                ],
            }),
        );
        await settled(element);
        expect(texts(element)).toEqual(["5.4", "6.1"]);
        expect(root(element).querySelector(".level")?.textContent).toBe("Moderate");
        expect(root(element).querySelector(".label")?.textContent).toBe("UV index");
        expect(root(element).querySelector(".peak .name")?.textContent).toBe("Today's peak");
    });

    it("shows a dash for today's peak until the readings are in", async () => {
        const element = await card(hass());
        expect(texts(element)).toEqual(["5.4", "—"]);
    });

    it("takes the live index as today's peak when it is the highest yet", async () => {
        const element = await card(hass("7.2", "en", { points: [[1, 6.1]] }));
        await settled(element);
        expect(texts(element)).toEqual(["7.2", "7.2"]);
    });

    it("shows dashes, no level and an empty sun while the sensor is unavailable", async () => {
        const element = await card(hass("unavailable"));
        await settled(element);
        expect(texts(element)).toEqual(["—", "—"]);
        expect(root(element).querySelector(".level")).toBeNull();
        expect(root(element).querySelectorAll(".ray.on")).toHaveLength(0);
        expect(root(element).querySelector(".disc")?.getAttribute("style")).toBe("");
    });

    it("keeps a peak that came between two reads of the history, also when the recorder hasn't written it by the next one", async () => {
        const calls: Array<Record<string, unknown>> = [];
        const element = await card(hass("4", "en", { points: [[1, 4]], calls }));
        await settled(element);
        const start = Date.now();
        const change = async (minutes: number, uv: string) => {
            vi.setSystemTime(start + minutes * 60_000);
            const entity = { ...element.hass!.states[UV]!, state: uv, last_changed: new Date().toISOString() };
            element.hass = { ...element.hass!, states: { ...element.hass!.states, [UV]: entity } };
            await settled(element);
            return texts(element);
        };
        expect(await change(5, "5.2")).toEqual(["5.2", "5.2"]);
        expect(await change(10, "4.6")).toEqual(["4.6", "5.2"]);
        expect(await change(14.95, "6.1")).toEqual(["6.1", "6.1"]);
        expect(calls).toHaveLength(1);
        expect(await change(15, "4.4")).toEqual(["4.4", "6.1"]);
        expect(calls).toHaveLength(2);
    });

    it("speaks Home Assistant's language whatever an old configuration asks for, and takes its outline colour", async () => {
        const element = await card(hass("5.4", "fi"), { language: "en", border_colour: "rgba(255,255,255,.1)" } as never);
        expect(root(element).querySelector(".label")?.textContent).toBe("UV-indeksi");
        expect(root(element).querySelector(".peak .name")?.textContent).toBe("Huippu tänään");
        expect(root(element).querySelector(".level")?.textContent).toBe("Kohtalainen");
        expect(texts(element)[0]).toBe("5,4");
        expect(root(element).querySelector("ha-card")?.getAttribute("style")).toContain("--uv-index-outline-color: rgba(255,255,255,.1)");
    });

    it("says so when the sensor isn't there", async () => {
        const element = await card(hass(), { entity: "sensor.gone" });
        expect(words(element)).toBe("Sensor not found");
        expect(root(element).querySelector(".look-ids")?.textContent?.trim()).toBe("sensor.gone");
        expect(root(element).querySelector(".look-beside, .look-header")).toBeNull();
        // As high as the card is with its sensor, so nothing around it moves.
        expect(root(element).querySelector("ha-card")?.getAttribute("style")).toBe("height: 184px");
    });

    it("keeps its header without its sensor, and has the icon beside the text in one row", async () => {
        const element = await card(hass(), { entity: "sensor.gone", layout: "compact", show_header: true, show_advice: false });
        expect(root(element).querySelector(".look-title")?.textContent).toBe("UV index");
        expect(root(element).querySelector(".look-beside")).not.toBeNull();
        expect(root(element).querySelector("ha-card")?.getAttribute("style")).toBe("height: 120px");
    });

    it("says so in a chart the recorder has nothing for, and not before it has answered", async () => {
        const charts = { show_daily_chart: true, show_hourly_chart: true };
        const said = (element: CompactUvIndexCard) =>
            [...root(element).querySelectorAll("compact-uv-index-chart")].map((chart) => chart.empty);
        const element = await card(hass("unavailable"), charts);
        expect(said(element)).toEqual(["", ""]);
        await settled(element);
        expect(said(element)).toEqual(["No data", "No data"]);
        const dark = await card(hass("0", "en", { days: [0, 0], points: [[1, 0]] }), charts);
        await settled(dark);
        expect(said(dark)).toEqual(["", ""]);
    });

    it("shows its picker stub with no UV index sensor as a hint, and asks for no history", async () => {
        const state = { ...hass(), states: {} };
        const calls = vi.fn();
        state.callWS = async <T>(message: Record<string, unknown>) => (calls(message), undefined as T);
        const stub = (customElements.get("compact-uv-index-card") as unknown as typeof CompactUvIndexCard).getStubConfig(state);
        expect(stub).toEqual({});
        const element = document.createElement("compact-uv-index-card") as CompactUvIndexCard;
        element.setConfig({ type: "custom:compact-uv-index-card", ...stub } as never);
        element.hass = state;
        document.body.append(element);
        await settled(element);
        expect(words(element)).toBe("Select a sensor in the card's settings");
        expect(calls).not.toHaveBeenCalled();
    });

    it("refuses a sensor that isn't an entity id", () => {
        const element = document.createElement("compact-uv-index-card") as CompactUvIndexCard;
        expect(() => element.setConfig({ type: "custom:compact-uv-index-card", entity: ["sensor.uv"] } as never)).toThrow();
    });

    it("refuses a chart length that isn't a number", () => {
        const element = document.createElement("compact-uv-index-card") as CompactUvIndexCard;
        expect(() =>
            element.setConfig({ type: "custom:compact-uv-index-card", entity: UV, hourly_chart_hours: "a day" } as never),
        ).toThrow();
    });
});

describe("the sun", () => {
    it("lights a ray for each step of the rounded index, each in its own level's colour", async () => {
        const rays = [...root(await card(hass("5.4"))).querySelectorAll(".ray.on")];
        expect(rays).toHaveLength(5);
        expect(rays[0].getAttribute("style")).toContain("--uv-index-low-color");
        expect(rays[4].getAttribute("style")).toContain("--uv-index-moderate-color");
    });

    it("fills its disc with the level's colour while the sun is up, and leaves it empty at night", async () => {
        expect(
            root(await card(hass("8.2")))
                .querySelector(".disc")
                ?.getAttribute("style"),
        ).toContain("--uv-index-very-high-color");
        expect(
            root(await card(hass("0.2")))
                .querySelector(".disc")
                ?.getAttribute("style"),
        ).toContain("--uv-index-low-color");
        expect(
            root(await card(hass("0")))
                .querySelector(".disc")
                ?.getAttribute("style"),
        ).toBe("");
    });

    it("glows while the sun is up, unless told not to", async () => {
        expect(root(await card(hass("5.4"))).querySelectorAll(".glow")).toHaveLength(5);
        expect(root(await card(hass("5.4"), { animate_sun: false })).querySelectorAll(".glow")).toHaveLength(0);
        expect(root(await card(hass("0"))).querySelectorAll(".glow")).toHaveLength(0);
    });

    it("lights the rays like a clock, the first at one o'clock and the twelfth at the top", async () => {
        const rays = [...root(await card(hass("12"))).querySelectorAll(".ray")];
        const at = (ray: Element, axis: "x1" | "y1") => Number(ray.getAttribute(axis));
        expect(at(rays[0], "x1")).toBeGreaterThan(50);
        expect(at(rays[0], "y1")).toBeLessThan(50);
        expect(at(rays[11], "x1")).toBeCloseTo(50);
        expect(at(rays[11], "y1")).toBeLessThan(50);
    });
});

describe("the level", () => {
    it("lights a bar for each level reached, unless told not to", async () => {
        const element = await card(hass("6.6"));
        const bars = root(element).querySelector(".levels");
        expect(bars?.getAttribute("title")).toBe("High");
        expect([...(bars?.querySelectorAll("i") ?? [])].filter((bar) => bar.getAttribute("style") !== "")).toHaveLength(3);
        const plain = await card(hass("6.6"), { show_level: false });
        expect(root(plain).querySelector(".levels")).toBeNull();
        expect(root(plain).querySelector(".level")).toBeNull();
    });

    it("says whether protection is needed at every level, unless told not to", async () => {
        const advice = async (uv: string, config: Partial<CompactUvIndexCardConfig> = {}) =>
            root(await card(hass(uv), config))
                .querySelector(".advice .shown")
                ?.textContent?.trim();
        expect(await advice("2.4")).toBe("No protection needed.");
        expect(await advice("2.6")).toBe("Protect yourself around midday.");
        expect(await advice("8.1")).toBe("Avoid the midday sun.");
        expect(await advice("8.1", { show_advice: false })).toBeUndefined();
    });

    it("keeps the advice's room with every wording unseen under the one shown, also without a reading", async () => {
        const lines = (element: CompactUvIndexCard) => [...root(element).querySelectorAll(".advice .line")];
        const element = await card(hass("5.4"));
        expect(lines(element)).toHaveLength(3);
        expect(lines(element).filter((line) => line.getAttribute("aria-hidden") === "true")).toHaveLength(2);
        const down = await card(hass("unavailable"));
        expect(lines(down)).toHaveLength(3);
        expect(root(down).querySelector(".advice .shown")).toBeNull();
    });

    it("reads the level and the rays from the index as it is shown", async () => {
        const element = await card(hass("2.46"));
        expect(texts(element)[0]).toBe("2.5");
        expect(root(element).querySelector(".level")?.textContent).toBe("Moderate");
        expect(root(element).querySelectorAll(".ray.on")).toHaveLength(3);
    });
});

describe("the header", () => {
    const header = (element: CompactUvIndexCard) => root(element).querySelector(".look-header");
    const icon = (element: CompactUvIndexCard) => (header(element)?.querySelector("ha-icon") as { icon?: string } | null)?.icon;

    it("is left out unless it is asked for, and the index is then named above its number", async () => {
        const element = await card(hass("5.4", "en"));
        expect(header(element)).toBeNull();
        expect(root(element).querySelector(".label")?.textContent).toBe("UV index");
        expect(root(element).querySelector(".unit")).toBeNull();
    });

    it("has the card's own title and no icon when none are given, and names the index after its number", async () => {
        const element = await card(hass("5.4", "en"), { show_header: true });
        expect(header(element)?.querySelector(".look-title")?.textContent).toBe("UV index");
        expect(header(element)?.querySelector(".look-disc")).toBeNull();
        expect(root(element).querySelector(".label")).toBeNull();
        expect(root(element).querySelector(".unit")?.textContent).toBe("UVI");
        expect(texts(element)[0]).toBe("5.4");
    });

    it("takes a title and an icon of its own, and only the icon with a blank title", async () => {
        const own = await card(hass("5.4", "en"), { show_header: true, title: "Sun", icon: "mdi:beach" });
        expect(header(own)?.querySelector(".look-title")?.textContent).toBe("Sun");
        expect(icon(own)).toBe("mdi:beach");
        const blank = await card(hass("5.4", "en"), { show_header: true, title: " ", icon: "mdi:beach" });
        expect(header(blank)?.querySelector(".look-title")).toBeNull();
        expect(icon(blank)).toBe("mdi:beach");
    });

    it("shows a title given as a bare number", async () => {
        const element = await card(hass("5.4", "en"), { show_header: true, title: 2026 } as never);
        expect(header(element)?.querySelector(".look-title")?.textContent).toBe("2026");
    });

    it("is left out, its row too, with a blank title and no icon", async () => {
        const element = await card(hass("5.4", "en"), { show_header: true, title: " " });
        expect(header(element)).toBeNull();
        expect(element.getGridOptions().rows).toBe(3);
        expect(root(element).querySelector(".label")?.textContent).toBe("UV index");
    });

    it("names the index after its number only in the normal layout", async () => {
        const element = await card(hass("5.4", "en"), { show_header: true, layout: "compact" });
        expect(root(element).querySelector(".unit")).toBeNull();
    });
});

describe("the size of the card", () => {
    const everything = { show_peaks: true, show_daily_chart: true, show_hourly_chart: true };

    it.each([
        ["normal", {}, { columns: 12, rows: 3, min_columns: 9, max_columns: 12, min_rows: 3, max_rows: 3 }],
        ["compact", {}, { columns: 6, rows: 2, min_columns: 6, max_columns: 9, min_rows: 2, max_rows: 2 }],
        ["upright", {}, { columns: 4, rows: 4, min_columns: 4, max_columns: 5, min_rows: 4, max_rows: 4 }],
        ["normal", { show_advice: false }, { columns: 12, rows: 2, min_columns: 9, max_columns: 12, min_rows: 2, max_rows: 2 }],
        ["compact", { show_advice: false }, { columns: 6, rows: 1, min_columns: 6, max_columns: 9, min_rows: 1, max_rows: 1 }],
    ])("has one height in rows and its layout's own widths, in the %s layout with %o", async (layout, config, options) => {
        expect((await card(hass(), { layout, ...config } as never)).getGridOptions()).toEqual(options);
    });

    it.each([
        ["a row for the peaks and for each chart", "normal", everything, 6],
        ["a chart's own rows", "normal", { ...everything, daily_chart_rows: 3, hourly_chart_rows: 2 }, 9],
        ["half rows summed and rounded up", "compact", { ...everything, daily_chart_rows: 0.5, hourly_chart_rows: 0.5 }, 4],
        ["half a row and a whole one as two", "upright", { ...everything, daily_chart_rows: 0.5 }, 7],
        ["half rows in the normal layout too", "normal", { ...everything, daily_chart_rows: 0.5, hourly_chart_rows: 0.5 }, 5],
        ["a header as one more row", "compact", { ...everything, show_header: true }, 6],
        ["a chart in pixels by its height and its gap", "normal", { ...everything, daily_chart_height: 54, hourly_chart_height: 54 }, 6],
        ["a chart in pixels over its rows", "normal", { ...everything, daily_chart_rows: 3, daily_chart_height: 54 }, 6],
        [
            "a tall chart in pixels as the rows it reaches",
            "normal",
            { ...everything, show_hourly_chart: false, daily_chart_height: 120 },
            7,
        ],
    ])("adds %s", async (_name, layout, config, rows) => {
        expect((await card(hass(), { layout, ...config } as never)).getGridOptions().rows).toBe(rows);
    });

    it.each([
        ["a sections view", "grid", {}, "height: 248px", "flex: 1 1 0"],
        ["a sections view with automatic rows", "grid", { grid_options: { rows: "auto" } }, "height: 248px", "flex: 1 1 0"],
        ["a masonry view", undefined, {}, "height: 248px", "flex: 1 1 0"],
        ["a sections view and a chart in pixels", "grid", { daily_chart_height: 70 }, "height: 312px", "flex: none; height: 70px"],
        ["a masonry view and a chart in pixels", undefined, { daily_chart_height: 70 }, "height: auto", "flex: none; height: 70px"],
    ])(
        "takes its rows' height itself, or its parts' with a chart in pixels outside a sections view, in %s",
        async (_name, layout, extra, height, chart) => {
            const element = document.createElement("compact-uv-index-card") as CompactUvIndexCard;
            element.setConfig({ type: "custom:compact-uv-index-card", entity: UV, show_daily_chart: true, ...extra } as never);
            element.hass = hass();
            element.layout = layout;
            document.body.append(element);
            await element.updateComplete;
            const style = root(element).querySelector("ha-card")?.getAttribute("style") ?? "";
            expect(style.split("; ").find((part) => part.startsWith("height")) ?? "").toBe(height);
            expect(root(element).querySelector(".daily-chart")?.getAttribute("style")).toBe(chart);
        },
    );

    it("gives a chart on rows its rows' own height beside one in pixels outside a sections view", async () => {
        const element = await card(hass(), {
            show_daily_chart: true,
            show_hourly_chart: true,
            hourly_chart_rows: 2,
            daily_chart_height: 70,
        });
        expect(root(element).querySelector(".hourly-chart")?.getAttribute("style")).toBe("flex: none; height: 120px");
    });

    it("lets the gaps take the spare room only when no chart grows", async () => {
        const loose = async (config: Partial<CompactUvIndexCardConfig>) =>
            root(await card(hass(), config))
                .querySelector(".content")
                ?.classList.contains("loose");
        expect(await loose({})).toBe(true);
        expect(await loose({ show_daily_chart: true })).toBe(false);
        expect(await loose({ show_daily_chart: true, daily_chart_height: 60 })).toBe(true);
    });

    it("refuses a layout, a chart's rows or a chart's height it can't use", () => {
        const element = document.createElement("compact-uv-index-card") as CompactUvIndexCard;
        const set = (config: Record<string, unknown>) => () =>
            element.setConfig({ type: "custom:compact-uv-index-card", entity: UV, ...config } as never);
        expect(set({ layout: "wide" })).toThrow();
        expect(set({ daily_chart_rows: 4 })).toThrow();
        expect(set({ hourly_chart_rows: 1.5 })).toThrow();
        expect(set({ daily_chart_height: 0 })).toThrow();
        expect(set({ hourly_chart_height: "60" })).toThrow();
        expect(set({ layout: "upright", daily_chart_rows: 0.5, hourly_chart_height: 60 })).not.toThrow();
    });

    /** A card's inside whose content is `needed(lines)` high when its advice is cut to that many lines. */
    function inside(height: number, needed: (lines: number | undefined) => number, cut: boolean) {
        const content = document.createElement("div");
        content.innerHTML = `<div class="advice"><div class="line shown"><span class="cut"> Avoid the midday sun. </span></div></div>`;
        const advice = content.querySelector<HTMLElement>(".advice") as HTMLElement;
        const lines = () => {
            const value = advice.style.getPropertyValue("--advice-lines");
            return value === "" ? undefined : Number(value);
        };
        Object.defineProperty(content, "clientHeight", { get: () => height });
        Object.defineProperty(content, "scrollHeight", { get: () => needed(lines()) });
        const shown = content.querySelector(".cut") as HTMLElement;
        Object.defineProperty(shown, "clientHeight", { get: () => 18 });
        Object.defineProperty(shown, "scrollHeight", { get: () => (cut ? 54 : 18) });
        return { content, advice, lines };
    }

    it("leaves an advice that fits alone", () => {
        const { content, advice, lines } = inside(184, () => 184, false);
        advice.style.setProperty("--advice-lines", "2");
        advice.title = "old";
        fitAdvice(content);
        expect(lines()).toBeUndefined();
        expect(advice.hasAttribute("title")).toBe(false);
    });

    it("cuts an advice too long for the card's rows line by line, with the whole text as its tooltip", () => {
        const { content, advice, lines } = inside(184, (count) => 130 + (count ?? 5) * 18, true);
        fitAdvice(content);
        expect(lines()).toBe(3);
        expect(advice.title).toBe("Avoid the midday sun.");
    });
});

describe("tapping, holding and double tapping", () => {
    let actions: string[];
    const listen = (element: CompactUvIndexCard) =>
        element.addEventListener("hass-action", (event) => {
            actions.push((event as CustomEvent<{ action: string }>).detail.action);
        });
    const part = (element: CompactUvIndexCard, name = "gauge") => root(element).querySelector(`.${name}`) as HTMLElement;

    beforeEach(() => {
        actions = [];
        vi.useFakeTimers();
    });

    it("hands a tap to Home Assistant at once, with the card configuration", async () => {
        const element = await card(hass());
        let detail: { config?: CompactUvIndexCardConfig } = {};
        element.addEventListener("hass-action", (event) => {
            detail = (event as CustomEvent).detail;
        });
        part(element).click();
        expect(detail.config?.entity).toBe(UV);
    });

    it("has the sun with its figures, the advice and the peaks as buttons that the keyboard can press", async () => {
        const element = await card(hass(), { show_peaks: true });
        listen(element);
        for (const name of ["gauge", "advice", "peaks"]) {
            expect(part(element, name).getAttribute("role")).toBe("button");
            expect(part(element, name).getAttribute("tabindex")).toBe("0");
            part(element, name).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        }
        expect(actions).toEqual(["tap", "tap", "tap"]);
        expect(part(element).getAttribute("aria-label")).toBe("UV index 5.4, Moderate, Today's peak —");
        expect(part(element, "advice").getAttribute("aria-label")).toBe("Protect yourself around midday.");
        expect(root(element).querySelector("ha-card")?.hasAttribute("role")).toBe(false);
    });

    it("has no buttons when no gesture does anything, and has them for a hold alone", async () => {
        const none = { action: "none" };
        expect(part(await card(hass(), { tap_action: none })).hasAttribute("role")).toBe(false);
        expect(part(await card(hass(), { tap_action: none, hold_action: { action: "more-info" } })).getAttribute("role")).toBe("button");
    });

    it("doesn't take a right-click for a hold", async () => {
        const element = await card(hass(), { hold_action: { action: "more-info" } });
        listen(element);
        part(element).dispatchEvent(new PointerEvent("pointerdown", { button: 2 }));
        vi.advanceTimersByTime(600);
        expect(actions).toEqual([]);
    });

    it("tells a hold from a tap when it has a hold action", async () => {
        const element = await card(hass(), { hold_action: { action: "more-info" } });
        listen(element);
        const gauge = part(element);
        gauge.dispatchEvent(new PointerEvent("pointerdown", { button: 0 }));
        vi.advanceTimersByTime(600);
        gauge.dispatchEvent(new Event("pointerup"));
        gauge.click();
        expect(actions).toEqual(["hold"]);
    });

    it("tells a double tap from two taps when it has a double tap action", async () => {
        const element = await card(hass(), { double_tap_action: { action: "toggle" } });
        listen(element);
        const gauge = part(element);
        gauge.click();
        gauge.click();
        vi.advanceTimersByTime(300);
        expect(actions).toEqual(["double_tap"]);

        gauge.click();
        vi.advanceTimersByTime(300);
        expect(actions).toEqual(["double_tap", "tap"]);
    });
});

describe("what the recorder adds", () => {
    const thirtyDays = (peak: number) => Array.from({ length: 30 }, (_, ago) => (ago === 10 ? peak : ago === 3 ? 4.8 : 1));
    const extras = (element: CompactUvIndexCard) =>
        [...root(element).querySelectorAll(".past")].map(
            (node) => `${node.querySelector(".name")?.textContent} ${node.querySelector("b")?.textContent}`,
        );

    it("shows the peak of yesterday and of the last 7 and 30 days, today's from today's readings", async () => {
        const element = await card(hass("5.4", "en", { days: thirtyDays(7.6), points: [[1, 6.1]] }), {
            show_peaks: true,
        });
        await settled(element);
        // Today peaks at 6.1, three days ago at 4.8 and ten days ago at 7.6; the rest are 1.
        expect(extras(element)).toEqual(["Yesterday 1", "Past 7 days 6.1", "Past 30 days 7.6"]);
    });

    it("asks only for today's readings when no option needs the days", async () => {
        const calls: Array<Record<string, unknown>> = [];
        const element = await card(hass("5.4", "en", { calls }));
        await settled(element);
        expect(calls.map((call) => call.type)).toEqual(["history/history_during_period"]);
    });

    it("asks again after midnight rather than put today's peak on yesterday", async () => {
        const calls: Array<Record<string, unknown>> = [];
        const yesterday = (element: CompactUvIndexCard) => root(element).querySelector(".past b")?.textContent;
        // Four minutes, well inside the refresh interval, so only the change of day can make it ask again.
        vi.setSystemTime(new Date(2026, 5, 22, 23, 58));
        const element = await card(hass("0", "en", { days: [6.2, 3], calls }), { show_peaks: true });
        await settled(element);
        expect(yesterday(element)).toBe("3");
        vi.setSystemTime(new Date(2026, 5, 23, 0, 2));
        element.hass = hass("0", "en", { days: [0, 6.2], calls });
        await settled(element);
        expect(yesterday(element)).toBe("6.2");
        expect(calls).toHaveLength(4);
    });

    it("asks again after midnight while the sensor stays the same, with the peaks and without", async () => {
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        vi.setSystemTime(new Date(2026, 5, 22, 23, 58));
        const withPeaks = await card(hass("0", "en", { days: [6.2, 3], points: [[1, 6.2]] }), { show_peaks: true });
        const alone = await card(hass("0", "en", { points: [[1, 6.2]] }));
        await settled(withPeaks);
        await settled(alone);
        expect(root(withPeaks).querySelector(".past b")?.textContent).toBe("3");
        expect(texts(alone)[1]).toBe("6.2");
        withPeaks.hass = { ...withPeaks.hass, callWS: recorder({ days: [0, 6.2], points: [[1, 6.2]] }) } as HomeAssistant;
        vi.advanceTimersByTime(3 * 60_000);
        await settled(withPeaks);
        await settled(alone);
        expect(root(withPeaks).querySelector(".past b")?.textContent).toBe("6.2");
        expect(texts(alone)[1]).toBe("0");
    });

    it("asks again for a new day at most once a minute, even while the recorder keeps failing", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.setSystemTime(new Date(2026, 5, 22, 23, 59, 30));
        const element = await card(hass("0", "en", { days: [6.2, 3] }), { show_peaks: true });
        await settled(element);
        const asked = vi.fn(() => Promise.reject(new Error("no recorder")));
        const read = async (index: string) => {
            element.hass = { ...hass(index), callWS: asked } as HomeAssistant;
            await settled(element);
        };
        // Past midnight, but within a minute of the last ask.
        vi.setSystemTime(new Date(2026, 5, 23, 0, 0, 10));
        await read("0.1");
        expect(asked).not.toHaveBeenCalled();
        // A minute on, once for the days and once for the readings, and not again on every new reading.
        vi.setSystemTime(new Date(2026, 5, 23, 0, 0, 40));
        for (const index of ["0.2", "0.3", "0.4"]) {
            await read(index);
        }
        expect(asked).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });

    it("asks again when it comes back to the page after a while", async () => {
        const calls: Array<Record<string, unknown>> = [];
        const element = await card(hass("5.4", "en", { days: [5.4, 3], calls }), { show_peaks: true });
        await settled(element);
        element.remove();
        vi.setSystemTime(new Date(2026, 5, 22, 12, 20));
        document.body.append(element);
        await settled(element);
        expect(calls).toHaveLength(4);
    });

    it("asks again for a configuration changed while it was asking", async () => {
        const calls: Array<Record<string, unknown>> = [];
        const element = await card(hass("5.4", "en", { days: [5.4, 4.2], calls }), { show_daily_chart: true });
        element.setConfig({ type: "custom:compact-uv-index-card", entity: UV, show_daily_chart: true, show_peaks: true });
        await settled(element);
        await settled(element);
        expect(calls).toHaveLength(4);
        expect(root(element).querySelector(".past b")?.textContent).toBe("4.2");
    });

    it("opens nothing from a chart, which is for pointing at", async () => {
        const element = await card(hass("5.4", "en", { days: [5.4, 4.2] }), {
            show_daily_chart: true,
            hold_action: { action: "more-info" },
        });
        await settled(element);
        const actions: string[] = [];
        element.addEventListener("hass-action", (event) => actions.push((event as CustomEvent<{ action: string }>).detail.action));
        const plot = root(element).querySelector(".daily-chart")?.shadowRoot?.querySelector(".look-plot") as HTMLElement;
        vi.useFakeTimers();
        plot.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true, button: 0, clientX: 10 }));
        vi.advanceTimersByTime(600);
        plot.click();
        expect(actions).toEqual([]);
    });

    it("draws the days as bars and the hours as a line, as long as asked, in their levels' colours", async () => {
        const element = await card(
            hass("5.4", "en", {
                days: thirtyDays(7.6),
                points: [
                    [30, 1],
                    [5, 3.2],
                    [2, 6.1],
                ],
            }),
            {
                show_daily_chart: true,
                daily_chart_days: 7,
                show_hourly_chart: true,
                hourly_chart_hours: 12,
            },
        );
        await settled(element);
        type Chart = HTMLElement & { items: Array<{ time: number; value: number; colour: string }>; heading: string };
        const daily = root(element).querySelector(".daily-chart") as Chart;
        const hourly = root(element).querySelector(".hourly-chart") as Chart;
        expect(daily.items).toHaveLength(7);
        expect(daily.heading).toBe("Daily peak, last 7 days");
        // Today's bar is today's peak, high, not the statistics' last full hour.
        expect(daily.items[6]).toMatchObject({ value: 6.1, colour: expect.stringContaining("--uv-index-high-color") });
        // The reading in force 12 hours ago starts the line at its start, then the readings since and the live index.
        expect(hourly.items.map((item) => item.value)).toEqual([1, 3.2, 6.1, 5.4]);
        expect(hourly.items[0].time).toBe(Date.now() - 12 * HOUR);
        expect(hourly.heading).toBe("UV index, last 12 h");
    });

    it("leaves the recent peaks empty for a sensor without statistics, rather than pass today's off as theirs", async () => {
        const element = await card(hass("5.4", "en", { points: [[1, 6.1]] }), { show_peaks: true });
        await settled(element);
        const amounts = [...root(element).querySelectorAll(".past b")].map((node) => node.textContent);
        expect(amounts).toEqual(["—", "—", "—"]);
        expect(texts(element)[1]).toBe("6.1");
    });

    it("keeps a day without any reading unknown, not zero", async () => {
        const element = await card(hass("unavailable", "en", { days: [null, 4.2] }), { show_daily_chart: true, daily_chart_days: 2 });
        await settled(element);
        const daily = root(element).querySelector(".daily-chart") as HTMLElement & {
            items: Array<{ value: number | null; label: () => string }>;
        };
        expect(daily.items.map((item) => item.value)).toEqual([4.2, null]);
        expect(daily.items[1].label()).toMatch(/—$/);
    });

    it("keeps the peaks it has when a later read fails", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const element = await card(hass("5.4", "en", { days: [5.4, 4.2] }), { show_peaks: true });
        await settled(element);
        vi.setSystemTime(new Date(2026, 5, 22, 12, 20));
        element.hass = { ...hass("5.5"), callWS: () => Promise.reject(new Error("no recorder")) } as HomeAssistant;
        await settled(element);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(root(element).querySelector(".past b")?.textContent).toBe("4.2");
        warn.mockRestore();
    });

    it("takes the live index as today's peak and warns when the recorder doesn't answer", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const failing = { ...hass("5.4"), callWS: () => Promise.reject(new Error("no recorder")) };
        const element = await card(failing as HomeAssistant, { show_peaks: true });
        await settled(element);
        expect(texts(element)).toEqual(["5.4", "5.4"]);
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });
});

describe("the layouts' texts", () => {
    const everything = { show_peaks: true, show_daily_chart: true, show_hourly_chart: true };
    const names = (element: CompactUvIndexCard) => [...root(element).querySelectorAll(".past .name")].map((node) => node.textContent);
    const chart = (element: CompactUvIndexCard, name: string) =>
        root(element).querySelector(`.${name}-chart`) as HTMLElement & { heading: string; caption: boolean };

    it("are the long ones in the normal layout, with the charts' headings inside the plots", async () => {
        const element = await card(hass("5.4", "fi", { days: [1, 2, 3, 4, 5, 6, 7, 8] }), everything);
        await settled(element);
        expect(names(element)).toEqual(["Eilen", "7 päivää", "30 päivää"]);
        expect(chart(element, "daily").heading).toBe("Päivän huippu, 14 pv");
        expect(chart(element, "hourly").heading).toBe("UV-indeksi, 24 h");
        expect(chart(element, "daily").caption).toBe(false);
        expect(root(element).querySelector(".peak .name")?.textContent).toBe("Huippu tänään");
        expect(root(element).querySelector(".label")?.textContent).toBe("UV-indeksi");
    });

    it("are the short ones in the compact layout, which has no label and no level name", async () => {
        const element = await card(hass("5.4", "fi", { days: [1, 2, 3, 4, 5, 6, 7, 8] }), { ...everything, layout: "compact" });
        await settled(element);
        expect(names(element)).toEqual(["Eilen", "7 pv", "30 pv"]);
        expect(chart(element, "daily").heading).toBe("Huippu, 14 pv");
        expect(chart(element, "hourly").heading).toBe("UV, 24 h");
        expect(chart(element, "hourly").caption).toBe(false);
        expect(root(element).querySelector(".peak .name")?.textContent).toBe("Huippu");
        expect(root(element).querySelector(".label")).toBeNull();
        expect(root(element).querySelector(".level")).toBeNull();
        expect(root(element).querySelector(".levels")).not.toBeNull();
    });

    it("are the short ones in the upright layout, with the charts' headings as captions under the plots", async () => {
        const element = await card(hass("5.4", "fi", { days: [1, 2, 3, 4, 5, 6, 7, 8] }), { ...everything, layout: "upright" });
        await settled(element);
        expect(names(element)).toEqual(["Eilen", "7 pv", "30 pv"]);
        expect(chart(element, "daily").caption).toBe(true);
        expect(root(element).querySelector(".peak .name")?.textContent).toBe("Huippu");
        expect(root(element).querySelector(".level")?.textContent).toBe("Kohtalainen");
        expect(root(element).querySelector(".label")).toBeNull();
    });

    it("hold the peaks' and the charts' places with dashes and empty plots until the recorder has answered", async () => {
        const element = await card({ ...hass(), callWS: () => new Promise(() => {}) }, everything);
        expect([...root(element).querySelectorAll(".past b")].map((node) => node.textContent)).toEqual(["—", "—", "—"]);
        expect(root(element).querySelector(".daily-chart")).not.toBeNull();
        expect(root(element).querySelector(".hourly-chart")).not.toBeNull();
    });
});
