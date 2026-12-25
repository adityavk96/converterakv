// src/pages/Bankstatementconv.jsx
import React, { useEffect, useRef, useState } from "react";

const RULES = [
  [/salary/i, "Salary"],
  [/rent/i, "Rent"],
  [/atm|cash/i, "Cash"],
  [/chg|charge|fee/i, "Bank Charges"],
  [/interest|int\.pd/i, "Interest"],
  [/gst|cbdt|tax/i, "Duties & Taxes"],
  [/electric|bescom|kesco/i, "Electricity Expenses"],
  [/medical|pharma|chemist|hospital/i, "Medical Expenses"],
];

const ledgerFor = (value) =>
  (RULES.find(([pattern]) => pattern.test(value)) || [null, "Suspense"])[1];

/*
 * Party-name extraction: pulls the vendor/customer name out of the
 * narration. Transaction-type codes (UPI, NEFT, IMPS, MMT, INFT, INF,
 * CLG, ...), bank names (HDFC, Kotak Mahindra, Union Bank of India, ...),
 * UPI handles (@oksbi, @okhdfc, ...) and anything containing digits are
 * NEVER returned. If no clean name is found the cell stays blank.
 */
const PARTY_STOP = new Set([
  // transaction / transfer type codes — must never appear as vendor
  "upi", "neft", "imps", "inft", "inf", "mmt", "imt", "rtgs", "ach", "ecs",
  "pos", "atm", "mb", "ft", "inb", "ib", "txn", "transaction", "dr", "cr",
  "debit", "credit", "by", "to", "from", "clg", "si", "emi", "bscl", "mmid",
  "p2a", "p2p", "p2m", "bcr", "ccr", "payment", "paid", "ref", "refno",
  "no", "na", "nil", "others", "other", "transfer", "fund", "funds",
  "impd", "int", "pd", "chg", "chrg", "charges", "charge", "collection",
  "cash", "dep", "deposit", "withdrawal", "wdr", "wdl", "salary", "rent",
  "billpay", "recharge", "limit", "successful", "success", "vpa", "inv",
  "rrn", "tpt", "valnet", "challan", "gst", "cbdt", "tds", "tax", "online",
  "purchase", "retail", "axisb", "ubio", "cib", "olw", "now", "lazypay",
  "netbanking", "mob", "accd", "nfs", "shsl", "aggr", "merch", "rech",
  "fee", "insta", "alerts", "aptm", "upt", "upr", "vps", "rev", "md",
  "bk", "trf",
  // bank names and bank codes — also never a vendor
  "hdfc", "sbi", "sbin", "state", "icici", "icic", "axis", "kotak",
  "mahindra", "kmb", "kkbk", "utib", "union", "national", "punjab", "punb",
  "pnb", "yes", "yesb", "idbi", "idib", "idfc", "indusind", "bandhan",
  "federal", "fedb", "canara", "cbin", "central", "baroda", "bob", "barb",
  "oriental", "commerce", "syndicate", "uco", "allahabad", "albk", "india",
  "bank", "of", "ubin", "pabi", "cnrb", "equas",
  "paytm", "freech", "phonepe", "gpay", "googlepay", "amazonpay", "whatsapp",
  "via", "using", "sent", "payt", "cred", "navi", "airtel", "app", "pai",
  "pay", "sen", "dfc", "hdf",
]);

/*
 * Junk-name detection, tolerant of OCR splitting words mid-letter:
 * "PAY MENT FROM PH", "H DFC BANK LTD", "PAI D VIA NAVI U",
 * "A XIS BANK", "UTTAR PRADESH G", "PAI DVIAKOTAKA PP", ...
 * Checks the whole value, each token, and each adjacent-token pair
 * against bank / platform / state markers. Anything matching is NOT a
 * vendor name — the cell stays blank instead.
 */
const PARTY_BANNED_SUBSTR = [
  "bank", "payment", "paytm", "phonepe", "paidvia", "sentusing",
  "amazonpay", "mobikwik", "bharatpe", "freecharge", "govt", "government",
  "uttarpradesh", "andhrapradesh", "madhyapradesh", "himachalpradesh",
  "maharashtra", "karnataka", "gujarat", "rajasthan", "tamilnadu",
  "telangana", "kerala", "odisha", "jharkhand", "chhattisgarh",
];

const PARTY_BANNED_WORDS = new Set([
  "pay", "pai", "payt", "paid", "sen", "sent", "via", "using", "cred",
  "navi", "naviu", "airtel", "airte", "app", "pp", "dfc", "hdf", "ltdl",
  "kotaka", "payu", "juspay", "razorpay", "cashfree",
  // transaction-type codes are never a vendor name
  "rtgs", "neft", "imps", "inft", "mmt", "upi", "ach", "ecs", "clg", "pos",
  "atm", "inb",
  // OCR-mangled bank names / codes (often split mid-word)
  "axi", "axis", "axisb", "axib", "hdfc", "andb", "andhrabank", "cent",
  "centra", "centralbank", "unjab", "punjab", "punjabnational", "ici",
  "icic", "icici", "sbi", "statebank", "kmb", "kotak", "kotakbank",
  "uboi", "unionbank", "indianbank",
]);

function isJunkParty(value) {
  const norm = value.toLowerCase().replace(/[^a-z]/g, "");
  if (!norm) return true;
  if (PARTY_BANNED_SUBSTR.some((marker) => norm.includes(marker))) return true;
  const tokens = value
    .split(/\s+/)
    .map((word) => word.toLowerCase().replace(/[^a-z]/g, ""))
    .filter(Boolean);
  for (const token of tokens) {
    if (PARTY_BANNED_WORDS.has(token)) return true;
  }
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const pair = tokens[i] + tokens[i + 1]; // rejoins "H DFC" -> "hdfc"
    if (PARTY_BANNED_WORDS.has(pair)) return true;
    if (PARTY_BANNED_SUBSTR.some((marker) => pair.includes(marker))) return true;
  }
  return false;
}

