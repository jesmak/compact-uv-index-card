/**
 * A small chart under the sun: each day's highest index as bars, or the index over the last hours as a line, both in the
 * colours of their levels. It is as high as the card makes it. Pointing at it, touching it or moving along it with the
 * arrow keys shows the value there.
 */
import { LitElement, css, html, nothing, svg } from "lit";
import type { CSSResultGroup, TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import { numberFormat } from "./format";
import { lookMessage, lookPlot, lookTip, nothingToShow } from "./look";

export interface ChartItem {
    time: number;
    value: number | null;
    /** The colour of its level. */
    colour: string;
    /** What the tooltip says about it: its date or time, and its value. Made only when pointed at, as a week's readings can be many. */
    label: () => string;
}

const WIDTH = 100;
const HEIGHT = 32;
/** Room above the highest value, so a peak doesn't touch the top. */
const TOP = 2;
/** The plot's height in pixels until it has been measured. */
const PLOT_HEIGHT = 44;
/** The WHO's steps, which get marker lines as many as fit, the lowest first as it matters most. */
export const MARKS = [3, 6, 8, 11];
/** The least room in pixels between two marker lines, and between the lowest and the baseline, so their values fit. */
const MARK_GAP = 16;
const BASELINE_GAP = 9;
/** The plot's least height for a message with its icon above the text, alone in it or with the heading in its corner. */
const MESSAGE_PX = 52;
const MESSAGE_HEADED_PX = 80;
/** In a plot lower than this the heading would be over the message, and is left out. */
const HEADING_PX = 54;

@customElement("compact-uv-index-chart")
export class CompactUvIndexChart extends LitElement {
    @property() public kind: "bars" | "line" = "bars";
    @property({ attribute: false }) public items: ChartItem[] = [];
    /** The time span of a line chart; bars take one slot each. */
    @property({ type: Number }) public start = 0;
    @property({ type: Number }) public end = 0;
    /** The least the chart's top stands for, so a dull day draws low rather than filling the chart. */
    @property({ type: Number }) public floor = 1;
    @property() public heading = "";
    /** Puts the heading under the plot, for a plot too narrow to have it inside. */
    @property({ type: Boolean }) public caption = false;
    /** What the chart says in place of its items when there are none to draw. */
    @property() public empty = "";
    /** The language the marker lines' values are written in. */
    @property() public language = "en";
    @state() private active?: number;
    /** The plot's height in pixels, which decides how many marker lines fit. */
    @state() private plotHeight = PLOT_HEIGHT;

    private readonly resizer =
        typeof ResizeObserver === "undefined"
            ? undefined
            : new ResizeObserver(([entry]) => {
                  const height = Math.round(entry.contentRect.height);
                  if (height > 0) {
                      this.plotHeight = height;
                  }
              });

    public connectedCallback(): void {
        super.connectedCallback();
        this.watch();
    }

    public disconnectedCallback(): void {
        super.disconnectedCallback();
        this.resizer?.disconnect();
    }

    protected firstUpdated(): void {
        this.watch();
    }

    private watch(): void {
        const plot = this.renderRoot?.querySelector(".look-plot");
        if (plot) {
            this.resizer?.observe(plot);
        }
    }

    protected render(): TemplateResult {
        const top = this.items.reduce((highest, item) => Math.max(highest, item.value ?? 0), this.floor);
        const active = this.active === undefined ? undefined : this.items[this.active];
        const label = active?.label();
        const x = active === undefined ? 0 : this.xOf(this.active ?? 0);
        const steps = this.empty ? [] : stepsShown(top, this.plotHeight);
        const headed = !this.caption && !(this.empty && this.plotHeight < HEADING_PX);
        const number = numberFormat(this.language);
        const at = (value: number) => `--at: ${100 - (heightOf(value, top) / HEIGHT) * 100}%`;
        return html`
            <div
                class="frame ${this.kind}"
                tabindex="0"
                role="img"
                aria-label=${[this.heading, this.empty, label].filter(Boolean).join(", ")}
                @pointerdown=${this.point}
                @pointermove=${this.point}
                @pointerleave=${(event: PointerEvent) => {
                    // A finger lifted leaves its value to be read, until the chart loses its focus
                    if (event.pointerType !== "touch") {
                        this.active = undefined;
                    }
                }}
                @blur=${() => (this.active = undefined)}
                @keydown=${this.step}
            >
                <div class="look-plot">
                    <div class="area">
                        <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
                            ${this.kind === "bars" ? this.bars(top) : this.line(top)}
                            ${
                                active === undefined || this.kind === "bars"
                                    ? nothing
                                    : svg`<line class="cursor" x1=${x} x2=${x} y1="0" y2=${HEIGHT}></line>`
                            }
                        </svg>
                    </div>
                    ${steps.map((step) => html`<i class="mark" style=${at(lineOf(step))}></i>`)}
                    ${steps.map((step) => html`<span class="look-plate value" style=${at(lineOf(step))}>${number.format(step)}</span>`)}
                    ${headed ? html`<span class="look-plate look-legend" title=${this.heading}>${this.heading}</span>` : nothing}
                    ${this.empty ? nothingToShow("mdi:chart-line", this.empty, { middle: true, beside: this.plotHeight < (this.caption ? MESSAGE_PX : MESSAGE_HEADED_PX) }) : nothing}
                </div>
                ${
                    active === undefined
                        ? nothing
                        : html`<div class="tips">
                              <div class="look-tip" style="left: ${x}%; transform: translateX(-${x}%)">${label}</div>
                          </div>`
                }
            </div>
            ${this.caption ? html`<div class="caption" title=${this.heading}>${this.heading}</div>` : nothing}
        `;
    }

    private bars(top: number): TemplateResult {
        const slot = WIDTH / Math.max(this.items.length, 1);
        return svg`${this.items.map((item, index) => {
            const height = item.value ? Math.max(heightOf(item.value, top), 0.8) : 0;
            return svg`<rect class=${index === this.active ? "bar active" : "bar"} x=${index * slot + slot * 0.15}
        y=${HEIGHT - height} width=${slot * 0.7} height=${height} style="fill: ${item.colour}"></rect>`;
        })}`;
    }

    /** A line from reading to reading, the index changing smoothly through the day, coloured by its levels. */
    private line(top: number): TemplateResult {
        const points = this.items.filter((item) => item.value !== null);
        if (points.length === 0) {
            return svg``;
        }
        const path = points
            .map((point, index) => `${index === 0 ? "M" : "L"}${this.xAt(point.time)} ${HEIGHT - heightOf(point.value ?? 0, top)}`)
            .join(" ");
        // A gradient across the chart's width colours the line by level, with a stop at each reading beside a change.
        const stops = turnsOf(points).map(
            (point) => svg`<stop offset=${this.xAt(point.time) / WIDTH} style="stop-color: ${point.colour}"></stop>`,
        );
        return svg`<defs><linearGradient id="levels" gradientUnits="userSpaceOnUse" x1="0" x2=${WIDTH} y1="0" y2="0"
        >${stops}</linearGradient></defs><path class="stroke" d=${points.length === 1 ? `${path} H${WIDTH}` : path}></path>`;
    }

    private xAt(time: number): number {
        const span = this.end - this.start;
        return span > 0 ? Math.min(Math.max(((time - this.start) / span) * WIDTH, 0), WIDTH) : 0;
    }

    private xOf(index: number): number {
        if (this.kind === "bars") {
            const slot = WIDTH / Math.max(this.items.length, 1);
            return index * slot + slot / 2;
        }
        return this.xAt(this.items[index].time);
    }

    /** The item under the pointer: the bar in its slot, or the latest reading at that moment of the line. */
    private point(event: PointerEvent): void {
        const box = this.renderRoot.querySelector(".area")?.getBoundingClientRect();
        if (!box || box.width <= 0 || this.items.length === 0 || this.empty) {
            return;
        }
        const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 0.9999);
        this.active = indexAt(this.kind, this.items, share, this.start, this.end);
    }

    /** The arrow keys move from item to item, starting from the latest. */
    private step(event: KeyboardEvent): void {
        const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (by === 0 || this.items.length === 0 || this.empty) {
            return;
        }
        event.preventDefault();
        const last = this.items.length - 1;
        this.active = this.active === undefined ? last : Math.min(Math.max(this.active + by, 0), last);
    }

    static get styles(): CSSResultGroup {
        return [
            lookMessage,
            lookPlot,
            lookTip,
            css`
                :host {
                    display: flex;
                    flex-direction: column;
                    min-height: 0;
                }
                /* A chart reads left to right in any language, as its time does. */
                .frame {
                    direction: ltr;
                    position: relative;
                    flex: 1 1 0;
                    min-height: 0;
                    border-radius: 7px;
                    touch-action: pan-y;
                }
                .frame:focus {
                    outline: none;
                }
                .frame:focus-visible {
                    outline: 2px solid var(--primary-color);
                    outline-offset: 1px;
                }
                .look-plot {
                    position: absolute;
                    inset: 0;
                }
                .area,
                .tips {
                    position: absolute;
                    inset: 0;
                }
                .tips {
                    pointer-events: none;
                }
                /* The bars at the plot's sides keep a few pixels from its edge. */
                .bars .area,
                .bars .tips {
                    inset: 0 4px;
                }
                svg {
                    display: block;
                    width: 100%;
                    height: 100%;
                }
                .mark {
                    position: absolute;
                    top: var(--at);
                    left: 0;
                    right: 0;
                    border-top: 1px solid color-mix(in srgb, var(--secondary-text-color) 12%, transparent);
                }
                /* On its line, but never over the plot's edge. */
                .value {
                    top: clamp(8px, var(--at), calc(100% - 8px));
                    left: 3px;
                    transform: translateY(-50%);
                    font-variant-numeric: tabular-nums;
                }
                /* A block rather than the shared flex box, whose text can't end in an ellipsis. */
                .look-plate.look-legend {
                    display: block;
                    top: 3px;
                    right: 3px;
                    max-width: calc(100% - 6px);
                    box-sizing: border-box;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .caption {
                    flex: none;
                    padding-top: 2px;
                    font-size: 10.5px;
                    line-height: 14px;
                    color: var(--secondary-text-color);
                    text-align: center;
                    overflow: hidden;
                    white-space: nowrap;
                    text-overflow: ellipsis;
                }
                .bar {
                    opacity: 0.8;
                }
                .bar.active {
                    opacity: 1;
                }
                .stroke {
                    fill: none;
                    stroke: url(#levels);
                    stroke-width: 2px;
                    stroke-linejoin: round;
                    vector-effect: non-scaling-stroke;
                }
                .cursor {
                    stroke: var(--secondary-text-color);
                    stroke-width: 1px;
                    vector-effect: non-scaling-stroke;
                }
                .look-tip {
                    bottom: calc(100% + 4px);
                }
            `,
        ];
    }
}

