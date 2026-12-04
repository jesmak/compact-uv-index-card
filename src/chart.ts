/**
 * A small chart under the sun: each day's highest index as bars, or the index over the last hours as a line,
 * both in the colours of their levels. It is as high as the card makes it. Pointing at it, or touching it, shows a
 * bubble with the value there. Touching a chart doesn't open the card's action, so it can be read on a phone.
 */
import { LitElement, css, html, nothing, svg } from "lit";
import type { CSSResultGroup, TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";

export interface ChartItem {
    time: number;
    value: number | null;
    /** The colour of its level. */
    colour: string;
    /** What the bubble says about it: its date or time, and its value. */
    label: string;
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
                  if (height > 0 && height !== this.plotHeight) {
                      this.plotHeight = height;
                  }
              });

    public disconnectedCallback(): void {
        super.disconnectedCallback();
        this.resizer?.disconnect();
    }

    protected firstUpdated(): void {
        const plot = this.renderRoot.querySelector(".plot");
        if (plot) {
            this.resizer?.observe(plot);
        }
    }

    protected render(): TemplateResult {
        const values = this.items.map((item) => item.value ?? 0);
        const top = Math.max(this.floor, ...values);
        const active = this.active === undefined ? undefined : this.items[this.active];
        const x = active === undefined ? 0 : this.xOf(this.active ?? 0);
        const steps = stepsShown(top, this.plotHeight);
        const number = new Intl.NumberFormat(this.language);
        const y = (value: number) => HEIGHT - heightOf(value, top);
        return html`
            <div class="frame ${this.kind}">
                <div
                    class="plot"
                    @pointermove=${this.point}
                    @pointerdown=${(event: PointerEvent) => {
                        event.stopPropagation();
                        this.point(event);
                    }}
                    @pointerleave=${() => (this.active = undefined)}
                    @click=${(event: Event) => event.stopPropagation()}
                >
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
                    ${steps.map((step) => html`<i class="mark" style="--at: ${(y(lineOf(step)) / HEIGHT) * 100}%"></i>`)}
                    ${steps.map((step) => html`<span class="value" style="--at: ${(y(lineOf(step)) / HEIGHT) * 100}%">${number.format(step)}</span>`)}
                    ${this.caption || !this.heading ? nothing : html`<span class="legend">${this.heading}</span>`}
                </div>
                ${
                    active === undefined
                        ? nothing
                        : html`<div class="tips">
                              <div class="bubble" style="left: ${x}%; transform: translateX(-${x}%)">${active.label}</div>
                          </div>`
                }
            </div>
            ${this.caption ? html`<div class="caption">${this.heading}</div>` : nothing}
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
        const y = (value: number) => HEIGHT - heightOf(value, top);
        const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${this.xAt(point.time)} ${y(point.value ?? 0)}`).join(" ");
        // A gradient across the chart's width, its colour at each reading's place, colours the line by level.
        const stops = points.map((point) => svg`<stop offset=${this.xAt(point.time) / WIDTH} style="stop-color: ${point.colour}"></stop>`);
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
        if (!box || box.width <= 0 || this.items.length === 0) {
            return;
        }
        const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 0.9999);
        this.active = indexAt(this.kind, this.items, share, this.start, this.end);
    }

    static get styles(): CSSResultGroup {
        return css`
            :host {
                display: flex;
                flex-direction: column;
                min-height: 0;
                --tint: var(--secondary-text-color);
                --ground: var(--card-background-color, var(--ha-card-background, #fff));
            }
            /* A chart reads left to right in any language, as its time does. */
            .frame {
                direction: ltr;
                position: relative;
                flex: 1 1 0;
                min-height: 0;
            }
            .plot {
                position: absolute;
                inset: 0;
                box-sizing: border-box;
                border: 1px solid color-mix(in srgb, var(--tint) 22%, transparent);
                border-radius: 7px;
                background: color-mix(in srgb, var(--tint) 6%, transparent);
                overflow: hidden;
            }
            .area,
            .tips {
                position: absolute;
                inset: 0;
            }
            /* The bars at the plot's sides keep a few pixels from its edge. */
            .bars .area,
            .bars .tips {
                inset: 0 4px;
            }
            .area {
                touch-action: pan-y;
            }
            .tips {
                pointer-events: none;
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
                border-top: 1px solid color-mix(in srgb, var(--tint) 12%, transparent);
                pointer-events: none;
            }
            /* The values and the heading lie over the bars and the line, on the card's own colour so they stay readable. */
            .value,
            .legend {
                position: absolute;
                border-radius: 3px;
                background: color-mix(in srgb, var(--ground) 85%, transparent);
                color: var(--secondary-text-color);
                white-space: nowrap;
                pointer-events: none;
            }
            /* On its line, but never over the plot's edge. */
            .value {
                top: clamp(8px, var(--at), calc(100% - 8px));
                left: 3px;
                transform: translateY(-50%);
                padding: 0 4px;
                font-size: 10.5px;
                line-height: 15px;
                font-variant-numeric: tabular-nums;
            }
            .legend {
                top: 3px;
                right: 3px;
                max-width: calc(100% - 6px);
                box-sizing: border-box;
                padding: 0 6px;
                font-size: 11px;
                line-height: 18px;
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
            .bubble {
                position: absolute;
                bottom: calc(100% + 4px);
                padding: 6px 8px;
                border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
                border-radius: 8px;
                background: var(--ground);
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
                color: var(--primary-text-color);
                font-size: 11px;
                line-height: 15px;
                white-space: nowrap;
                z-index: 1;
            }
        `;
    }
}

/** How high a value stands in the chart, in its units, when the chart's top stands for `top`. */
function heightOf(value: number, top: number): number {
    return (value / top) * (HEIGHT - TOP);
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
 * reaches, leaving out any too close to the baseline or to a line already kept for their values to fit.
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