function looksLikeName(token) {
  if (/\d/.test(token)) return false; // a vendor name never contains digits
  const text = token.replace(/[^A-Za-z .&'-]/g, " ").trim();
  if (text.length < 3 || text.length > 45) return false;
  if (!/[A-Za-z]{3}/.test(text)) return false; // needs a real word
  if (/^x{2,}/i.test(text)) return false; // masked tokens like XXXX1234
  const compact = text.replace(/\s+/g, "").toLowerCase().replace(/[^a-z]/g, "");
  if (PARTY_STOP.has(compact)) return false; // type codes / bank names
  return true;
}

function extractParty(narration) {
  // The transfer-type code ("RTGS:", "RTGSO-", "NEFT:" ...) is not a name.
  const text = normaliseTxnType(narration)
    .replace(TXN_TYPE_PREFIX, " ")
    .replace(/@[A-Za-z0-9_.-]+/g, "") // drop @okhdfc-style handles
    .trim();
  if (!text) return "";

  const stopWordsIn = (value) =>
    value
      .split(" ")
      .filter((word) =>
        PARTY_STOP.has(word.toLowerCase().replace(/[^a-z]/g, ""))
      ).length;

  // Collect every "/" or "-" separated segment that looks like a name.
  // Skip transfer-mode phrases ("NEFT DR", "ATM CASH WDL", "TO TRANSFER
  // TO ..."), prefer multi-word alphabetic names over short codes, and
  // drop OCR duplicates of the same name ("HSTRAD ERS" / "HSTRA DERS"
  // both normalize to HSTRADERS).
  const candidates = [];
  for (const part of text.split(/[/|-]/)) {
    // Reference numbers glued to the name ("... UBINR22026121401047549")
    // are dropped token by token; a segment that is only a number is not a
    // name.
    const kept = part
      .split(/\s+/)
      .filter((word) => !/^[A-Za-z][A-Za-z0-9]*\d{6,}\)?$/.test(word))
      .join(" ");
    if (!looksLikeName(kept)) continue;
    const value = clean(kept);
    if (isJunkParty(value)) continue; // banks, platforms, OCR fragments
    const words = value.split(" ").filter(Boolean);
    const stops = stopWordsIn(value);
    const allAlphaWords = words.every((word) => /^[A-Za-z.&'-]+$/.test(word));
    if (stops >= 2) continue;                       // noise phrase
    if (!allAlphaWords && stops >= 1) continue;     // "SALARY NOV2024"
    // A lone letter inside the segment is usually OCR noise ("ACH D")
    // unless the segment has at least two real words ("SHREY MEDICAL S").
    const realWords = words.filter((word) => word.length >= 2).length;
    if (words.some((word) => word.length === 1) && realWords < 2) continue;
    const key = value.replace(/[^A-Za-z]/g, "").toLowerCase();
    if (key && candidates.some((candidate) => candidate.key === key)) continue;
    candidates.push({ value, key, score: (allAlphaWords ? 1 : 0) + words.length });
  }

  if (candidates.length) {
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].value.toUpperCase();
  }

  // "TO <name>" / "FROM <name>" phrasing in plain narrations — take the
  // text after the LAST to/from/by and drop remaining noise words.
  const matches = [
    ...text.matchAll(/\b(?:to|from|by)\s+([A-Za-z][A-Za-z0-9 .&'-]{2,40})/gi),
  ];
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const name = clean(matches[i][1])
      .split(" ")
      .filter(
        (word) =>
          !/\d/.test(word) &&
          !PARTY_STOP.has(word.toLowerCase().replace(/[^a-z]/g, ""))
      )
      .join(" ");
    if (name && looksLikeName(name) && !/\d/.test(name) && !isJunkParty(name)) {
      return name.toUpperCase();
    }
  }

  return "";
}

const clean = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[|]+/g, " ")
    .trim();

/*
 * Transaction-type codes printed at the start of a narration ("RTGS:",
 * "NEFT:", "IMPS:", "UPI:" ...). OCR often loses the colon:
 * "RTGSO-HEALTHY FLOYD PHARMAC" is really "RTGS:HEALTHY FLOYD PHARMAC".
 * These codes are transfer types - never part of a vendor name.
 */
const TXN_TYPE_PREFIX =
  /^(RTGS|NEFT|IMPS|INFT|MMT|UPI|ACH|ECS|CLG|POS|ATM|INB|MB)[O0Q|]{0,2}\s*[:;\/-\u2013]\s*/i;

function normaliseTxnType(value) {
  const text = clean(value);
  const match = text.match(TXN_TYPE_PREFIX);
  if (!match) return text;
  const rest = text.slice(match[0].length).replace(/^[-:;\s\u2013]+/, "").trim();
  if (!rest) return text;
  // "NEFT/RTGS Charges ..." names two codes - leave it as printed.
  if (/^(RTGS|NEFT|IMPS|INFT|MMT|UPI|ACH|ECS|CLG|POS|ATM|INB|MB)\b/i.test(rest)) return text;
  return `${match[1].toUpperCase()}:${rest}`;
}

function parseDate(value) {
  const text = clean(value).replace(/[']/g, "");
  const match = text.match(
    /(\d{1,2})[\s./-]+([A-Za-z]{3,}|\d{1,2})[\s./-]+(\d{2,4})/i
  );
  if (!match) return null;

  const months = [
    "jan", "feb", "mar", "apr", "may", "jun",
    "jul", "aug", "sep", "oct", "nov", "dec",
  ];
  const month = /^\d+$/.test(match[2])
    ? Number(match[2])
    : months.findIndex((m) => match[2].toLowerCase().startsWith(m)) + 1;
  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  const day = Number(match[1]);

  if (!month || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/*
 * Same as parseDate, but only when the date begins the text. Account-details
 * lines such as "Statement Date 25-12-2026 14:48" or "Statement Period
 * 13-12-2026 to 25-12-2026" contain a date but are not transactions.
 */
const DATE_AT_START =
  /^(\d{1,2})[\s./-]+([A-Za-z]{3,}|\d{1,2})[\s./-]+(\d{2,4})/;
const parseDateAtStart = (value) =>
  DATE_AT_START.test(clean(value)) ? parseDate(value) : null;

function formatDisplayDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || "";
  const [year, month, day] = isoDate.split("-");
  return `${day}-${month}-${year}`;
}

function parseMoney(value) {
  if (value == null) return null;
  const text = String(value)
    .replace(/[₹,\s]/g, "")
    .replace(/\((?:Dr|Cr)\.?|\b(?:Dr|Cr)\b/gi, "")
    .replace(/[^\d.-]/g, "");
  if (!text || !/\d/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? Math.abs(number) : null;
}

function getPdfTextItems(content) {
  return content.items
    .filter((item) => item.str && item.str.trim())
    .map((item) => ({
      t: item.str.trim(),
      x: item.transform[4],
      y: item.transform[5],
      w: item.width || 0,
    }));
}

/*
 * ICICI statement layout:
 * S.no | Transaction ID | Date | Cheque No | Description |
 * Withdrawal (Dr) | Deposit (Cr) | Available Balance
 *
 * Rows are located by the serial-number column, not by assuming that
 * the date and all amounts appear on one text line. Only the table itself
 * is read: from the header line (Withdrawal ... Deposit ... Balance) down
 * to the first summary / footer line - nothing printed above or below it.
 */
const TABLE_FOOTER =
  /closing balance|statement summary|summary of|total debit|total credit|grand total|total withdrawal|total deposit|end of statement|generated on|computer[- ]?generated|page\s*\d+\s*(of|\/)|continued (on|to)|disclaimer|registered office|customer care|please examine|for any (queries|assistance)/i;

function parseIciciPage(items, pageNumber) {
  // --- table top: the header line that carries "Withdrawal" and "Deposit" ---
  let headerY = null;
  for (const word of items.filter((item) => /withdrawal/i.test(item.t))) {
    const lineText = items
      .filter((item) => Math.abs(item.y - word.y) <= 3)
      .map((item) => item.t.toLowerCase())
      .join(" ");
    if (lineText.includes("deposit") && /balance|available/.test(lineText)) {
      headerY = headerY == null ? word.y : Math.max(headerY, word.y);
    }
  }
  const tableTop = headerY == null ? Infinity : headerY - 2;

  // --- table bottom: the first summary / footer line printed below it ---
  let tableBottom = 45;
  const sorted = [...items].sort((a, b) => b.y - a.y);
  const lineGroups = [];
  for (const item of sorted) {
    const group = lineGroups[lineGroups.length - 1];
    if (group && Math.abs(group.y - item.y) <= 3) group.items.push(item);
    else lineGroups.push({ y: item.y, items: [item] });
  }
  const footer = lineGroups.find(
    (group) =>
      group.y < tableTop &&
      TABLE_FOOTER.test(group.items.map((item) => item.t).join(" "))
  );
  if (footer) tableBottom = Math.max(tableBottom, footer.y);

  const starts = items
    .filter(
      (item) =>
        item.x < 75 &&
        /^\d{1,4}$/.test(item.t) &&
        item.y <= tableTop &&
        item.y > tableBottom
    )
    .sort((a, b) => b.y - a.y);

  const rows = [];
  let lastSerial = null;

  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const next = starts[index + 1];
    const serial = Number(start.t);
    if (lastSerial != null && serial <= lastSerial) continue; // stray number

    const rowItems = items.filter(
      (item) =>
        item.y <= start.y + 2 &&
        (next ? item.y > next.y + 2 : item.y > tableBottom)
    );

    const inColumn = (min, max) =>
      rowItems
        .filter((item) => item.x >= min && item.x < max)
        .sort((a, b) => b.y - a.y || a.x - b.x);

    const dateText = inColumn(145, 225).map((item) => item.t).join(" ");
    const date = parseDateAtStart(dateText);
    if (!date) continue;

    const description = normaliseTxnType(inColumn(285, 355).map((item) => item.t).join(" "));
    const withdrawal = inColumn(355, 420)
      .map((item) => parseMoney(item.t))
      .find((value) => value != null && value > 0);
    const deposit = inColumn(420, 490)
      .map((item) => parseMoney(item.t))
      .find((value) => value != null && value > 0);
    const balance = inColumn(490, 570)
      .map((item) => parseMoney(item.t))
      .find((value) => value != null);

    const amount = withdrawal ?? deposit;
    if (amount == null || balance == null) continue;

    rows.push({
      date,
      narr: description || "Bank transaction",
      party: extractParty(description),
      type: withdrawal != null ? "Dr" : "Cr",
      amount,
      bal: balance,
      ledger: ledgerFor(description),
      source: `ICICI page ${pageNumber}`,
    });
    lastSerial = serial;
  }

  return rows;
}

function hasIciciColumns(items) {
  const text = items.map((item) => item.t.toLowerCase()).join(" ");
  return (
    text.includes("available") &&
    text.includes("withdrawal") &&
    text.includes("deposit") &&
    items.some((item) => item.x > 480)
  );
}

/*
 * OCR table reader for image-only statements (e.g. the Union Bank PDF).
 *
 * Tesseract returns every word with its bounding box (normalised x against
 * the canvas width, y in canvas pixels). The table is rebuilt from those
 * boxes instead of slicing each row by "date top - 12px ... next date top
 * - 8px", which is what used to cut a transaction's wrapped remarks lines:
 *
 *   1. words are grouped into visual lines, so words inside one line stay
 *      in left-to-right order (sorting by raw y scrambled them);
 *   2. the header band (Date / Remarks / Debit / Credit / Balance) is
 *      located - the word "Date" is often mis-read, so any two header
 *      labels are enough - and the money column edges are derived from it
 *      for this bank's layout (with the old fixed fractions as fallback);
 *   3. a transaction begins at each date in the left-most column. The date
 *      is printed vertically centred against its remarks, so a row spans
 *      from the midpoint of the previous date to the midpoint of the next
 *      date. Every wrapped remarks line inside that span ("REJECT:000573:
 *      AMOUNT IN WORDS" + "AND FIGURES DI") therefore belongs to the same
 *      transaction and is joined into one complete narration.
 */
const OCR_HEADER_START = new Set([
  "date", "remarks", "remark", "narration", "particulars", "particular",
  "description", "debit", "credit", "withdrawal", "withdrawals", "deposit",
  "deposits", "balance",
]);
const OCR_HEADER_MORE = new Set([
  "amount", "amounts", "amt", "id", "ids", "txn", "transaction",
  "transactions", "chq", "cheque", "refno", "inr", "rs",
]);
const OCR_COLUMNS = { remarks: 0.25, debit: 0.57, credit: 0.7, balance: 0.83 };

const ocrLabel = (text) =>
  String(text || "").toLowerCase().replace(/[^a-z]/g, "");

// Flatten Tesseract's output into word boxes (handles the v5 data.words
// list and the nested data.blocks -> paragraphs -> lines -> words tree).
function ocrWords(result, canvasWidth) {
  const boxes = [];
  const add = (word) => {
    if (!word || !word.bbox || !word.text || !word.text.trim()) return;
    const text = word.text.trim();
    const confidence = typeof word.confidence === "number" ? word.confidence : 100;
    if (!/[A-Za-z0-9]/.test(text)) return; // column rules "|", bullets "©"
    if (!/\d/.test(text)) {
      if (confidence < 25 && text.length <= 2) return; // OCR dust: "rn", "i"
      if (confidence < 10 && text.length <= 5) return; // "cond", "aE"
      if (text.length === 1 && confidence < 80) return; // column rule read as "I"
    }
    boxes.push({
      t: text,
      x0: word.bbox.x0 / canvasWidth,
      x1: word.bbox.x1 / canvasWidth,
      xc: (word.bbox.x0 + word.bbox.x1) / 2 / canvasWidth,
      y0: word.bbox.y0,
      y1: word.bbox.y1,
      yc: (word.bbox.y0 + word.bbox.y1) / 2,
      conf: confidence,
      line: 0,
    });
  };

  const data = result.data || {};
  if (Array.isArray(data.words) && data.words.length) {
    data.words.forEach(add);
  } else {
    for (const block of data.blocks || []) {
      for (const paragraph of block.paragraphs || []) {
        for (const line of paragraph.lines || []) {
          (line.words || []).forEach(add);
        }
      }
    }
  }
  return boxes;
}

// Group word boxes into visual text lines (top to bottom, left to right).
function ocrLines(boxes) {
  const sorted = [...boxes].sort((a, b) => a.yc - b.yc || a.x0 - b.x0);
  const heights = sorted.map((box) => box.y1 - box.y0).sort((a, b) => a - b);
  const median = heights.length ? heights[Math.floor(heights.length / 2)] : 12;
  const tolerance = Math.max(6, median * 0.6);

  const lines = [];
  for (const box of sorted) {
    const line = lines[lines.length - 1];
    // Compare against the line's first word (not a running mean) so a line
    // cannot creep downwards and swallow the wrapped line below it.
    if (line && Math.abs(box.yc - line.anchor) <= tolerance) {
      line.boxes.push(box);
      line.yc = line.boxes.reduce((sum, item) => sum + item.yc, 0) / line.boxes.length;
    } else {
      lines.push({ anchor: box.yc, yc: box.yc, boxes: [box] });
    }
  }
  lines.forEach((line, index) => {
    line.boxes.forEach((box) => {
      box.line = index;
    });
  });
  return lines;
}

// The header band is the first run of consecutive lines carrying header
// labels ("Remarks", "Debit", "Credit", "Balance", ... and their wrapped
// second lines such as "Amount(₹)"). Returns null when none is found.
// Typical distance between two printed lines (canvas pixels) - used to bound
// the first row when the page has no readable table header.
function ocrLinePitch(lines) {
  const gaps = [];
  for (let index = 1; index < lines.length; index += 1) {
    gaps.push(lines[index].yc - lines[index - 1].yc);
  }
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[Math.floor(gaps.length / 2)] : 16;
}

// The table header is the run of consecutive lines carrying the column
// captions. A real transaction table always has at least two money columns
// (Debit / Credit / Withdrawal / Deposit / Balance). The account-details
// block printed above the table ("Cash Credit Account", "Statement Date",
// "Customer/CIF ID", "IFSC" ...) never does - so it is no longer taken for
// the header, and nothing printed above the header can reach the first row.
function ocrHeaderBand(lines) {
  const moneyLabels = ["debit", "credit", "balance", "withdrawal", "withdrawals", "deposit", "deposits"];
  const runs = [];
  let current = null;

  lines.forEach((line, index) => {
    const labels = new Set();
    let headerish = false;
    line.boxes.forEach((box) => {
      const label = ocrLabel(box.t);
      if (OCR_HEADER_START.has(label)) {
        labels.add(label);
        headerish = true;
      } else if (OCR_HEADER_MORE.has(label)) {
        headerish = true;
      }
    });
    if (!headerish) {
      if (current) runs.push(current);
      current = null;
      return;
    }
    if (!current) current = { start: index, end: index, labels: new Set() };
    current.end = index;
    labels.forEach((label) => current.labels.add(label));
  });
  if (current) runs.push(current);

  const band = runs.find(
    (run) => moneyLabels.filter((label) => run.labels.has(label)).length >= 2
  );
  if (!band) return null;

  const bandLines = lines.slice(band.start, band.end + 1);
  return {
    start: band.start,
    end: band.end,
    boxes: bandLines.flatMap((line) => line.boxes),
    bottom: Math.max(...bandLines.flatMap((line) => line.boxes.map((box) => box.y1))),
  };
}

// Money column edges for this statement, taken from where the bank prints
// its Debit / Credit / Balance headers (so a layout with different column
// widths still lines up). Any edge that cannot be read keeps the default.
function ocrColumnBounds(headerBoxes) {
  const anchors = { debit: [], credit: [], balance: [] };
  const amountBoxes = [];

  for (const box of headerBoxes) {
    const label = ocrLabel(box.t);
    if (/^(debit|withdrawal)/.test(label)) anchors.debit.push(box);
    else if (/^(credit|deposit)/.test(label)) anchors.credit.push(box);
    else if (/^balance/.test(label)) anchors.balance.push(box);
    else if (/^(amount|amt|rs|inr)/.test(label)) amountBoxes.push(box);
  }

  // "Amount(₹)" sits under Debit or Credit - attach it to the nearer one.
  for (const box of amountBoxes) {
    const debitX = anchors.debit.length ? anchors.debit[0].xc : -1;
    const creditX = anchors.credit.length ? anchors.credit[0].xc : 2;
    const target = Math.abs(box.xc - debitX) <= Math.abs(box.xc - creditX) ? "debit" : "credit";
    if (anchors[target].length) anchors[target].push(box);
  }

  const leftEdge = (name) =>
    anchors[name].length ? Math.min(...anchors[name].map((box) => box.x0)) : null;

  const bounds = { ...OCR_COLUMNS };
  const debit = leftEdge("debit");
  const credit = leftEdge("credit");
  const balance = leftEdge("balance");

  if (debit != null && debit > bounds.remarks + 0.05 && debit < 0.95) bounds.debit = debit - 0.01;
  if (credit != null && credit > bounds.debit + 0.05 && credit < 0.97) bounds.credit = credit - 0.01;
  if (balance != null && balance > bounds.credit + 0.05 && balance < 0.99) bounds.balance = balance - 0.01;
  return bounds;
}

// Each date printed in the left-most column starts a new transaction. Only
// lines between the table header and the first footer line are scanned.
function ocrDateAnchors(lines, firstLine, lastLine, bounds) {
  const anchors = [];
  for (let index = firstLine; index < lastLine; index += 1) {
    const left = lines[index].boxes
      .filter((box) => box.xc < bounds.remarks)
      .sort((a, b) => a.x0 - b.x0);
    if (!left.length || left[0].x0 > 0.12) continue; // date is the first column
    // The date must BEGIN the line. "Statement Date   25-12-2026",
    // "Statement Period  13-12-2026 to 25-12-2026", "Name", "Address",
    // "Customer/CIF ID", "Account Number", "IFSC" ... are the account-details
    // block printed above the table, not transactions, and are skipped here.
    const head = left.slice(0, 3).map((box) => box.t).join(" ");
    const date = parseDateAtStart(head) || ocrCompactDate(left[0].t);
    if (!date) continue;
    if (anchors.length && anchors[anchors.length - 1].line === index) continue;
    anchors.push({ date, line: index, yc: left[0].yc });
  }
  return anchors;
}

// OCR sometimes loses the separators of a date ("17122005)" for 17-12-2026).
// Still treat the token as a row start date so the row is not merged into
// the previous transaction.
function ocrCompactDate(token) {
  const match = String(token || "").match(/^(\d{2})(\d{2})(\d{4})/);
  if (!match) return null;
  const [, day, month, year] = match;
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return null;
  return `${year}-${month}-${day}`;
}

function ocrColumnBoxes(rowBoxes, min, max) {
  return rowBoxes
    .filter((box) => box.xc >= min && box.xc < max)
    .sort((a, b) => a.line - b.line || a.x0 - b.x0);
}

// A token counts as money only when it carries paise ("534928.00(Cr)", also
// the OCR-mangled "295.0007)") or a Dr/Cr marker ("079(Cr)"). Bare integers
// are NOT accepted as a transaction amount - account numbers, CIF IDs, pin
// codes or the date in "Statement Date 25-12-2026" from the account-details
// block above the table must not turn into fake transactions.
function ocrMoney(boxes) {
  // OCR sometimes splits a balance in two: "5200842" + "27(Cr)" means
  // 5200842.27 - re-join such pairs before reading the value.
  const raw = boxes.map((box) => String(box.t).replace(/[₹,\s]/g, ""));
  const tokens = [];
  for (let i = 0; i < raw.length; i += 1) {
    const next = raw[i + 1] || "";
    if (/^\d+$/.test(raw[i]) && /^\d{2}(?:[A-Za-z]{2})?$/.test(next.replace(/[()]/g, ""))) {
      tokens.push(`${raw[i]}.${next}`);
      i += 1;
    } else {
      tokens.push(raw[i]);
    }
  }

  const parsed = tokens
    .map((text) => {
      const match = text.match(/\d+(?:\.\d{2})?/);
      if (!match) return null;
      const value = Number(match[0]);
      if (!Number.isFinite(value)) return null;
      const strong =
        /\.\d{2}/.test(match[0]) ||
        /(?:dr|cr)\)?$/i.test(text.replace(/[^A-Za-z)]/g, ""));
      return { value, strong };
    })
    .filter(Boolean);

  const strong = parsed.find((item) => item.strong);
  return strong || (parsed.length ? parsed[0] : null);
}

// The transaction table ends at the first summary / footer line below the
// header band ("Closing Balance", "Statement Summary", "Total Debits",
// "Generated on", "Page 1 of 2", ...). Nothing below it is read as a row,
// even when that line carries a date and amounts.
function ocrTableEnd(lines, fromLine) {
  for (let index = fromLine; index < lines.length; index += 1) {
    const text = lines[index].boxes
      .slice()
      .sort((a, b) => a.x0 - b.x0)
      .map((box) => box.t)
      .join(" ");
    if (TABLE_FOOTER.test(text)) return index;
  }
  return lines.length;
}

function parseOcrTable(words, pageNumber) {
  const lines = ocrLines(words);
  if (!lines.length) return [];

  const band = ocrHeaderBand(lines);
  const bounds = ocrColumnBounds(band ? band.boxes : []);
  let firstBodyLine = band ? band.end + 1 : 0;

  if (!band) {
    // No readable table header. Skip any column-caption line ("Remarks",
    // "Narration", "Description" ...) so its words never become narration;
    // the first row is below bounded by the line pitch, never by the top of
    // the page (the account-details block lives there).
    const caption = lines.findIndex((line) =>
      line.boxes.some((box) =>
        /^(remarks?|narration|particulars?|description)$/i.test(ocrLabel(box.t))
      )
    );
    if (caption >= 0) firstBodyLine = caption + 1;
  }

  // Nothing below the first summary / footer line belongs to the table.
  const lastBodyLine = ocrTableEnd(lines, firstBodyLine);
  const anchors = ocrDateAnchors(lines, firstBodyLine, lastBodyLine, bounds);
  if (!anchors.length) return [];
  const linePitch = ocrLinePitch(lines);

  const rows = [];
  for (let index = 0; index < anchors.length; index += 1) {
    const start = anchors[index];
    const previous = anchors[index - 1];
    const next = anchors[index + 1];

    // A date is vertically centred against its (possibly multi-line) remarks,
    // so the row runs from the midpoint with the previous date to the
    // midpoint with the next one - never "start.y0 - 12 ... next.y0 - 8".
    // The first row starts right under the header band. Without a header it
    // may only reach one printed line above its date - never the page top.
    const top = previous
      ? (previous.yc + start.yc) / 2
      : band
        ? band.bottom
        : start.yc - linePitch * 1.2;
    const bottom = next ? (start.yc + next.yc) / 2 : Infinity;
    const rowBoxes = words.filter(
      (box) =>
        box.line >= firstBodyLine &&
        box.line < lastBodyLine &&
        box.yc >= top &&
        box.yc < bottom
    );

    const remarks = normaliseTxnType(
      ocrColumnBoxes(rowBoxes, bounds.remarks, bounds.debit)
        .map((box) => box.t)
        .join(" ")
    );
    const debitHit = ocrMoney(ocrColumnBoxes(rowBoxes, bounds.debit, bounds.credit));
    const creditHit = ocrMoney(ocrColumnBoxes(rowBoxes, bounds.credit, bounds.balance));
    const balanceHit = ocrMoney(ocrColumnBoxes(rowBoxes, bounds.balance, 1.01));
    // A transaction amount must be a strong money token; the balance may be
    // a loose number.
    const debit = debitHit && debitHit.strong ? debitHit.value : null;
    const credit = creditHit && creditHit.strong ? creditHit.value : null;
    const balance = balanceHit ? balanceHit.value : null;

    const amount = debit ?? credit;
    if (amount == null) continue;
    // A page without a readable table header is only accepted when the row is
    // complete (amount + balance), so stray date/amount lines cannot slip in.
    if (!band && balance == null) continue;

    rows.push({
      date: start.date,
      narr: remarks || "Bank transaction",
      party: extractParty(remarks),
      type: debit != null ? "Dr" : "Cr",
      amount,
      bal: balance,
      ledger: ledgerFor(remarks),
      source: `Union Bank page ${pageNumber}`,
    });
  }

  return rows;
}

async function readOcrPage(pdfPage, pageNumber, onProgress) {
  const scale = 2.2;
  const viewport = pdfPage.getViewport({ scale });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  await pdfPage.render({ canvasContext: context, viewport }).promise;

  const result = await window.Tesseract.recognize(canvas, "eng", {
    logger: (info) => {
      if (info.status === "recognizing text" && onProgress) {
        onProgress(Math.round((info.progress || 0) * 100));
      }
    },
  });

  const rows = parseOcrTable(ocrWords(result, canvas.width), pageNumber);

  canvas.width = 1;
  canvas.height = 1;
  return rows;
}

async function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") return resolve();
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = reject;
    document.body.appendChild(script);
  });
}

async function extractStatement(file, password, onStatus) {
  const pdfjsLib = window.pdfjsLib;
  const pdf = await pdfjsLib.getDocument({
    data: await file.arrayBuffer(),
    password,
    isEvalSupported: false,
  }).promise;

  const firstPage = await pdf.getPage(1);
  const firstContent = await firstPage.getTextContent();
  const firstItems = getPdfTextItems(firstContent);
  const icici = hasIciciColumns(firstItems);

  if (icici) {
    const allRows = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      onStatus(`Reading ICICI statement: page ${pageNo} of ${pdf.numPages}`);
      const page = await pdf.getPage(pageNo);
      const content = pageNo === 1 ? firstContent : await page.getTextContent();
      allRows.push(...parseIciciPage(getPdfTextItems(content), pageNo));
    }
    return allRows;
  }

  // A statement with no extractable text is treated as a scanned PDF.
  await loadScript(
    "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"
  );
  if (!window.Tesseract) {
    throw new Error("OCR library did not load. Check your internet connection.");
  }

  const allRows = [];
  for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
    onStatus(`OCR reading page ${pageNo} of ${pdf.numPages}...`);
    const page = await pdf.getPage(pageNo);
    const rows = await readOcrPage(page, pageNo);
    allRows.push(...rows);
  }
  return allRows;
}

