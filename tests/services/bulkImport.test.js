import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createTempDir, startTestServer, setupOwner, login } from "../helpers/testServer.js";
import { buildPdfBuffer } from "../fixtures/syntheticLabReports.js";
import { bulkImportFromFolder, resolveFolderPath } from "../../src/services/bulkImportService.js";
import { createDataStore } from "../../src/store/dataStore.js";

describe("bulk import of past reports", () => {
  let tempDir;
  let reportsFolder;
  let server;

  beforeEach(async () => {
    tempDir = await createTempDir("cheerbud-bulk-import-");
    reportsFolder = path.join(tempDir, "source-reports");
    await fs.mkdir(reportsFolder, { recursive: true });
  });

  afterEach(async () => {
    if (server) await server.stop();
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it("resolves tilde and paths accurately", () => {
    expect(() => resolveFolderPath("")).toThrow("Folder path is required");
    const resolved = resolveFolderPath(reportsFolder);
    expect(path.isAbsolute(resolved)).toBe(true);
  });

  it("imports a folder of mixed reports in one step and running twice adds nothing", async () => {
    const storageDir = path.join(tempDir, "storage");
    const uploadsDir = path.join(storageDir, "uploads");
    await fs.mkdir(uploadsDir, { recursive: true });

    const store = createDataStore({ storageDir, uploadsDir });
    const user = await store.createUser({ name: "Bulk Owner", pinHash: "hash" });

    // Create 2 valid lab reports and 1 text/unreadable PDF
    const validPdf1 = buildPdfBuffer([
      [
        "METABOLIC PANEL",
        "Collection Date: 2026-05-10",
        "Glucose 98 mg/dL 70 - 99",
        "Creatinine 0.9 mg/dL 0.6 - 1.2"
      ]
    ]);
    const validPdf2 = buildPdfBuffer([
      [
        "LIPID PROFILE",
        "Collection Date: 2026-06-15",
        "Total Cholesterol 185 mg/dL < 200",
        "Triglycerides 120 mg/dL < 150"
      ]
    ]);
    const unreadablePdf = buildPdfBuffer([
      [
        "GENERAL INVOICE / RECEIPT",
        "Payment received with thanks.",
        "Amount: $50.00"
      ]
    ]);

    await fs.writeFile(path.join(reportsFolder, "metabolic-2026-05.pdf"), validPdf1);
    await fs.writeFile(path.join(reportsFolder, "lipid-2026-06.pdf"), validPdf2);
    await fs.writeFile(path.join(reportsFolder, "receipt.pdf"), unreadablePdf);

    // Run 1: First import
    const run1 = await bulkImportFromFolder({
      folderPath: reportsFolder,
      userId: user.id,
      store,
      measureStore: store.measures,
      uploadsDir,
      ocrCacheDir: path.join(storageDir, "ocr")
    });

    expect(run1.totalScanned).toBe(3);
    expect(run1.totalImported).toBe(2);
    expect(run1.totalUnreadable).toBe(1);
    expect(run1.totalSkipped).toBe(0);
    expect(run1.unreadable[0].file).toBe("receipt.pdf");

    // Check store state: 3 reports stored (including the unreadable receipt so the user sees it)
    const userData1 = await store.getUserData(user.id);
    expect(userData1.reports.length).toBe(3);

    // Observations recorded in measureStore
    const measures = store.measures.listMeasures(user.id);
    expect(measures.length).toBeGreaterThanOrEqual(2);

    // Run 2: Running twice adds nothing (all skipped by content hash)
    const run2 = await bulkImportFromFolder({
      folderPath: reportsFolder,
      userId: user.id,
      store,
      measureStore: store.measures,
      uploadsDir,
      ocrCacheDir: path.join(storageDir, "ocr")
    });

    expect(run2.totalScanned).toBe(3);
    expect(run2.totalImported).toBe(0);
    expect(run2.totalSkipped).toBe(3);
    expect(run2.totalUnreadable).toBe(0);

    const userData2 = await store.getUserData(user.id);
    expect(userData2.reports.length).toBe(3); // Unchanged

    store.close();
  });

  it("handles non-existent folder with 400 error", async () => {
    const storageDir = path.join(tempDir, "storage");
    const uploadsDir = path.join(storageDir, "uploads");
    await fs.mkdir(uploadsDir, { recursive: true });
    const store = createDataStore({ storageDir, uploadsDir });
    const user = await store.createUser({ name: "Bulk Owner", pinHash: "hash" });

    await expect(
      bulkImportFromFolder({
        folderPath: path.join(tempDir, "does-not-exist"),
        userId: user.id,
        store,
        measureStore: store.measures,
        uploadsDir,
        ocrCacheDir: path.join(storageDir, "ocr")
      })
    ).rejects.toThrow("Folder not found");

    store.close();
  });

  it("bulk imports through the HTTP API endpoint", async () => {
    const storageDir = path.join(tempDir, "server-storage");
    await fs.mkdir(storageDir, { recursive: true });

    server = await startTestServer({ storageDir });
    const owner = await setupOwner(server, { name: "Test Owner", pin: "1234" });
    const sessionId = await login(server, { userId: owner.id, pin: "1234" });

    const samplePdf = buildPdfBuffer([
      [
        "LAB REPORT",
        "Collection Date: 2026-07-01",
        "Glucose 92 mg/dL 70 - 99"
      ]
    ]);
    await fs.writeFile(path.join(reportsFolder, "report-1.pdf"), samplePdf);

    const res = await server.request("/api/reports/bulk-import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": sessionId
      },
      body: JSON.stringify({ folderPath: reportsFolder })
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totalScanned).toBe(1);
    expect(body.totalImported).toBe(1);
    expect(body.totalSkipped).toBe(0);

    // Run again via API -> duplicates skipped
    const res2 = await server.request("/api/reports/bulk-import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": sessionId
      },
      body: JSON.stringify({ folderPath: reportsFolder })
    });

    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.totalImported).toBe(0);
    expect(body2.totalSkipped).toBe(1);
  });
});
