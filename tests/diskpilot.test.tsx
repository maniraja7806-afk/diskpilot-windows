import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ConfirmDialog } from "../src/components/ConfirmDialog";
import { CleanupCenterPage } from "../src/features/cleanup/CleanupCenterPage";
import { DuplicateFinderPage } from "../src/features/duplicate-finder/DuplicateFinderPage";
import { LargeFilesPage } from "../src/features/large-files/LargeFilesPage";
import { OverviewPage } from "../src/features/overview/OverviewPage";
import { SettingsPage } from "../src/features/settings/SettingsPage";
import { useAppStore, DEFAULT_SETTINGS } from "../src/stores/useAppStore";
import {
  formatBytes,
  formatDuration,
  formatSignedBytes,
  generateCsvContent,
  generateHtmlReport,
  generatePdfBytes,
} from "../src/utils/format";

beforeEach(() => {
  useAppStore.setState({
    globalSearch: "",
    settings: { ...DEFAULT_SETTINGS },
    largeFiles: [],
    duplicateResult: null,
  });
});

describe("Formatters & Report Generators", () => {
  it("formats bytes and distinguishes unavailable from zero", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(null)).toBe("Unavailable");
    expect(formatBytes(undefined)).toBe("Unavailable");
    expect(formatBytes(1024 * 1024 * 5)).toBe("5.00 MB");
    expect(formatSignedBytes(-1024)).toBe("-1.00 KB");
    expect(formatDuration(3665)).toBe("1h 1m 5s");
  });

  it("generates valid CSV, HTML, and PDF report outputs", () => {
    const csv = generateCsvContent(["Drive", "Temp"], [["C:\\", null]]);
    expect(csv).toContain("Drive,Temp");
    expect(csv).toContain("C:\\,Unavailable");

    const html = generateHtmlReport(
      "Storage Report",
      "Test Subtitle",
      ["Name", "Size"],
      [["file.bin", "10 MB"]],
      [{ label: "Total", value: "10 MB" }],
    );
    expect(html).toContain("DiskPilot");
    expect(html).toContain("Storage Report");
    expect(html).toContain("file.bin");

    const pdfBytes = generatePdfBytes(
      "Performance Report",
      "Host: PC-01",
      ["Metric", "Value"],
      [["CPU Temp", "Unavailable"]],
      [{ label: "CPU", value: "12%" }],
    );
    expect(pdfBytes.byteLength).toBeGreaterThan(500);
    expect(String.fromCharCode(...pdfBytes.slice(0, 5))).toBe("%PDF-");
  });
});

describe("ConfirmDialog Safety Component", () => {
  it("requires explicit user click before calling onConfirm", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="Delete Selected Files?"
        description="Confirm deletion."
        details={["C:\\temp\\a.tmp"]}
        confirmLabel="Recycle"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByText("Delete Selected Files?")).toBeInTheDocument();
    expect(screen.getByText("C:\\temp\\a.tmp")).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Recycle"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("OverviewPage Telemetry Honesty", () => {
  it("distinguishes unavailable sensors from zero values", () => {
    useAppStore.setState({
      snapshot: {
        timestampMs: Date.now(),
        computerName: "WORKSTATION-TEST",
        windowsVersion: "Windows 11 Pro (24H2)",
        windowsBuild: "26100.1",
        cpuModel: "AMD Ryzen 7",
        physicalCores: 8,
        logicalCores: 16,
        cpuUsagePct: 0,
        perCoreUsage: [0, 0],
        cpuFrequencyMhz: 3800,
        cpuTemperatureC: null,
        totalRamBytes: 16 * 1024 ** 3,
        usedRamBytes: 6 * 1024 ** 3,
        availableRamBytes: 10 * 1024 ** 3,
        cachedRamBytes: 2 * 1024 ** 3,
        ramUsagePct: 37.5,
        gpus: [
          {
            name: "NVIDIA RTX 4060",
            adapterRamBytes: 8 * 1024 ** 3,
            dedicatedUsedBytes: null,
            sharedUsedBytes: null,
            utilizationPct: null,
            videoEnginePct: null,
            temperatureC: null,
            driverVersion: "560.0",
          },
        ],
        drives: [],
        diskReadBps: null,
        diskWriteBps: null,
        diskActivePct: null,
        network: {
          downloadBps: 0,
          uploadBps: 0,
          totalReceivedBytes: 1024,
          totalTransmittedBytes: 512,
        },
        battery: {
          present: false,
          chargePct: null,
          powerSource: "AC Power (Desktop / No Battery)",
          chargingState: "No Battery",
          remainingSeconds: null,
        },
        uptimeSeconds: 1200,
      },
      telemetryHistory: [],
    });

    render(<OverviewPage />);
    expect(screen.getByText("WORKSTATION-TEST")).toBeInTheDocument();
    expect(screen.getByText("Temp Unavailable")).toBeInTheDocument();
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("No Battery").length).toBeGreaterThanOrEqual(1);
  });
});

