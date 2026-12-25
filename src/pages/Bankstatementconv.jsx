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
  const text = clean(narration).replace(/@[A-Za-z0-9_.-]+/g, ""); // drop @okhdfc-style handles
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
    if (!looksLikeName(part)) continue;
    const value = clean(part);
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
 * the date and all amounts appear on one text line.
 */
function parseIciciPage(items, pageNumber) {
  const starts = items
    .filter((item) => item.x < 75 && /^\d{1,4}$/.test(item.t))
    .sort((a, b) => b.y - a.y);

  const rows = [];

  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const next = starts[index + 1];
    const rowItems = items.filter(
      (item) =>
        item.y <= start.y + 2 &&
        (next ? item.y > next.y + 2 : item.y > 45)
    );

    const inColumn = (min, max) =>
      rowItems
        .filter((item) => item.x >= min && item.x < max)
        .sort((a, b) => b.y - a.y || a.x - b.x);

    const dateText = inColumn(145, 225).map((item) => item.t).join(" ");
    const date = parseDate(dateText);
    if (!date) continue;

    const description = clean(inColumn(285, 355).map((item) => item.t).join(" "));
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
 * OCR path for image-only statements such as the supplied Union Bank PDF.
 * Coordinates are normalized against page width because the PDF may be
 * rendered at different sizes. Each date starts a new transaction row;
 * wrapped remarks are collected until the next date.
 */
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

  const words = (result.data.words || [])
    .filter((word) => word.text && word.text.trim())
    .map((word) => ({
      t: word.text.trim(),
      x: (word.bbox.x0 + word.bbox.x1) / 2 / canvas.width,
      y: (word.bbox.y0 + word.bbox.y1) / 2,
      y0: word.bbox.y0,
    }));

  // Locate the transaction table header, avoiding statement-period dates.
  const header = words.find(
    (word) => word.x < 0.16 && /^date$/i.test(word.t)
  );
  const tableTop = header ? header.y0 : canvas.height * 0.35;

  const dateWords = words
    .filter(
      (word) =>
        word.x < 0.15 &&
        word.y0 > tableTop &&
        parseDate(word.t)
    )
    .sort((a, b) => a.y0 - b.y0);

  const starts = [];
  for (const word of dateWords) {
    if (!starts.length || Math.abs(word.y0 - starts[starts.length - 1].y0) > 18) {
      starts.push(word);
    }
  }

  const rows = [];
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const next = starts[index + 1];
    const rowWords = words.filter(
      (word) =>
        word.y0 >= start.y0 - 12 &&
        (next ? word.y0 < next.y0 - 8 : word.y0 < canvas.height * 0.91)
    );

    const columnWords = (min, max) =>
      rowWords
        .filter((word) => word.x >= min && word.x < max)
        .sort((a, b) => a.y - b.y || a.x - b.x);

    const date = parseDate(start.t);
    const remarks = clean(columnWords(0.25, 0.57).map((word) => word.t).join(" "));
    const debitText = columnWords(0.57, 0.70).map((word) => word.t).join(" ");
    const creditText = columnWords(0.70, 0.83).map((word) => word.t).join(" ");
    const balanceText = columnWords(0.83, 1.01).map((word) => word.t).join(" ");

    const debit = parseMoney(debitText);
    const credit = parseMoney(creditText);
    const balance = parseMoney(balanceText);
    const amount = debit ?? credit;

    if (!date || amount == null || balance == null) continue;

    rows.push({
      date,
      narr: remarks || "Bank transaction",
      party: extractParty(remarks),
      type: debit != null ? "Dr" : "Cr",
      amount,
      bal: balance,
      ledger: ledgerFor(remarks),
      source: `Union Bank page ${pageNumber}`,
    });
  }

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
                <button onClick={resetAll}>Refresh</button>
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
                      <td className="statement-number">{row.bal.toFixed(2)}</td>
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
