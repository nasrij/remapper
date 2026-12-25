/** One step into the data: a property name, or 0 meaning "each item of this list". */
export type Step = string | 0;
export type Path = Step[];

export type Format = 'json' | 'xml' | 'yaml' | 'csv' | 'xlsx';
export type ValueType = 'auto' | 'text' | 'number' | 'boolean' | 'date';
export type Missing = 'omit' | 'null' | 'default';

/** A field, object or list found in the input. */
export interface SNode {
  path: Path;
  kind: 'object' | 'list' | 'value';
  types: string[];
  props: Map<string, SNode>;
  item?: SNode;
  samples: unknown[];
  /** How often it occurs, and how often it could have occurred. */
  count: number;
  outOf: number;
}

/** One part of the output structure the user builds. */
export interface OutNode {
  id: string;
  key: string;
  kind: 'object' | 'list' | 'value';
  /** object: its fields. list with `each`: exactly one item template. list without `each`: fixed items. */
  children: OutNode[];
  /** Only include this part when the formula is true. */
  when?: string;

  // --- lists ---
  each?: Path;
  filter?: string;
  sort?: { by: string; desc?: boolean }[];
  groupBy?: string;
  limit?: number;
  shape?: 'list' | 'keyed' | 'single';
  keyBy?: string;
  duplicates?: 'first' | 'last' | 'group';

  // --- values: exactly one of source, expr or fixed ---
  source?: Path;
  expr?: string;
  fixed?: string;
  type?: ValueType;
  dateIn?: string;
  dateOut?: string;
  missing?: Missing;
  fallback?: string;
}

export interface InputOptions {
  /** Turn text that is clearly a number or true/false into one (XML, CSV, Excel). */
  detectTypes?: boolean;
  csvHeader?: boolean;
  csvDelimiter?: string;
  /** Elements that are always a list, even when only one is present. */
  asList?: Path[];
  /** Objects whose keys are data, such as {"id1": {...}, "id2": {...}}. */
  asEntries?: Path[];
}

export interface OutputOptions {
  indent?: number;
  xmlRoot?: string;
  xmlItem?: string;
  csvDelimiter?: string;
  nestedLists?: 'join' | 'rows';
}

export interface Mapping {
  remapper: 1;
  input: { format: Format; options: InputOptions };
  output: { format: Format; options: OutputOptions };
  root: OutNode | null;
}

export class DataError extends Error {
  constructor(message: string, public line?: number, public column?: number) {
    super(message);
  }
}