const esc = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  })[char]);

function saveFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Bankstatementconv() {
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState("");
  const [bank, setBank] = useState("Bank Account");
  const [data, setData] = useState([]);
  const [message, setMessage] = useState("Choose a PDF to begin.");
  const [loading, setLoading] = useState(false);
  const [converted, setConverted] = useState(false);
  const [librariesReady, setLibrariesReady] = useState(false);
  const fileInputRef = useRef(null);

  const resetAll = () => {
    setFile(null);
    setPassword("");
    setData([]);
    setConverted(false);
    setLoading(false);
    setMessage("Choose a PDF to begin.");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"),
      loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"),
    ])
      .then(() => {
        if (!active) return;
        window.pdfjsLib.GlobalWorkerOptions.workerSrc =
          "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        setLibrariesReady(true);
      })
      .catch(() => {
        if (active) setMessage("Could not load PDF/Excel libraries. Check your internet connection.");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!converted) return;
    document.querySelectorAll(".statement-narration").forEach((el) => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    });
  }, [data, converted]);

  const updateRow = (index, key, value) => {
    setData((previous) =>
      previous.map((row, i) =>
        i === index
          ? { ...row, [key]: value, ...(key === "type" ? { check: false } : {}) }
          : row
      )
    );
  };

  const convertStatement = async () => {
    if (!file) {
      setMessage("Choose a PDF first.");
      return;
    }
    if (!librariesReady) {
      setMessage("Please wait. Loading converter libraries...");
      return;
    }

    setLoading(true);
    setConverted(false);
    setData([]);
    setMessage("Reading statement...");

    try {
      const transactions = await extractStatement(file, password, setMessage);
      if (!transactions.length) {
        setMessage(
          "No transactions could be read. This PDF may use an unsupported layout or the OCR could not identify its table. Please check the PDF is clear and not password protected."
        );
        return;
      }

      setData(transactions);
      setConverted(true);
      setMessage(
        `Read ${transactions.length} transactions. Please verify the entries and debit/credit totals against your original statement before importing into Tally.`
      );
    } catch (error) {
      setMessage(
        error.name === "PasswordException"
          ? "Enter the correct PDF password and try again."
          : `Could not read this file: ${error.message || "Unknown error"}`
      );
    } finally {
      setLoading(false);
    }
  };

  const total = (type) =>
    data
      .filter((row) => row.type === type)
      .reduce((sum, row) => sum + row.amount, 0)
      .toFixed(2);

  const tallyXML = () => {
    const entry = (name, debit, amount) =>
      `<ALLLEDGERENTRIES.LIST>
        <LEDGERNAME>${esc(name)}</LEDGERNAME>
        <ISDEEMEDPOSITIVE>${debit ? "Yes" : "No"}</ISDEEMEDPOSITIVE>
        <AMOUNT>${debit ? "-" : ""}${amount}</AMOUNT>
      </ALLLEDGERENTRIES.LIST>`;

    const vouchers = data
      .map((row) => {
        const payment = row.type === "Dr";
        const type = payment ? "Payment" : "Receipt";
        const amount = row.amount.toFixed(2);
        const legs = payment
          ? entry(row.ledger, true, amount) + entry(bank, false, amount)
          : entry(bank, true, amount) + entry(row.ledger, false, amount);

        return `<TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="${type}" ACTION="Create">
            <DATE>${row.date.replace(/-/g, "")}</DATE>
            <VOUCHERTYPENAME>${type}</VOUCHERTYPENAME>
            <NARRATION>${esc(row.narr)}</NARRATION>
            ${legs}
          </VOUCHER>
        </TALLYMESSAGE>`;
      })
      .join("\n");

    return `<ENVELOPE>
      <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
      <BODY><IMPORTDATA>
        <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
        <REQUESTDATA>${vouchers}</REQUESTDATA>
      </IMPORTDATA></BODY>
    </ENVELOPE>`;
  };

  const download = (kind) => {
    if (!data.length) return;
    if (kind === "xml") {
      saveFile(tallyXML(), "tally.xml", "application/xml");
      return;
    }

    const safe = (value) =>
      /^[=+\-@]/.test(String(value)) ? `'${value}` : value;
    const sheet = window.XLSX.utils.json_to_sheet(
      data.map((row) => ({
        Date: formatDisplayDate(row.date),
        Narration: safe(row.narr),
        "Vendor / Customer": safe(row.party || ""),
        Type: row.type,
        "Debit Amount": row.type === "Dr" ? row.amount : "",
        "Credit Amount": row.type === "Cr" ? row.amount : "",
        Balance: row.bal,
        Ledger: safe(row.ledger),
      }))
    );

    if (kind === "csv") {
      saveFile(
        "\ufeff" + window.XLSX.utils.sheet_to_csv(sheet),
        "statement.csv",
        "text/csv;charset=utf-8"
      );
      return;
    }

    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, "Statement");
    window.XLSX.writeFile(workbook, "statement.xlsx");
  };

  return (
    <div className="statement-page">
      <style>{`
        .statement-page{min-height:100vh;padding:30px 16px;background:transparent;color:#ffffff;font-family:system-ui,sans-serif}
        .statement-container{max-width:1100px;margin:auto}
        .statement-page h1{font-size:30px;margin:0;font-weight:800;color:#ffffff}
        .statement-description{color:#e8edf5;margin-bottom:24px}
        .statement-box{background:transparent;border:1px solid rgba(255,255,255,.4);border-radius:10px;padding:18px;margin:16px 0;display:flex;flex-wrap:wrap;gap:14px;align-items:end}
        .statement-box label{display:grid;gap:6px;flex:1;min-width:190px;font-size:14px;font-weight:700;color:#ffffff}
        .statement-page input,.statement-page select,.statement-page textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid rgba(255,255,255,.45);border-radius:6px;background:transparent;color:#ffffff;font:inherit}
        .statement-page select option{color:#14213d;background:#ffffff}
        .statement-page button{padding:10px 16px;border:0;border-radius:6px;background:#1d5bd6;color:#ffffff;font:inherit;cursor:pointer;font-weight:600}
        .statement-page button:disabled{opacity:.5;cursor:not-allowed}
        .statement-status{padding:12px 15px;background:transparent;border:1px solid rgba(255,255,255,.4);border-radius:7px;color:#ffffff}
        .statement-summary{margin:18px 0;font-weight:700;color:#ffffff}
        .statement-table-wrap{overflow-x:auto;background:transparent;border:1px solid rgba(255,255,255,.4);border-radius:9px;max-width:100%}
        .statement-table{width:auto;max-width:100%;border-collapse:collapse;color:#ffffff}
        .statement-table th,.statement-table td{padding:10px 12px;border:1px solid rgba(255,255,255,.4);text-align:left;color:#ffffff}
        .statement-table th{background:transparent;font-size:13px;font-weight:700;color:#ffffff}
        .statement-table td.narration-cell{min-width:220px;max-width:420px}
        .statement-narration{width:100%;resize:none;overflow:hidden;white-space:pre-wrap;word-break:break-word;line-height:1.4;font:inherit}
        .statement-table td input,.statement-table td select,.statement-table td textarea{border-color:transparent;background:transparent;color:#ffffff}
        .statement-table td input:focus,.statement-table td select:focus,.statement-table td textarea:focus{border-color:#ffffff;outline:none}
        .statement-number{text-align:right!important;font-variant-numeric:tabular-nums;color:#ffffff}
        .statement-debit{color:#ff9d94}.statement-credit{color:#7ce8a4}
        .statement-actions{display:flex;flex-wrap:wrap;gap:10px}
        @media(max-width:600px){.statement-page{padding:20px 10px}.statement-box{padding:13px}.statement-page h1{font-size:25px}}
      `}</style>

      <main className="statement-container">
        <h1>StatementFlow</h1>
        <p className="statement-description">
          Convert bank statement PDFs into Tally XML, Excel or CSV. Files are processed in this browser.
        </p>

        <div className="statement-box">
          <label>
            Statement PDF
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                setConverted(false);
                setData([]);
                setMessage("PDF selected. Click Convert statement.");
              }}
            />
          </label>
          <label>
            PDF password (if any)
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <button onClick={convertStatement} disabled={loading || !librariesReady}>
            {loading ? "Converting..." : "Convert statement"}
          </button>
          {converted && (
            <button onClick={resetAll} disabled={loading}>
              Refresh
            </button>
          )}
        </div>

        <p className="statement-status" role="status">{message}</p>

        {converted && (
          <>
            <div className="statement-box">
              <label>
                Bank ledger name in Tally
                <input value={bank} onChange={(event) => setBank(event.target.value)} />
              </label>
              <div className="statement-actions">
                <button onClick={() => download("xml")}>Download Tally XML</button>
                <button onClick={() => download("xlsx")}>Download Excel</button>
                <button onClick={() => download("csv")}>Download CSV</button>
              </div>
            </div>

            <p className="statement-summary">
              {data.length} entries. Debits ₹{total("Dr")}, credits ₹{total("Cr")}.
            </p>

            <div className="statement-table-wrap">
              <table className="statement-table">
                <thead>
                  <tr>
                    <th>Date</th><th>Narration</th><th>Vendor / Customer</th><th>Type</th>
                    <th className="statement-number">Debit Amount</th>
                    <th className="statement-number">Credit Amount</th>
                    <th className="statement-number">Balance</th><th>Ledger</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((row, index) => (
                    <tr key={`${row.date}-${index}`}>
                      <td>{formatDisplayDate(row.date)}</td>
                      <td className="narration-cell">
                        <textarea
                          className="statement-narration"
                          rows={1}
                          aria-label="Narration"
                          value={row.narr}
                          onChange={(event) => updateRow(index, "narr", event.target.value)}
                          onInput={(event) => {
                            const el = event.target;
                            el.style.height = "auto";
                            el.style.height = `${el.scrollHeight}px`;
                          }}
                        />
                      </td>
                      <td>
                        <input
                          aria-label="Vendor / Customer"
                          placeholder="Name"
                          value={row.party || ""}
                          onChange={(event) => updateRow(index, "party", event.target.value)}
                        />
                      </td>
                      <td>
                        <select
                          aria-label="Type"
                          value={row.type}
                          className={row.type === "Dr" ? "statement-debit" : "statement-credit"}
                          onChange={(event) => updateRow(index, "type", event.target.value)}
                        >
                          <option value="Dr">Dr</option>
                          <option value="Cr">Cr</option>
                        </select>
                      </td>
                      <td className="statement-number">
                        {row.type === "Dr" ? row.amount.toFixed(2) : ""}
                      </td>
                      <td className="statement-number">
                        {row.type === "Cr" ? row.amount.toFixed(2) : ""}
                      </td>
                      <td className="statement-number">{row.bal == null ? "" : row.bal.toFixed(2)}</td>
                      <td>
                        <input
                          aria-label="Ledger"
                          value={row.ledger}
                          onChange={(event) => updateRow(index, "ledger", event.target.value)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
