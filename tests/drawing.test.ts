import { describe, expect, it } from "vitest";

import { MARKS, indexAt, lineOf, stepsShown } from "../src/chart";
import type { CompactUvIndexChart } from "../src/chart";
import { adviceOf, levelOf, roundedIndex } from "../src/levels";
import { litRays } from "../src/sun";

describe("the levels", () => {
    it("follow the WHO's steps on the rounded index", () => {
        const levels = [0, 2.4, 2.5, 5.4, 5.5, 7.4, 7.5, 10.4, 10.5, 14].map((value) => levelOf(value));
        expect(levels).toEqual(["low", "low", "moderate", "moderate", "high", "high", "very_high", "very_high", "extreme", "extreme"]);
        expect(levelOf(null)).toBeNull();
    });

    it("never go below zero, whatever a sensor reports", () => {
        expect(roundedIndex(-0.4)).toBe(0);
        expect(levelOf(-3)).toBe("low");
    });

    it("advise nothing below 3, protection from 3 on and avoiding the sun from 8 on", () => {
        expect(["low", "moderate", "high", "very_high", "extreme"].map((level) => adviceOf(level as never))).toEqual([
            "none",
            "protect",
            "protect",
            "avoid",
            "avoid",
        ]);
        expect(adviceOf(null)).toBeNull();
    });
});

describe("the rays", () => {
    it("light one for each step of the rounded index, twelve at most", () => {
        expect([null, 0, 0.4, 0.5, 5.4, 11.6, 15].map((value) => litRays(value))).toEqual([0, 0, 0, 1, 5, 12, 12]);
    });
});

describe("pointing at a chart", () => {
    const items = [0, 10, 20].map((time) => ({ time, value: 1, colour: "", label: "" }));

    it("picks the bar in that slot", () => {
        expect(indexAt("bars", items, 0.1, 0, 0)).toBe(0);
        expect(indexAt("bars", items, 0.5, 0, 0)).toBe(1);
        expect(indexAt("bars", items, 0.99, 0, 0)).toBe(2);
    });

    it("picks the latest reading at that moment of a line", () => {
        expect(indexAt("line", items, 0.45, 0, 30)).toBe(1);
        expect(indexAt("line", items, 0.9, 0, 30)).toBe(2);
    });
});

describe("the marker lines", () => {
    it("are where the colour changes, half below each of the WHO's steps", () => {
        for (const step of MARKS) {
            expect(levelOf(lineOf(step) - 0.01)).not.toBe(levelOf(lineOf(step)));
            expect(lineOf(step)).toBe(step - 0.5);
        }
    });

    it.each([
        [3, 44, [3]],
        [5.4, 44, [3]],
        [5.5, 44, [3, 6]],
        [9, 44, [3, 8]],
        [9, 120, [3, 6, 8]],
        [12, 44, [6, 11]],
        [12, 24, [6]],
        [12, 160, [3, 6, 8, 11]],
        [60, 44, []],
    ])("show the steps the chart reaches, apart enough for their values, at a top of %s in a plot %s px high", (top, height, steps) => {
        expect(stepsShown(top, height)).toEqual(steps);
    });
});

describe("the chart's axis", () => {
    async function chart(values: number[], language: string): Promise<ShadowRoot> {
        const element = document.createElement("compact-uv-index-chart") as CompactUvIndexChart;
        element.kind = "bars";
        element.floor = 3;
        element.language = language;
        element.items = values.map((value, index) => ({ time: index, value, colour: "#000", label: "" }));
        document.body.append(element);
        await element.updateComplete;
        return element.shadowRoot as ShadowRoot;
    }

    it("labels each line with its step, inside the plot at the line's height", async () => {
        const root = await chart([2, 9], "fi");
        const labels = [...root.querySelectorAll<HTMLElement>(".plot .value")];
        const lines = [...root.querySelectorAll<HTMLElement>(".plot .mark")];
        expect(labels.map((label) => label.textContent)).toEqual(["3", "8"]);
        const at = (element: HTMLElement) => parseFloat(element.style.getPropertyValue("--at"));
        expect(labels.map(at)).toEqual(lines.map(at));
        expect(labels.map(at).every((share) => share > 0 && share < 100)).toBe(true);
    });

    it("has neither lines nor values when no line fits", async () => {
        const root = await chart([60], "en");
        expect(root.querySelectorAll(".mark")).toHaveLength(0);
        expect(root.querySelectorAll(".value")).toHaveLength(0);
    });

    it("has its heading inside the plot, or under it as a caption", async () => {
        const element = document.createElement("compact-uv-index-chart") as CompactUvIndexChart;
        element.heading = "Peak, 14 d";
        document.body.append(element);
        await element.updateComplete;
        expect(element.shadowRoot?.querySelector(".plot .legend")?.textContent).toBe("Peak, 14 d");
        expect(element.shadowRoot?.querySelector(".caption")).toBeNull();
        element.caption = true;
        await element.updateComplete;
        expect(element.shadowRoot?.querySelector(".legend")).toBeNull();
        expect(element.shadowRoot?.querySelector(".caption")?.textContent).toBe("Peak, 14 d");
    });
});
