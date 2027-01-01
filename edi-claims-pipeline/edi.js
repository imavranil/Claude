// Reading and writing X12: text <-> segments. No validation rules live here.

/** The ISA header is fixed width, so it tells us which separators the file uses. */
export function readDelimiters(text) {
  if (!text.startsWith("ISA")) throw new Error("File does not start with an ISA header");
  if (text.length < 106) throw new Error("ISA header is shorter than 106 characters");
  const element = text[3];
  const isa = text.slice(0, 105).split(element);
  if (isa.length !== 17 || isa[16].length !== 1) {
    throw new Error("ISA header does not have 16 fixed-width elements");
  }
  const d = { element, repetition: isa[11], component: text[104], segment: text[105] };
  if (/[A-Za-z0-9 ]/.test(d.element + d.component + d.segment)) {
    throw new Error("ISA header uses a letter, digit or space as a separator");
  }
  return d;
}

/** Each segment becomes { id, el, n }: el[1] is element 01, n is its position in the file. */
export function parse(input) {
  const text = input.replace(/^\uFEFF/, "").trimStart();
  const delimiters = readDelimiters(text);
  const pieces = text.split(delimiters.segment);
  const tail = pieces.pop().trim();
  const segments = pieces
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s, i) => {
      const el = s.split(delimiters.element);
      return { id: el[0], el, n: i + 1 };
    });
  return { delimiters, segments, unterminated: tail !== "" };
}

export function serialize(rows) {
  return rows.map((row) => row.join("*") + "~").join("\n") + "\n";
}

/** Money as whole cents, so 0.1 + 0.2 problems can't cause a false mismatch. */
export function cents(value) {
  if (!/^-?(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(value ?? "")) return NaN;
  const negative = value.startsWith("-");
  const [whole, part = ""] = value.replace("-", "").split(".");
  const total = Number(whole || 0) * 100 + Number(part.padEnd(2, "0"));
  return negative ? -total : total;
}

export const dollars = (c) => (c / 100).toFixed(2);

export function isDate(value) {
  if (!/^\d{8}$/.test(value ?? "")) return false;
  const [y, m, d] = [value.slice(0, 4), value.slice(4, 6), value.slice(6)].map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** NPI check digit: Luhn over the number with the 80840 prefix. */
export function isNpi(value) {
  if (!/^[12]\d{9}$/.test(value ?? "")) return false;
  let sum = 0;
  [..."80840" + value].reverse().forEach((c, i) => {
    let n = Number(c);
    if (i % 2 === 1) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  });
  return sum % 10 === 0;
}
