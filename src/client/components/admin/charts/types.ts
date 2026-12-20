/** What a page hands to a chart. Plain data only, so a server page can build it. */

/** How numbers are written: a whole number, rupees, or crore rupees. */
export type Fmt = "num" | "inr" | "cr";

export interface Series {
  name: string;
  color: string;
  v: number[];
  /** Grouped bars only: draw this column faint (e.g. a figure with no partner). */
  ghost?: boolean[];
}

/** In a line, `null` is "not known": no dot, a dash in the tooltip, and the line joins the points around it. */
export type AreaSeries = Omit<Series, "v" | "ghost"> & { v: (number | null)[] };
export type AreaSpec = { type: "area"; x: string[]; titles?: string[]; series: AreaSeries[]; h?: number; dark?: boolean; fmt?: Fmt; label?: string };
export type BarsSpec = {
  type: "bars";
  x: string[];
  titles?: string[];
  series: Series[];
  h?: number;
  fmt?: Fmt;
  /** Side by side instead of stacked. */
  group?: boolean;
  /** One link per column (null: not clickable). */
  hrefs?: (string | null)[];
  /** The highlighted column. */
  on?: number;
};
export type Slice = { label: string; value: number; color: string; href?: string };
export type DonutSpec = { type: "donut"; rows: Slice[]; center: [string, string]; h?: number };
export type FlowSpec = {
  type: "flow";
  nodes: { k: string; label: string; v: number; color: string; col: number }[];
  links: [from: string, to: string, v: number][];
  h?: number;
  /** "% of all shared" in the tooltip. */
  of?: string;
};
export type FunnelSpec = { type: "funnel"; rows: { label: string; value: number; color: string }[]; h?: number };
/** One square per weekday, Monday first; `days` must start on a Monday. */
export type HeatSpec = { type: "heat"; days: { k: string; label: string; v: number; future?: boolean; href?: string }[]; on?: string; unit?: string };
export type ScatterSpec = {
  type: "scatter";
  pts: { x: number; y: number; r?: number; c: string; t: string; rows: [label: string, value: string, color?: string][]; href?: string }[];
  xl: string;
  h?: number;
};

export type ChartSpec = AreaSpec | BarsSpec | DonutSpec | FlowSpec | FunnelSpec | HeatSpec | ScatterSpec;

/** The same figures as a table, for the switch in the corner of a chart card. */
export type Figures = { head: string[]; rows: (string | number)[][] };
