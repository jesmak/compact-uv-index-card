# Compact UV index card

Home Assistant dashboard card that shows the UV index as a sun with a ray for each step, in three layouts from one row
of a narrow card to a full section.

[![GitHub Release][releases-shield]][releases] [![GitHub Release Date][release-date-shield]][releases] [![Downloads][downloads-shield]][releases] [![Marketplace][marketplace-shield]][marketplace] [![License][license-shield]](LICENSE)

<p>
<img src="https://raw.githubusercontent.com/jesmak/compact-uv-index-card/main/docs/images/everything-light.png#gh-light-mode-only" width="400" alt="A sun with five of its twelve rays lit beside a UV index of 5.4, moderate, and today's peak, protection advice under it, then the peaks of yesterday, the past week and the past month, and bars of the last 14 days' peaks in their levels' colours with thin lines marking 3 and 6">
<img src="https://raw.githubusercontent.com/jesmak/compact-uv-index-card/main/docs/images/everything-dark.png#gh-dark-mode-only" width="400" alt="A sun with five of its twelve rays lit beside a UV index of 5.4, moderate, and today's peak, protection advice under it, then the peaks of yesterday, the past week and the past month, and bars of the last 14 days' peaks in their levels' colours with thin lines marking 3 and 6">
<img src="https://raw.githubusercontent.com/jesmak/compact-uv-index-card/main/docs/images/layouts-light.png#gh-light-mode-only" width="400" alt="The card's three layouts in one section, the compact one with a small sun on one row, alone and with the advice and the peaks under it, the upright one with the sun above the figures, and the normal one with the sun beside labelled figures">
<img src="https://raw.githubusercontent.com/jesmak/compact-uv-index-card/main/docs/images/layouts-dark.png#gh-dark-mode-only" width="400" alt="The card's three layouts in one section, the compact one with a small sun on one row, alone and with the advice and the peaks under it, the upright one with the sun above the figures, and the normal one with the sun beside labelled figures">
</p>

## What is it?

A small card for a UV index sensor. A sun has a ray for each step of the index, lit as far as the index reaches, with
the index beside it and the day's highest so far. Tapping the sun or the figures opens the sensor's details.

- **The sun** has twelve rays, one for each step of the index. Each lit ray has the colour of its own step's level,
  so the rays are a scale as well as a reading, and the disc has the colour of the level now. While the sun is up the
  lit rays glow.
- **The level** shows as five bars beside the index, one for each of the WHO's levels from low to extreme, and its
  name under the index.
- **Whether protection is needed** is said in one sentence. Below index 3 none is needed, from 3 on it advises
  protection around midday, and from 8 on avoiding the midday sun altogether.
- **Recent days**, if you want them, show the highest index of yesterday, and of the past week and the past month (the
  last 7 and 30 days).
- **Two small charts**, if you want them, show each day's highest index as bars, and the index over the last hours as a
  line, both in their levels' colours. Thin lines mark where the colour changes to the next level, labelled with
  the WHO's step, 3, 6, 8 or 11, as many as fit. Pointing at either chart, touching it or moving along it with the
  arrow keys shows the value there.

