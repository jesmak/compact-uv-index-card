/**
 * A small dashboard card that shows the UV index as a sun with a ray for each step of it, the index and its level
 * beside it, and the day's highest so far. Under it, as the options ask, come whether protection is needed, the
 * highest index of recent days and two small charts: each day's highest, and the index over the last hours.
 *
 * The configuration decides what the card shows and how high it is, never the room it happens to get. It has three
 * layouts to choose from, and its height in a sections view's rows follows from the layout and the parts turned on
 * (size.ts). The charts take the room the other parts leave, and a text that doesn't fit is cut short.
 */
import { LitElement, css, html, nothing } from "lit";
import type { CSSResultGroup, PropertyValues, TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";

import { GestureDetector, isTappable } from "./actions";
import type { Gesture } from "./actions";
import "./chart";
import type { ChartItem } from "./chart";
import { CARD_VERSION } from "./const";
import "./editor";
import { dateFormat } from "./format";
import { NO_VALUE, findUvSensor, indexText, precisionOf, shownValue, valueOf } from "./gauge";
import type { HassEntity, HomeAssistant } from "./hass";
import {
    HOUR,
    LOOKBACK_DAYS,
    MAX_HOURLY_CHART_HOURS,
    WEEK_DAYS,
    dayFormatter,
    fetchDays,
    fetchPoints,
    peakOf,
    todayPeak,
    withNewer,
} from "./history";
import type { DayPeak, Point } from "./history";
import { ADVICE, LEVELS, adviceOf, colourOf, levelOf } from "./levels";
import type { Advice, Level } from "./levels";
import { browserLanguage, translate } from "./localize/localize";
import { lookHeader, lookMessage, problem } from "./look";
import { heightOf, rowsOf } from "./size";
import type { ChartSize, Layout, Parts } from "./size";
import { SUN_SIZE, sun } from "./sun";
import { checkOptions, layoutOf, option } from "./types";
import type { CompactUvIndexCardConfig } from "./types";

console.info(
    `%c  COMPACT-UV-INDEX-CARD \n%c  ${CARD_VERSION}    `,
    "color: orange; font-weight: bold; background: black",
    "color: white; font-weight: bold; background: dimgray",
);

interface CardRegistration {
    type: string;
    name: string;
    description: string;
    documentationURL?: string;
    preview?: boolean;
}

const registry = window as unknown as { customCards?: CardRegistration[] };
registry.customCards = registry.customCards ?? [];
registry.customCards.push({
    type: "compact-uv-index-card",
    name: translate(browserLanguage(), "common.name"),
    description: translate(browserLanguage(), "common.description"),
    documentationURL: "https://github.com/jesmak/compact-uv-index-card",
    preview: true,
});

/** How often the recorder is asked again. Hourly statistics change once an hour. */
const REFRESH_INTERVAL = 15 * 60_000;
const DAY_RECHECK = 60_000;
/** Today's peak needs the readings since midnight, so at least a day of them is always read. */
const TODAY_HOURS = 24;
/** The least the charts' top stands for: index 3, from which protection is needed. */
const CHART_FLOOR = 3;
/** Each layout's least, default and greatest width in a sections view's columns. */
const COLUMNS: Record<Layout, [number, number, number]> = { normal: [9, 12, 12], compact: [6, 6, 9], upright: [4, 4, 5] };
/** The most lines an advice is tried at before it is cut shorter. */
const ADVICE_LINES = 6;

/**
 * Cuts the advice to the lines the card has room for, which only a translation longer than the card's rows needs, or
 * the narrowest card with every part on. The whole text is then its tooltip.
 */
export function fitAdvice(content: HTMLElement): void {
    const advice = content.querySelector<HTMLElement>(".advice");
    const shown = advice?.querySelector<HTMLElement>(".shown .cut");
    if (!advice || !shown) {
        return;
    }
    advice.style.removeProperty("--advice-lines");
    for (let lines = ADVICE_LINES; lines >= 1 && content.scrollHeight > content.clientHeight + 1; lines--) {
        advice.style.setProperty("--advice-lines", String(lines));
    }
    if (shown.scrollHeight > shown.clientHeight + 1) {
        advice.title = shown.textContent?.trim() ?? "";
    } else {
        advice.removeAttribute("title");
    }
}

@customElement("compact-uv-index-card")
export class CompactUvIndexCard extends LitElement {
    @property({ attribute: false }) public hass?: HomeAssistant;
    /** Set by the dashboard: "grid" in a sections view. */
    @property({ attribute: false }) public layout?: string;
    @state() private config?: CompactUvIndexCardConfig;
    /** The highest index of recent days, from the recorder. Today's is replaced with today's peak. */
    @state() private days?: DayPeak[];
    /** The sensor's readings of the last day or more, for today's peak and the hourly chart. */
    @state() private points?: Point[];

    private readonly gestures = new GestureDetector(
        () => this.config,
        (gesture) => this.act(gesture),
    );
    /** Fits the advice again whenever the card's size changes, as its width decides how the texts wrap. */
    private readonly resizer =
        typeof ResizeObserver === "undefined"
            ? undefined
            : new ResizeObserver(() => {
                  const content = this.renderRoot.querySelector<HTMLElement>(".content");
                  if (content) {
                      fitAdvice(content);
                  }
              });
    private observed: Element[] = [];
    private timer?: ReturnType<typeof setInterval>;
    /** When the recorder was last asked, or 0 when it is to be asked again at the next update. */
    private fetchedAt = 0;
    private fetching = false;

    public static getConfigElement(): HTMLElement {
        return document.createElement("compact-uv-index-card-editor");
    }

    /** Offers a UV sensor that is there when the card is added from the picker. */
    public static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
        const entity = findUvSensor(hass);
        return entity ? { entity } : {};
    }

    public setConfig(config: CompactUvIndexCardConfig): void {
        // No entity is the picker's stub when there is no UV index sensor yet, and the card says so.
        if (!config || (config.entity != null && typeof config.entity !== "string")) {
            throw new Error(translate(browserLanguage(), "common.invalid_configuration"));
        }
        checkOptions(config);
        this.config = { ...config, entity: config.entity ?? "" };
        this.days = undefined;
        this.points = undefined;
        this.fetchedAt = 0;
    }

    public getCardSize(): number {
        return this.rows();
    }

    /**
     * The rows are the card's only height, so a sections view can't set them by hand, and each layout has the widths
     * its texts were fitted to.
     */
    public getGridOptions(): Record<string, number> {
        const [least, columns, most] = COLUMNS[this.config ? layoutOf(this.config) : "normal"];
        const rows = this.rows();
        return { columns, rows, min_columns: least, max_columns: most, min_rows: rows, max_rows: rows };
    }

    /**
     * A card taken off the page and put back, as a masonry view does when it moves cards between columns, isn't
     * rendered again by itself: the update watches its size again, and asks the recorder if the days are old.
     */
    public connectedCallback(): void {
        super.connectedCallback();
        // Asked once a minute, so a new day is read when it starts, also when the sensor stays the same.
        this.timer = setInterval(() => {
            if (this.isStale()) {
                void this.refresh();
            }
        }, DAY_RECHECK);
        this.requestUpdate();
    }

    public disconnectedCallback(): void {
        super.disconnectedCallback();
        clearInterval(this.timer);
        this.gestures.dispose();
        this.resizer?.disconnect();
        this.observed = [];
    }

    protected shouldUpdate(changed: PropertyValues): boolean {
        if (!this.config || changed.size > 1 || !changed.has("hass")) {
            return true;
        }
        const previous = changed.get("hass") as HomeAssistant | undefined;
        if (!previous || previous.locale !== this.hass?.locale || previous.language !== this.hass?.language) {
            return true;
        }
        return previous.states[this.config.entity] !== this.hass?.states[this.config.entity];
    }

    /** Adds the sensor's new readings as they come, so a peak between two reads of the history isn't forgotten. */
    protected willUpdate(): void {
        const entity = this.config && this.hass?.states[this.config.entity];
        const value = valueOf(entity);
        if (this.points && entity && value !== null) {
            this.points = withNewer(this.points, [{ time: Date.parse(entity.last_changed), value }]);
        }
    }

    protected updated(): void {
        const watched = [this.renderRoot.querySelector(".content")].filter((element): element is Element => element !== null);
        if (watched.length !== this.observed.length || watched.some((element, index) => element !== this.observed[index])) {
            this.resizer?.disconnect();
            watched.forEach((element) => this.resizer?.observe(element));
            this.observed = watched;
        }
        // A text can change without the card changing size, and no observer would notice.
        const content = this.renderRoot.querySelector<HTMLElement>(".content");
        if (content) {
            fitAdvice(content);
        }
        if (this.isStale()) {
            void this.refresh();
        }
    }

    /**
     * Whether the recorder is to be asked again: never asked, asked too long ago, or the day has changed since. The
     * day is checked at most once a minute, as a failed read keeps yesterday's days, and every render would ask again.
     */
    private isStale(): boolean {
        const since = Date.now() - this.fetchedAt;
        if (this.fetchedAt === 0 || since >= REFRESH_INTERVAL) {
            return true;
        }
        // Without days, the day shown is that of today's readings, which are asked for whatever the options.
        const shown = this.days?.[this.days.length - 1]?.day ?? dayFormatter(this.hass?.config?.time_zone)(this.fetchedAt);
        return since >= DAY_RECHECK && shown !== this.today();
    }

    private today(): string {
        return dayFormatter(this.hass?.config?.time_zone)(Date.now());
    }

    /** Asks the recorder for the readings of today, and for the days the options need. */
    private async refresh(): Promise<void> {
        const hass = this.hass;
        const config = this.config;
        if (!hass?.callWS || !config || !hass.states[config.entity] || this.fetching) {
            return;
        }
        this.fetching = true;
        this.fetchedAt = Date.now();
        const now = Date.now();
        const count = this.daysNeeded();
        const hours = Math.max(TODAY_HOURS, option(config, "show_hourly_chart") ? this.chartHours() : 0);
        // A failed read keeps what is already shown until the next one, rather than blanking it for 15 minutes.
        const orShown = <T>(promise: Promise<T>, shown: T) =>
            promise.catch((error: unknown) => {
                console.warn("compact-uv-index-card: could not read the recorder", error);
                return shown;
            });
        try {
            const [days, points] = await Promise.all([
                count > 0 ? orShown<DayPeak[] | undefined>(fetchDays(hass, config.entity, count, now), this.days) : undefined,
                // Without the readings, today's peak is the sensor's own value rather than a dash.
                orShown(fetchPoints(hass, config.entity, hours, now), this.points ?? []),
            ]);
            if (config === this.config) {
                this.days = days;
                this.points = withNewer(points, this.points ?? []);
            }
        } finally {
            this.fetching = false;
        }
        // The configuration changed while the recorder was being asked, so its answer was for the old one.
        if (config !== this.config) {
            void this.refresh();
        }
    }

    /** How many days the options need. */
    private daysNeeded(): number {
        const config = this.config;
        if (!config) {
            return 0;
        }
        const needs = [option(config, "show_daily_chart") ? this.chartDays() : 0, option(config, "show_peaks") ? LOOKBACK_DAYS : 0];
        return Math.max(...needs);
    }

    private chartDays(): number {
        return this.config ? Math.min(Math.max(option(this.config, "daily_chart_days"), 2), 60) : 0;
    }

    private chartHours(): number {
        return this.config ? Math.min(Math.max(option(this.config, "hourly_chart_hours"), 1), MAX_HOURLY_CHART_HOURS) : 0;
    }

    private showsPeaks(): boolean {
        const config = this.config;
        return !!config && option(config, "show_peaks");
    }

    /** A chart's height as the options give it. */
    private chartSize(chart: "daily" | "hourly"): ChartSize | undefined {
        const config = this.config;
        if (!config || !option(config, `show_${chart}_chart`)) {
            return undefined;
        }
        const rows = option(config, `${chart}_chart_rows`);
        return { rows, pixels: config[`${chart}_chart_height`] };
    }

    /** The header's title, the card's own when the option is left out. A blank title is no title. */
    private headerTitle(): string {
        // In YAML a title may be a bare number.
        return this.config?.title ? String(this.config.title).trim() : this.text("common.index");
    }

    private parts(): Parts {
        const config = this.config;
        return {
            layout: config ? layoutOf(config) : "normal",
            header: !!config && option(config, "show_header") && (this.headerTitle() !== "" || !!config.icon),
            advice: !!config && option(config, "show_advice"),
            peaks: this.showsPeaks(),
            charts: [this.chartSize("daily"), this.chartSize("hourly")].filter((size): size is ChartSize => size !== undefined),
        };
    }

    private rows(): number {
        return rowsOf(this.parts());
    }

    /** Today's peak, once the readings since midnight are in. */
    private peakToday(entity: HassEntity): number | null | undefined {
        if (!this.points) {
            return this.hass?.callWS ? undefined : valueOf(entity);
        }
        return todayPeak(this.points, valueOf(entity), Date.now(), this.hass?.config?.time_zone);
    }

    /**
     * The days from the recorder, today's peak in place of the statistics that reach only to the last full hour. A
     * sensor without statistics has no days at all, and today's peak alone would pass for the peak of a week.
     */
    private liveDays(peak: number | null | undefined): DayPeak[] | undefined {
        if (!this.days || this.days.every((day) => day.peak === null) || peak === undefined) {
            return this.days;
        }
        // Just after midnight, until the recorder is asked again, the last day on record is yesterday.
        const last = this.days[this.days.length - 1];
        if (last.day !== this.today()) {
            return this.days;
        }
        const known = [peak, last.peak].filter((value): value is number => value !== null);
        return [...this.days.slice(0, -1), { ...last, peak: known.length === 0 ? null : Math.max(...known) }];
    }

    protected render(): TemplateResult | typeof nothing {
        if (!this.hass || !this.config) {
            return nothing;
        }
        const config = this.config;
        const entity = config.entity ? this.hass.states[config.entity] : undefined;
        if (!entity) {
            return this.withoutSensor(config.entity);
        }

        const language = this.language();
        const precision = precisionOf(this.hass, config.entity);
        const value = valueOf(entity);
        const level = levelOf(shownValue(value, precision));
        const now = indexText(value, language, precision);
        const peak = this.peakToday(entity);
        const peakText = peak === undefined ? NO_VALUE : indexText(peak, language, precision);
        const days = this.liveDays(peak);
        const showLevel = level !== null && option(config, "show_level");
        const levelText = level ? this.text(`level.${level}`) : "";
        const showAdvice = option(config, "show_advice");
        const advice = showAdvice ? adviceOf(level) : null;
        const adviceText = advice ? this.text(`advice.${advice}`) : "";
        const { layout, header, charts } = this.parts();
        // Without a chart that grows, the parts are centred in the card and the gaps between them take up the slack.
        const loose = charts.every((chart) => chart.pixels !== undefined);
        const indexName = this.text("common.index");
        const peakName = this.text("common.peak");
        const unit = layout === "normal" && header ? this.text("common.index_unit") : "";
        const said = [`${indexName} ${now}`, showLevel ? levelText : "", `${peakName} ${peakText}`].filter(Boolean).join(", ");
        const gauge = html`<div class="sun">
                <svg viewBox="0 0 ${SUN_SIZE} ${SUN_SIZE}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                    ${sun({ value: shownValue(value, precision), glowing: value !== null && value > 0 && option(config, "animate_sun") })}
                </svg>
            </div>
            <div class="figures">
                ${layout === "normal" && !header ? html`<span class="label" title=${indexName}>${indexName}</span>` : nothing}
                <span class="value" title=${[now, unit].filter(Boolean).join(" ")}
                    >${now}${unit ? html`<span class="unit">${unit}</span>` : nothing}${showLevel && level ? this.levelBars(level, levelText) : nothing}</span
                >
                ${
                    showLevel && level && layout !== "compact"
                        ? html`<span class="level" title=${levelText} style="--level-color: ${colourOf(level)}">${levelText}</span>`
                        : nothing
                }
                <span class="peak" title="${peakName} ${peakText}"
                    ><span class="name">${layout === "normal" ? peakName : this.text("common.peak_short")}</span> <b>${peakText}</b></span
                >
            </div>`;
        const parts = [
            header ? this.header() : nothing,
            this.opener("gauge", said, gauge),
            showAdvice ? this.opener("advice", adviceText, this.advice(advice, level)) : nothing,
            this.peaks(days, language, precision),
            this.dailyChart(days, language, precision),
            this.hourlyChart(entity, language, precision),
        ].filter((part) => part !== nothing);

        return html`
            <ha-card style=${[this.colours(), this.ownHeight()].filter(Boolean).join("; ")}>
                <div class="content ${layout} ${loose ? "loose" : ""}">
                    <i class="edge"></i>
                    ${parts.map((part, index) => (index === 0 ? part : html`<i class="gap"></i>${part}`))}
                    <i class="edge"></i>
                </div>
            </ha-card>
        `;
    }

    /** The card without its sensor, as high as it would be with one: the header, and what is wrong under it. */
    private withoutSensor(id: string): TemplateResult {
        const { layout, header } = this.parts();
        // In the one row that the compact layout's sun takes, the icon doesn't fit above the text.
        const beside = this.rows() - (header ? 1 : 0) === 1;
        return html`<ha-card style="height: ${heightOf(this.rows())}px">
            <div class="content ${layout}">
                ${header ? html`${this.header()}<i class="gap"></i>` : nothing}
                ${
                    id
                        ? problem("missing", this.text("common.missing"), { ids: [id], beside })
                        : problem("setup", this.text("common.choose_sensor"), { beside })
                }
            </div>
        </ha-card>`;
    }

    /**
     * A part of the card that opens the sensor, with the card's actions. One with no name has nothing to say, as the
     * advice without a reading, so a keyboard and a screen reader pass it by.
     */
    private opener(name: string, label: string, content: TemplateResult): TemplateResult {
        if (!this.config || !isTappable(this.config)) {
            return html`<div class=${name}>${content}</div>`;
        }
        return html`<div
            class="${name} opens"
            role=${label ? "button" : nothing}
            tabindex=${label ? "0" : nothing}
            aria-label=${label || nothing}
            @pointerdown=${(event: PointerEvent) => this.gestures.pointerDown(event)}
            @pointerup=${() => this.gestures.pointerUp()}
            @pointercancel=${() => this.gestures.pointerUp()}
            @pointerleave=${() => this.gestures.pointerUp()}
            @click=${() => this.gestures.click()}
            @keydown=${(event: KeyboardEvent) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    this.gestures.click();
                }
            }}
        >
            ${content}
        </div>`;
    }

    /**
     * The advice for the level, in the room its longest wording needs at this width: the other wordings lie unseen
     * under it, so the card's parts stay where they are whatever the index.
     */
    private advice(shown: Advice | null, level: Level | null): TemplateResult {
        const line = (advice: Advice, visible: boolean) =>
            html`<div class=${visible ? "line shown" : "line"} aria-hidden=${visible ? nothing : "true"}>
                <span class="cut"
                    ><span class="dot" style=${visible && level ? `background: ${colourOf(level)}` : ""}></span
                    ><span class="words">${this.text(`advice.${advice}`)}</span></span
                >
            </div>`;
        return html`${ADVICE.map((advice) => line(advice, advice === shown))}`;
    }

    private header(): TemplateResult {
        const icon = this.config?.icon;
        const title = this.headerTitle();
        return html`<div class="look-header">
            ${icon ? html`<span class="look-disc"><ha-icon .icon=${icon}></ha-icon></span>` : nothing}
            ${title ? html`<span class="look-title" title=${title}>${title}</span>` : nothing}
        </div>`;
    }

    /** Five bars of rising height, one for each level, as many lit as the level reaches, each in its colour. */
    private levelBars(level: Level, text: string): TemplateResult {
        const reached = LEVELS.indexOf(level);
        return html`<span class="levels" title=${text} role="img" aria-label=${text}
            >${LEVELS.map((each, index) => html`<i style=${index <= reached ? `background: ${colourOf(each)}` : ""}></i>`)}</span
        >`;
    }

    /** The highest index of yesterday, and of the last 7 and 30 days, as the options ask. Dashes until the days are in. */
    private peaks(days: DayPeak[] | undefined, language: string, precision?: number): TemplateResult | typeof nothing {
        const config = this.config;
        if (!config || !this.showsPeaks()) {
            return nothing;
        }
        const wanted: Array<[string, number | null]> = [
            ["yesterday", days && days.length >= 2 ? days[days.length - 2].peak : null],
            ["week", days ? peakOf(days, WEEK_DAYS) : null],
            ["month", days ? peakOf(days, LOOKBACK_DAYS) : null],
        ];
        // The long names are for the normal layout, which has the width for them.
        const short = layoutOf(config) === "normal" ? "" : "_short";
        const said = wanted.map(([name, peak]) => `${this.text(`common.${name}`)} ${indexText(peak, language, precision)}`);
        return this.opener(
            "peaks",
            said.join(", "),
            html`${wanted.map(
                ([name, peak], index) =>
                    html`<span class="past" title=${said[index]}
                        ><span class="name">${this.text(`common.${name}${short}`)}</span
                        ><b>${indexText(peak, language, precision)}</b></span
                    >`,
            )}`,
        );
    }

    private dailyChart(days: DayPeak[] | undefined, language: string, precision?: number): TemplateResult | typeof nothing {
        const config = this.config;
        const size = this.chartSize("daily");
        if (!config || !size) {
            return nothing;
        }
        const layout = layoutOf(config);
        const count = this.chartDays();
        const date = dateFormat(language, {
            weekday: "short",
            day: "numeric",
            month: "numeric",
            timeZone: this.hass?.config?.time_zone,
        });
        const items: ChartItem[] = (days ?? []).slice(-count).map((day) => ({
            time: day.time,
            value: day.peak,
            colour: colourOf(levelOf(shownValue(day.peak, precision)) ?? "low"),
            label: () => `${date.format(day.time)}: ${indexText(day.peak, language, precision)}`,
        }));
        return html`<compact-uv-index-chart
            class="chart daily-chart"
            style=${this.chartStyle(size)}
            kind="bars"
            .items=${items}
            .floor=${CHART_FLOOR}
            .language=${language}
            .heading=${this.text(layout === "normal" ? "common.daily_chart" : "common.daily_chart_short", { days: String(count) })}
            .caption=${layout === "upright"}
            .empty=${days && items.every((item) => item.value === null) ? this.text("common.no_data") : ""}
        ></compact-uv-index-chart>`;
    }

    private hourlyChart(entity: HassEntity, language: string, precision?: number): TemplateResult | typeof nothing {
        const config = this.config;
        const size = this.chartSize("hourly");
        if (!config || !size) {
            return nothing;
        }
        const layout = layoutOf(config);
        const hours = this.chartHours();
        const end = Date.now();
        const start = end - hours * HOUR;
        // A reading from before the chart's start holds until the next one, so the chart starts with it. Home
        // Assistant's answer begins with the state in force at the start of what was asked for, which is earlier.
        const points = (this.points ?? []).filter((point, index, all) => point.time >= start || (all[index + 1]?.time ?? end) > start);
        // What the sensor has said since the last fetch comes from its own state.
        const live = valueOf(entity);
        if (live !== null && this.points) {
            points.push({ time: end, value: live });
        }
        const time = dateFormat(language, {
            hour: "numeric",
            minute: "2-digit",
            ...(hours > 24 ? { weekday: "short" } : {}),
            timeZone: this.hass?.config?.time_zone,
        });
        const items: ChartItem[] = points.map((point) => ({
            time: Math.max(point.time, start),
            value: point.value,
            colour: colourOf(levelOf(shownValue(point.value, precision)) ?? "low"),
            label: () => `${time.format(point.time)}: ${indexText(point.value, language, precision)}`,
        }));
        return html`<compact-uv-index-chart
            class="chart hourly-chart"
            style=${this.chartStyle(size)}
            kind="line"
            .items=${items}
            .start=${start}
            .end=${end}
            .floor=${CHART_FLOOR}
            .language=${language}
            .heading=${this.text(layout === "normal" ? "common.hourly_chart" : "common.hourly_chart_short", { hours: String(hours) })}
            .caption=${layout === "upright"}
            .empty=${this.points && !items.length ? this.text("common.no_data") : ""}
        ></compact-uv-index-chart>`;
    }

    /** The outline's colour given in the configuration; without it the card follows the theme. */
    private colours(): string {
        return this.config?.border_colour ? `--uv-index-outline-color: ${this.config.border_colour}` : "";
    }

    /**
     * A chart given in pixels is that high. The others share the room the card has left by their rows, and outside
     * a sections view, where a pixel height lets the card end where its parts do, have their rows' own height.
     */
    private chartStyle(size: ChartSize): string {
        if (size.pixels !== undefined) {
            return `flex: none; height: ${size.pixels}px`;
        }
        return this.endsWithParts() ? `flex: none; height: ${Math.max(heightOf(size.rows), 24)}px` : `flex: ${size.rows} 1 0`;
    }

    /** Whether the card is as high as its parts: outside a sections view, with a chart's height given in pixels. */
    private endsWithParts(): boolean {
        return this.layout !== "grid" && this.parts().charts.some((chart) => chart.pixels !== undefined);
    }

    /**
     * The card takes its rows' height itself, as a sections view whose rows are set to automatic gives it none. With
     * a chart in pixels outside a sections view it is as high as its parts.
     */
    private ownHeight(): string {
        return this.endsWithParts() ? "height: auto" : `height: ${heightOf(this.rows())}px`;
    }

    private act(gesture: Gesture): void {
        this.dispatchEvent(
            new CustomEvent("hass-action", {
                detail: { config: this.config, action: gesture },
                bubbles: true,
                composed: true,
            }),
        );
    }

    private text(key: string, values: Record<string, string> = {}): string {
        return Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), translate(this.language(), key));
    }

    private language(): string {
        return this.hass?.locale?.language || this.hass?.language || browserLanguage();
    }

    static get styles(): CSSResultGroup {
        return [
            lookHeader,
            lookMessage,
            css`
                :host {
                    display: block;
                    height: 100%;
                    --tint: var(--secondary-text-color);
                }

                ha-card {
                    display: flex;
                    flex-direction: column;
                    box-sizing: border-box;
                    overflow: hidden;
                    transition: none;
                }

                /*
                 * The parts in a column, with a gap between each two and an edge above and below. The padding is 16 px
                 * with the card's border, and 12 px in the compact and upright layouts, which are for narrow cards. The
                 * border is taken off in the margin, as a panel view sets its width to a 0 without a unit. That makes
                 * the sum invalid, which leaves a margin at 0 but would leave the padding at 0 too.
                 */
                .content {
                    display: flex;
                    flex-direction: column;
                    flex: 1 1 auto;
                    min-height: 0;
                    box-sizing: border-box;
                    margin: calc(0px - var(--ha-card-border-width, 1px));
                    padding: 16px;
                    overflow: hidden;
                    --sun: 84px;
                }
                .content.compact,
                .content.upright {
                    padding: 12px;
                }
                /* A row less its padding is 32 px: the sun's height, and the two lines of text beside it. */
                .content.compact {
                    --sun: 32px;
                }
                .content.upright {
                    --sun: 56px;
                }

                .gap,
                .edge {
                    display: block;
                    flex: none;
                }
                .gap {
                    height: 10px;
                }
                /* With no chart to take the spare room, the gaps grow first, by up to 12 px each, and the edges take the rest. */
                .loose .gap {
                    flex: 1000 0 10px;
                    height: auto;
                    max-height: 22px;
                }
                .loose .edge {
                    flex: 1 0 0;
                }

                /* The header's icon is in the sun's outline colour when one is given. */
                .look-disc {
                    color: var(--uv-index-outline-color, var(--state-icon-color, var(--secondary-text-color)));
                }

                .gauge {
                    flex: none;
                    display: flex;
                    align-items: center;
                    gap: 14px;
                    min-width: 0;
                }
                .compact .gauge {
                    gap: 10px;
                }
                .upright .gauge {
                    flex-direction: column;
                    gap: 6px;
                }

                .sun {
                    flex: none;
                    width: var(--sun);
                    height: var(--sun);
                }

                .sun svg {
                    display: block;
                    width: 100%;
                    height: 100%;
                    overflow: visible;
                }

                .ray {
                    stroke: var(--divider-color, rgba(127, 127, 127, 0.3));
                    stroke-width: 4px;
                    stroke-linecap: round;
                    transition: stroke 0.6s ease;
                }

                .glow {
                    animation: glow 3s ease-in-out infinite;
                }

                /* A slow breath rather than a blink, so the rays still read as lit at every moment. */
                @keyframes glow {
                    50% {
                        opacity: 0.75;
                    }
                }

                .disc {
                    fill: none;
                    stroke: var(--uv-index-outline-color, var(--secondary-text-color));
                    stroke-width: 2.5px;
                    transition: fill 0.6s ease;
                }

                /* A text that doesn't fit its line is cut short. */
                .figures {
                    flex: 1 1 auto;
                    display: flex;
                    flex-direction: column;
                    min-width: 0;
                }
                .upright .figures {
                    flex: none;
                    align-items: center;
                    width: 100%;
                    text-align: center;
                }

                .label,
                .value,
                .level,
                .name {
                    max-width: 100%;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .label {
                    font-size: 12px;
                    line-height: 16px;
                    color: var(--secondary-text-color);
                }

                .value {
                    font-size: 22px;
                    line-height: 26px;
                    font-weight: 500;
                    color: var(--primary-text-color);
                }
                /* With a header, the index is named after its number. */
                .value .unit {
                    margin-inline-start: 4px;
                    font-size: 12px;
                    font-weight: 400;
                    color: var(--secondary-text-color);
                }
                .compact .value {
                    font-size: 18px;
                    line-height: 18px;
                }
                .compact .peak {
                    font-size: 12px;
                    line-height: 14px;
                }

                /*
                 * The level's name in its colour, mixed with the text colour so that yellow stays readable on a light
                 * theme and doesn't glare on a dark one.
                 */
                .level {
                    font-size: 14px;
                    line-height: 18px;
                    font-weight: 500;
                    color: color-mix(in srgb, var(--level-color) 70%, var(--primary-text-color));
                }
                /* A name of two words takes two lines when the card is too narrow for one. */
                .upright .level {
                    font-size: 13px;
                    white-space: normal;
                }

                .peak {
                    display: flex;
                    gap: 4px;
                    max-width: 100%;
                    min-width: 0;
                    font-size: 13px;
                    line-height: 18px;
                    color: var(--secondary-text-color);
                }
                .peak b {
                    flex: none;
                    font-weight: 500;
                    color: var(--primary-text-color);
                }
                /* The number goes on a line of its own when it doesn't fit beside its name. */
                .upright .peak {
                    font-size: 12px;
                    flex-wrap: wrap;
                    justify-content: center;
                }

                /*
                 * The bars stand on the text's baseline and reach the top of its digits, whatever the font: an inline
                 * flex box sits on the baseline, and a cap is the height of a capital or a digit.
                 */
                .levels {
                    display: inline-flex;
                    align-items: flex-end;
                    vertical-align: baseline;
                    gap: 2px;
                    height: 0.7em;
                    height: 1cap;
                    margin-inline-start: 6px;
                }

                .levels i {
                    display: block;
                    width: 3px;
                    border-radius: 1px;
                    background: var(--divider-color, rgba(127, 127, 127, 0.3));
                }

                .levels i:nth-child(1) {
                    height: 30%;
                }
                .levels i:nth-child(2) {
                    height: 47%;
                }
                .levels i:nth-child(3) {
                    height: 65%;
                }
                .levels i:nth-child(4) {
                    height: 82%;
                }
                .levels i:nth-child(5) {
                    height: 100%;
                }

                /*
                 * Every wording of the advice lies in the same cell, only the level's own seen, so the advice has the
                 * height of its longest wording at this width and sits in the middle of it.
                 */
                .advice {
                    flex: none;
                    display: grid;
                    align-items: center;
                    min-width: 0;
                    font-size: 13px;
                    line-height: 18px;
                    color: var(--secondary-text-color);
                }
                .normal .advice {
                    margin-inline-start: 5px;
                }
                .upright .advice {
                    font-size: 12px;
                    line-height: 16px;
                }

                .line {
                    grid-area: 1 / 1;
                    min-width: 0;
                    visibility: hidden;
                }
                .line.shown {
                    visibility: visible;
                }

                /* Cut to the lines fitAdvice() finds room for. */
                .cut {
                    position: relative;
                    display: -webkit-box;
                    -webkit-box-orient: vertical;
                    -webkit-line-clamp: var(--advice-lines, none);
                    overflow: hidden;
                }

                .dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                }
                /* Beside the first line, with the lines after it indented to the text. */
                .normal .cut {
                    padding-inline-start: 16px;
                }
                .normal .dot {
                    position: absolute;
                    inset-inline-start: 0;
                    top: 5px;
                }
                /* A part of the first line, so the two are centred together. */
                .compact .cut {
                    text-align: center;
                }
                .compact .dot {
                    display: inline-block;
                    margin: 0 8px 1px 0;
                    vertical-align: middle;
                }
                /* Above the text. */
                .upright .cut {
                    padding-top: 12px;
                    text-align: center;
                }
                .upright .dot {
                    position: absolute;
                    top: 0;
                    left: calc(50% - 4px);
                }

                /* The peaks in equal columns, each its name over its value, with a thin line between them. */
                .peaks {
                    flex: none;
                    display: flex;
                    border: 1px solid color-mix(in srgb, var(--tint) 22%, transparent);
                    border-radius: 7px;
                    background: color-mix(in srgb, var(--tint) 6%, transparent);
                }
                .past {
                    flex: 1;
                    min-width: 0;
                    padding: 5px 8px;
                    font-size: 11px;
                    line-height: 15px;
                    color: var(--secondary-text-color);
                }
                .compact .past {
                    padding: 5px;
                }
                .past + .past {
                    border-inline-start: 1px solid color-mix(in srgb, var(--tint) 12%, transparent);
                }
                .past .name {
                    display: block;
                }
                .past b {
                    display: block;
                    font-size: 14px;
                    line-height: 19px;
                    font-weight: 500;
                    color: var(--primary-text-color);
                }
                /* One to a row, the name left and the value right. */
                .upright .peaks {
                    flex-direction: column;
                }
                .upright .past {
                    flex: none;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 4px;
                    padding: 1px 6px;
                }
                .upright .past + .past {
                    border-inline-start: 0;
                    border-top: 1px solid color-mix(in srgb, var(--tint) 12%, transparent);
                }
                .upright .past b {
                    flex: none;
                    font-size: 13px;
                    line-height: 17px;
                }

                /* A chart gives way before the advice is cut, but only to the least a step's value fits in. */
                .chart {
                    min-height: 20px;
                }

                /* The lit area of a part that opens the sensor is drawn behind it, reaching a little past its texts. */
                .opens {
                    position: relative;
                    isolation: isolate;
                    cursor: pointer;
                    border-radius: 8px;
                }
                .opens:focus {
                    outline: none;
                }
                .opens:focus-visible {
                    outline: 2px solid var(--primary-color);
                    outline-offset: 1px;
                }
                .opens:not(.peaks)::before {
                    content: "";
                    position: absolute;
                    z-index: -1;
                    inset: 0 -6px;
                    border-radius: 8px;
                }
                .advice.opens::before {
                    inset-block: -4px;
                }
                /* As far to the start as the sun's, past the dot's indent. */
                .normal .advice.opens::before {
                    inset-inline-start: -11px;
                }
                @media (hover: hover) {
                    .opens:hover::before,
                    .peaks.opens:hover {
                        background: color-mix(in srgb, var(--tint) 12%, transparent);
                    }
                }

                @media (prefers-reduced-motion: reduce) {
                    .ray,
                    .disc {
                        transition: none;
                    }
                    .glow {
                        animation: none;
                    }
                }
            `,
        ];
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "compact-uv-index-card": CompactUvIndexCard;
    }
}