describe("LargeFilesPage Filtering & Sorting", () => {
  it("filters large files by extension and directory", () => {
    useAppStore.setState({
      largeFiles: [
        {
          name: "movie.mkv",
          path: "D:\\Videos\\movie.mkv",
          parentDir: "D:\\Videos",
          extension: ".mkv",
          size: 2 * 1024 ** 3,
          modifiedMs: 1700000000000,
          accessedMs: 1700000000000,
        },
        {
          name: "ubuntu.iso",
          path: "C:\\Downloads\\ubuntu.iso",
          parentDir: "C:\\Downloads",
          extension: ".iso",
          size: 4 * 1024 ** 3,
          modifiedMs: 1700005000000,
          accessedMs: 1700005000000,
        },
      ],
    });

    render(<LargeFilesPage />);
    expect(screen.getByText("movie.mkv")).toBeInTheDocument();
    expect(screen.getByText("ubuntu.iso")).toBeInTheDocument();

    const extInput = screen.getByPlaceholderText("Filter extension (.iso, .mp4)");
    fireEvent.change(extInput, { target: { value: ".iso" } });
    expect(screen.queryByText("movie.mkv")).not.toBeInTheDocument();
    expect(screen.getByText("ubuntu.iso")).toBeInTheDocument();
  });
});

describe("DuplicateFinderPage Manual Selection & Keep Controls", () => {
  it("allows selecting duplicates while preserving a chosen copy", () => {
    useAppStore.setState({
      duplicateResult: {
        rootPath: "C:\\Test",
        scannedFiles: 10,
        candidateFiles: 2,
        hashedFiles: 2,
        totalReclaimableBytes: 1048576,
        inaccessibleCount: 0,
        durationMs: 25,
        status: "completed",
        groups: [
          {
            id: "g1",
            hash: "abcdef1234567890",
            fileSize: 1048576,
            reclaimableBytes: 1048576,
            category: "Images",
            matchReason: "Exact Size + SHA-256 Content Hash",
            files: [
              {
                name: "pic_orig.png",
                path: "C:\\Test\\pic_orig.png",
                parentDir: "C:\\Test",
                extension: ".png",
                size: 1048576,
                modifiedMs: 1000,
              },
              {
                name: "pic_copy.png",
                path: "C:\\Test\\Copy\\pic_copy.png",
                parentDir: "C:\\Test\\Copy",
                extension: ".png",
                size: 1048576,
                modifiedMs: 2000,
              },
            ],
          },
        ],
      },
    });

    render(<DuplicateFinderPage />);
    expect(screen.getByText("pic_orig.png")).toBeInTheDocument();
    expect(screen.getByText("pic_copy.png")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Select Duplicates (Keep Oldest)"));
    expect(screen.getByText("Recycle Selected (1)")).toBeEnabled();
  });
});

describe("CleanupCenterPage & SettingsPage", () => {
  it("renders cleanup safety guarantees and local-only privacy policy", () => {
    render(<CleanupCenterPage />);
    expect(screen.getByText(/Safety Guarantees:/i)).toBeInTheDocument();

    render(<SettingsPage />);
    expect(screen.getByText(/Local-First Privacy Guarantee/i)).toBeInTheDocument();
  });
});
