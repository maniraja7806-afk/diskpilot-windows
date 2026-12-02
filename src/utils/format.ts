import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export function formatBytes(bytes: number | null | undefined, decimals = 2): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) {
    return "Unavailable";
  }
  if (bytes === 0) return "0 B";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(Math.abs(bytes)) / Math.log(k)), sizes.length - 1);
  const val = bytes / Math.pow(k, i);
  return `${val.toFixed(i === 0 ? 0 : dm)} ${sizes[i]}`;
}

export function formatSpeed(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "Unavailable";
  return `${formatBytes(bps, 1)}/s`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "Unavailable";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatTimestamp(msOrIso: number | string | null | undefined): string {
  if (msOrIso === null || msOrIso === undefined || msOrIso === "") return "Unavailable";
  const d = typeof msOrIso === "number" ? new Date(msOrIso) : new Date(msOrIso);
  if (Number.isNaN(d.getTime())) return "Unavailable";
  return d.toLocaleString();
}

export function formatSignedBytes(delta: number): string {
  const prefix = delta > 0 ? "+" : delta < 0 ? "-" : "";
  return `${prefix}${formatBytes(Math.abs(delta))}`;
}

export function generateCsvContent(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "Unavailable" : String(v);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\r\n");
}

export function generateHtmlReport(
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number | null | undefined)[][],
  summaryPairs: { label: string; value: string }[],
): string {
  const escHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const summaryHtml = summaryPairs
    .map(
      (p) =>
        `<div class="card"><div class="label">${escHtml(p.label)}</div><div class="val">${escHtml(p.value)}</div></div>`,
    )
    .join("");

  const ths = headers.map((h) => `<th>${escHtml(h)}</th>`).join("");
  const trs = rows
    .map(
      (r) =>
        `<tr>${r
          .map((c) => `<td>${escHtml(c === null || c === undefined ? "Unavailable" : String(c))}</td>`)
          .join("")}</tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${escHtml(title)} - DiskPilot Report</title>
<style>
  body { font-family: "Segoe UI", Arial, sans-serif; background: #0b1120; color: #e2e8f0; margin: 32px; }
  h1 { margin: 0 0 6px; color: #60a5fa; }
  .sub { color: #94a3b8; margin-bottom: 24px; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 24px; }
  .card { background: #131c2e; border: 1px solid #26344e; border-radius: 10px; padding: 12px 14px; }
  .label { font-size: 11px; text-transform: uppercase; color: #94a3b8; }
  .val { font-size: 16px; font-weight: 600; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; background: #131c2e; border-radius: 10px; overflow: hidden; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid #1e293b; font-size: 13px; }
  th { background: #1a253b; color: #93c5fd; font-weight: 600; }
</style>
</head>
<body>
  <h1>DiskPilot — ${escHtml(title)}</h1>
  <div class="sub">${escHtml(subtitle)} | Generated ${escHtml(new Date().toLocaleString())}</div>
  <div class="grid">${summaryHtml}</div>
  <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
</body>
</html>`;
}

export function generatePdfBytes(
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number | null | undefined)[][],
  summaryPairs: { label: string; value: string }[],
): Uint8Array {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(18);
  doc.setTextColor(37, 99, 235);
  doc.text(`DiskPilot — ${title}`, 40, 42);

  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`${subtitle} | Generated: ${new Date().toLocaleString()}`, 40, 60);

  let startY = 82;
  if (summaryPairs.length > 0) {
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    summaryPairs.forEach((p, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      doc.text(`${p.label}: ${p.value}`, 40 + col * 255, startY + row * 16);
    });
    startY += Math.ceil(summaryPairs.length / 3) * 16 + 14;
  }

  autoTable(doc, {
    startY,
    head: [headers],
    body: rows.map((r) => r.map((c) => (c === null || c === undefined ? "Unavailable" : String(c)))),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [30, 58, 138] },
  });

  const ab = doc.output("arraybuffer");
  return new Uint8Array(ab);
}