Its options decide what it shows and how high it is, and it never drops a part because it was made smaller. See
[Layouts and size](#layouts-and-size).

[Compact rain gauge card](https://github.com/jesmak/compact-rain-gauge-card) is its sibling for rain, in the same
form.

## Installation

### With the Marketplace

1. Open Settings › Marketplace and search for Compact UV index card
2. Open it and choose Install
3. Refresh your browser

### Manual

1. Take `dist/compact-uv-index-card.js` from the source code of the [latest release][releases] and copy it to the
   `config/www` folder of your Home Assistant installation
2. In Home Assistant settings, open dashboards, click the three dots at the top right and open resources
3. Add a new resource with the path `/local/compact-uv-index-card.js` and type JavaScript
4. Refresh your browser

## Options

The card has a visual editor. Add it from the card picker, and it offers a UV index sensor to start with. The options
can also be written by hand.

| Name                 | Type    | Description                                                        | Default                           |
| -------------------- | ------- | ------------------------------------------------------------------ | --------------------------------- |
| `type`               | string  | `custom:compact-uv-index-card`                                     | required                          |
| `entity`             | string  | The UV index now                                                   | required                          |
| `layout`             | string  | `normal`, `compact` or `upright`                                   | `normal`                          |
| `show_header`        | boolean | A header row with a title and an icon                              | `false`                           |
| `title`              | string  | The header's title. A space leaves it out                          | UV index, in your language        |
| `icon`               | string  | An icon before the header's title, such as `mdi:weather-sunny`     |                                   |
| `animate_sun`        | boolean | Let the lit rays glow while the sun is up                          | `true`                            |
| `show_level`         | boolean | Bars beside the index for its level, and the level's name under it | `true`                            |
| `show_advice`        | boolean | Whether protection is needed, and of what kind                     | `true`                            |
| `show_peaks`         | boolean | The highest index of yesterday and of the last 7 and 30 days       | `false`                           |
| `show_daily_chart`   | boolean | Each day's highest index, as bars                                  | `false`                           |
| `daily_chart_days`   | number  | How many days the bars show, from 2 to 60                          | `14`                              |
| `daily_chart_rows`   | number  | The bars' height in rows, `1`, `2`, `3` or `0.5`                   | `1`                               |
| `show_hourly_chart`  | boolean | The index over the last hours, as a line                           | `false`                           |
| `hourly_chart_hours` | number  | How many hours the line shows, from 1 to 168                       | `24`                              |
| `hourly_chart_rows`  | number  | The line's height in rows, `1`, `2`, `3` or `0.5`                  | `1`                               |
| `border_colour`      | string  | Any CSS colour for the sun's outline and the header's icon         | the theme's secondary text colour |
| `tap_action`         | object  | What a tap does, as for Home Assistant's own cards                 | `action: more-info`               |
| `hold_action`        | object  | What holding it does                                               | `action: none`                    |
| `double_tap_action`  | object  | What a double tap does                                             | `action: none`                    |

A value the card can't use, such as a chart length of `a day` or a layout it doesn't have, shows an error instead of
the card.

Two more options are for YAML only, as they are for a dashboard fitted by the pixel, such as a wall panel:
`daily_chart_height` and `hourly_chart_height` give a chart's height in pixels and win over its rows.

The sun with its figures, the advice and the recent days each take the actions. The charts are for pointing at and open
nothing.

## What it shows

The index is written in your locale, in the sensor's own display precision when it has one in Home Assistant, and
otherwise to one decimal at most. While the sensor is unavailable its figure is a dash, no ray is lit and the disc is
empty. The disc is empty at night too, when the index is 0. For a sensor Home Assistant doesn't have, the card says so,
with its entity ID behind an info button. A chart the recorder has nothing for says that too.

The levels and their colours are the WHO's, read on the index as the card shows it, rounded to a whole number. 2.6 is
a 3, which is moderate, and so is 2.46, which shows as 2.5.

| Index     | Level     | Rays lit  | Advice                         |
| --------- | --------- | --------- | ------------------------------ |
| 0–2       | Low       | 0 to 2    | No protection needed           |
| 3–5       | Moderate  | 3 to 5    | Protect yourself around midday |
| 6–7       | High      | 6 or 7    | Protect yourself around midday |
| 8–10      | Very high | 8 to 10   | Avoid the midday sun           |
| 11 and up | Extreme   | 11 or all | Avoid the midday sun           |

A theme can change the colours with `--uv-index-low-color`, `--uv-index-moderate-color`, `--uv-index-high-color`,
`--uv-index-very-high-color` and `--uv-index-extreme-color`.

## Layouts and size

The card has three layouts, and `layout` chooses one. It doesn't rearrange itself by the space it gets.

| Layout    | What it looks like                                                          | Columns | Rows for the sun |
| --------- | --------------------------------------------------------------------------- | ------- | ---------------- |
| `normal`  | The sun, and the index, its level and today's peak with labels beside it    | 9 to 12 | 2                |
| `compact` | A small sun, the index and today's peak beside it, without the level's name | 6 to 9  | 1                |
| `upright` | The sun above the index, the level and today's peak, for a narrow card      | 4 to 5  | 3                |

The card's height follows from its layout and from what it shows, and from nothing else. The header adds a row, the
advice adds a row, the recent days add a row, and each chart adds the rows it is set to. Two charts of half a row
share one row. With neither a title nor an icon there is no header, nor its row. The charts' rows are summed and rounded
up, as the card always fills whole rows. With a header, the normal layout names the index after its number, as UVI,
where it otherwise has UV index above it. In a sections view the rows can't be set by hand, and each layout can be as
wide as the table says.

A part the options turn on is always there. The advice keeps the room of its longest wording, so the card's parts stay
where they are whatever the index. The charts take the room the other parts leave, so a chart of one row is a little
higher on a wide card than on a narrow one. A text that doesn't fit is cut short, and an advice that is cut has its
whole text as its tooltip.

In a masonry view or a horizontal stack the card is as high as its rows would be in a sections view. With a chart's
height given in pixels it is as high as its parts need there. In a sections view it still fills the whole rows that
height comes to.

## Upgrading from 1.x

The card keeps its configuration, but it no longer lays itself out by its size:

- It has the normal layout until `layout` says otherwise. A card that was narrow or one row high needs `upright` or
  `compact` chosen for it, and a sections view widens it to its layout's least width.
- Its rows in a sections view come from its options, so rows set by hand are no longer followed.
- It shows every part its options turn on, where it used to leave parts out when it was too low for them.
- `show_peaks` shows the peaks of yesterday and of the last 7 and 30 days together. `show_yesterday`, `show_week` and
  `show_month` are no longer read, so a card that had any of them needs `show_peaks` turned on.
- The advice shows at every level, with a text of its own for an index below 3. `show_advice: false` turns it off.
- The advice is one sentence. A translation that still has the longer texts is cut to the room the card has.
- `language` is no longer read. The card speaks the language of the Home Assistant user looking at it.

## Examples

The index with the peaks of recent days and two weeks of daily bars:

```yaml
type: custom:compact-uv-index-card
entity: sensor.uv_index
show_peaks: true
show_daily_chart: true
daily_chart_days: 14
```

A still sun without the advice, with the index over the last two days:

```yaml
type: custom:compact-uv-index-card
entity: sensor.uv_index
animate_sun: false
show_advice: false
show_hourly_chart: true
hourly_chart_hours: 48
```

## Data

Today's peak and the hourly chart come from the sensor's recorded states, which Home Assistant keeps for ten days by
default, so the line reaches back a week at most. Recent days and the daily bars come from Home Assistant's long-term
statistics, which it keeps for good. They need the sensor to have `state_class: measurement`, as UV index sensors
usually do. Without it those parts stay empty. A day's peak is the highest of its hourly maximums. Today's is the
highest reading since midnight, since the statistics reach only to the last full hour.

The card asks for the history when it is shown and every 15 minutes after that, and asks for the statistics only when
its options need them.

## Translating

The card's texts are in `src/localize/languages/`, one JSON file per language, named by its language code, such as
`en.json` and `fi.json`. To add a language, copy `en.json` to the new language's code, such as `sv.json`, and translate
the values. A file may name a region, such as `pt-br.json`. It is used for `pt-BR`, falling back to a file for the
language alone (`pt.json`), and then to English. Nothing else needs changing. The card finds the file by itself and uses
it when Home Assistant is set to that language. A text left out falls back to English. Texts ending in `_short` are
what the compact and upright layouts show in place of the longer ones, so keep them brief.

| Language | State         |
| -------- | ------------- |
| English  | Up to date    |
| Finnish  | Up to date    |
| French   | Matches 1.1.3 |

A language that is up to date has every text of the latest release. One that matches an older version was complete
for that version, and shows the texts added or changed since then in English, or as they were. A translation is
accepted when it has every text `en.json` has, and it brings its language up to date. The table is updated at each
release, so leave it as it is in a pull request.

## Development

Requires Node 22.13 or newer.

```
npm install
npm run check
```

`npm run check` typechecks, lints, checks formatting, runs the tests and builds `dist/compact-uv-index-card.js`, which
is the file the Marketplace installs and is committed to the repository.

| Path                           | What it contains                                                 |
| ------------------------------ | ---------------------------------------------------------------- |
| `src/compact-uv-index-card.ts` | The card itself, its layouts, and asking for the history         |
| `src/sun.ts`                   | Drawing the sun and its rays                                     |
| `src/levels.ts`                | The WHO's levels, their colours and their advice                 |
| `src/size.ts`                  | The card's rows, from its layout and what it shows               |
| `src/chart.ts`                 | The small charts and their tooltips                              |
| `src/look.ts`                  | Styles shared with the author's other cards                      |
| `src/history.ts`               | Reading the recorder for the peaks of past days and the readings |
| `src/gauge.ts`                 | Reading the sensor and writing the index                         |
| `src/actions.ts`               | Telling a tap from a hold or a double tap                        |
| `src/editor.ts`                | The visual editor                                                |
| `src/editor-parts.ts`          | Editor fields shared with the author's other cards               |
| `src/localize/languages/`      | The card's texts, one JSON file per language                     |
| `docs/screenshots.json`        | The made-up data the README's screenshots are taken from         |
| `tests/`                       | Tests, run with vitest                                           |

## Contributing

Pull requests are welcome. Open them against the `dev` branch, where the work for the next release is collected.
`main` holds the latest release and moves only when a new one is made, so this README always describes the released
version.

## Support

Hey dude! Help me out for a couple of :beers: or a :coffee:!

<a href="https://www.buymeacoffee.com/jesmak"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-black.png" height="40" alt="Buy me a coffee"></a>

## Thanks

To [@t1gr0u](https://github.com/t1gr0u) for [uv-index-card](https://github.com/t1gr0u/uv-index-card), which this card
was made to replace in the same spirit. It is written from scratch.

## License

MIT, see [LICENSE](LICENSE).

[releases-shield]: https://img.shields.io/github/release/jesmak/compact-uv-index-card.svg?style=for-the-badge
[release-date-shield]: https://img.shields.io/github/release-date/jesmak/compact-uv-index-card?style=for-the-badge
[releases]: https://github.com/jesmak/compact-uv-index-card/releases
[downloads-shield]: https://img.shields.io/github/downloads/jesmak/compact-uv-index-card/total.svg?style=for-the-badge
[marketplace-shield]: https://img.shields.io/badge/Marketplace-Default-green.svg?style=for-the-badge
[marketplace]: https://my.home-assistant.io/redirect/marketplace_repository/?owner=jesmak&repository=compact-uv-index-card&category=plugin
[license-shield]: https://img.shields.io/github/license/jesmak/compact-uv-index-card.svg?style=for-the-badge