/** How high a value stands in the chart, in its units, when the chart's top stands for `top`. */
function heightOf(value: number, top: number): number {
    return (value / top) * (HEIGHT - TOP);
}

/** The readings whose colour differs from the one before or after, and the ends: all a gradient through them needs. */
export function turnsOf(points: ChartItem[]): ChartItem[] {
    return points.filter((point, index) => point.colour !== points[index - 1]?.colour || point.colour !== points[index + 1]?.colour);
}

/** Where a step's line is drawn: where its colour starts, as the levels go by the index rounded to a whole number. */
export function lineOf(step: number): number {
    return step - 0.5;
}

/** The WHO's steps whose lines a chart with this top has room for, when its plot is that many pixels high. */
export function stepsShown(top: number, plotHeight = PLOT_HEIGHT): number[] {
    const lines = marksUnder(top, MARKS.map(lineOf), plotHeight);
    return MARKS.filter((step) => lines.includes(lineOf(step)));
}

/**
 * The values to draw marker lines at, lowest first: the candidates, taken in order of preference, that the chart
 * reaches, leaving out any too close to the baseline or to a line already kept for their values to fit in a plot that
 * many pixels high.
 */
function marksUnder(top: number, candidates: number[], plotHeight: number): number[] {
    const pixels = (value: number) => heightOf(value, top) * (plotHeight / HEIGHT);
    const marks: number[] = [];
    for (const value of candidates) {
        const clear = marks.every((mark) => Math.abs(pixels(value) - pixels(mark)) >= MARK_GAP);
        if (value <= top && pixels(value) >= BASELINE_GAP && clear) {
            marks.push(value);
        }
    }
    return marks.sort((a, b) => a - b);
}

/** Which item a share of the chart's width points at. */
export function indexAt(kind: "bars" | "line", items: ChartItem[], share: number, start: number, end: number): number {
    if (kind === "bars") {
        return Math.min(Math.floor(share * items.length), items.length - 1);
    }
    const time = start + share * (end - start);
    let found = 0;
    items.forEach((item, index) => {
        if (item.time <= time) {
            found = index;
        }
    });
    return found;
}

declare global {
    interface HTMLElementTagNameMap {
        "compact-uv-index-chart": CompactUvIndexChart;
    }
}
