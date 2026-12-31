// Shared NodeCode wordmark geometry: eight block letters N O D E C O D E on a
// 234x42 viewBox. Every glyph sits in a 24x30 box (y=6..36) at x = 0, 30, ...
// 210 on a 3px pixel grid, matching the 78x14 pin board. Each letter records its
// pivot (`cx`), the counter shadow (`weak`), the main fill (`stem`), and the
// accent token (`fill`): NODE uses --icon-base, CODE uses --icon-strong-base.

export type WordmarkLetter = {
  readonly letter: string
  readonly cx: number
  readonly weak: string
  readonly stem: string
  readonly fill: string
}

export const MARK = { width: 234, height: 42, letterWidth: 24, letterHeight: 30, gap: 6 } as const

export const LETTERS: readonly WordmarkLetter[] = [
  {
    letter: "N",
    cx: 12,
    weak: "M6 21H12V27H6Z",
    stem: "M0 6H6V36H0ZM18 6H24V36H18ZM6 6H12V12H6ZM9 12H15V18H9ZM12 18H18V24H12ZM15 24H21V30H15Z",
    fill: "var(--icon-base)",
  },
  {
    letter: "O",
    cx: 42,
    weak: "M36 18H48V30H36Z",
    stem: "M30 6H54V12H30ZM30 12H36V36H30ZM48 12H54V36H48ZM36 30H48V36H36Z",
    fill: "var(--icon-base)",
  },
  {
    letter: "D",
    cx: 72,
    weak: "M78 30H66V18H78V30Z",
    stem: "M78 12H66V30H78V12ZM84 36H60V6H78V0H84V36Z",
    fill: "var(--icon-base)",
  },
  {
    letter: "E",
    cx: 102,
    weak: "M96 15H108V18H96Z",
    stem: "M90 6H114V12H90ZM90 12H96V36H90ZM96 18H108V24H96ZM96 30H114V36H96Z",
    fill: "var(--icon-base)",
  },
  {
    letter: "C",
    cx: 132,
    weak: "M126 27H138V30H126Z",
    stem: "M120 6H144V12H120ZM120 12H126V36H120ZM126 30H144V36H126Z",
    fill: "var(--icon-strong-base)",
  },
  {
    letter: "O",
    cx: 162,
    weak: "M156 18H168V30H156Z",
    stem: "M150 6H174V12H150ZM150 12H156V36H150ZM168 12H174V36H168ZM156 30H168V36H156Z",
    fill: "var(--icon-strong-base)",
  },
  {
    letter: "D",
    cx: 192,
    weak: "M198 30H186V18H198V30Z",
    stem: "M198 12H186V30H198V12ZM204 36H180V6H198V0H204V36Z",
    fill: "var(--icon-strong-base)",
  },
  {
    letter: "E",
    cx: 222,
    weak: "M216 15H228V18H216Z",
    stem: "M210 6H234V12H210ZM210 12H216V36H210ZM216 18H228V24H216ZM216 30H234V36H216Z",
    fill: "var(--icon-strong-base)",
  },
]
