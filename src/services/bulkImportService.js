import path from "node:path";
import { promises as fs } from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import { analyzeReportFile } from "./reportAnalysisService.js";
import { observationsFromReport } from "../store/reportObservations.js";
import { buildReportPublicPath } from "../routes/reports.js";

export function resolveFolderPath(rawPath) {
  if (!rawPath || typeof rawPath !== "string") {
    throw new Error("Folder path is required");
  }
  let p = rawPath.trim();
  if (p.startsWith("~")) {
    p = path.join(os.homedir(), p.slice(1));
  }
  return path.resolve(p);
}

export async function bulkImportFromFolder({
  folderPath,
  userId,
  store,
  measureStore,
  uploadsDir,
  ocrCacheDir
}) {
  const resolvedPath = resolveFolderPath(folderPath);

  let stat;
  try {
    stat = await fs.stat(resolvedPath);
  } catch (_err) {
    const error = new Error(`Folder not found: ${folderPath}`);
    error.status = 400;
    throw error;
  }

  if (!stat.isDirectory()) {
    const error = new Error(`Path is not a directory: ${folderPath}`);
    error.status = 400;
    throw error;
  }

  const entries = await fs.readdir(resolvedPath, { withFileTypes: true });
  const pdfFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".pdf") && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();

  const userDir = path.join(uploadsDir, userId);
  await fs.mkdir(userDir, { recursive: true });

  const userData = await store.getUserData(userId);
  const existingReports = userData?.reports || [];
  const existingHashes = new Set(
    existingReports
      .map((r) => r.contentHash)
      .filter(Boolean)
  );

  const imported = [];
  const skipped = [];
  const unreadable = [];

  for (const filename of pdfFiles) {
    const fullPath = path.join(resolvedPath, filename);
    const fileBuffer = await fs.readFile(fullPath);
    const contentHash = crypto.createHash("sha256").update(fileBuffer).digest("hex");

    if (existingHashes.has(contentHash)) {
      skipped.push({
        file: filename,
        hash: contentHash,
        reason: "duplicate"
      });
      continue;
    }

    const storedName = `${crypto.randomUUID()}.pdf`;
    const destPath = path.join(userDir, storedName);
    await fs.writeFile(destPath, fileBuffer);

    const uploadedAt = new Date().toISOString();
    let analysis = {
      extractedAt: uploadedAt,
      source: "bulk-import",
      metrics: {},
      metricCount: 0,
      parserVersion: "2.0"
    };

    let readFailed = false;
    try {
      analysis = await analyzeReportFile({
        filePath: destPath,
        mimeType: "application/pdf",
        notes: `Bulk imported from ${filename}`,
        originalName: filename,
        uploadedAt,
        liteParseEnabled: false,
        ocrCacheDir
      });
      const hasReadings = (analysis.readingCount || 0) > 0 || (analysis.metricCount || 0) > 0;
      if (!hasReadings || analysis.parseWarning) {
        readFailed = true;
      }
    } catch (err) {
      analysis.parseWarning = err.message;
      readFailed = true;
    }

    const report = {
      id: crypto.randomUUID(),
      originalName: filename,
      storedName,
      mimeType: "application/pdf",
      size: fileBuffer.length,
      contentHash,
      notes: `Bulk imported from ${filename}`,
      uploadedAt,
      path: buildReportPublicPath(userId, storedName),
      analysis
    };

    await store.addReport(userId, report);
    existingHashes.add(contentHash);

    const hasReadings = (analysis.readingCount || 0) > 0 || (analysis.metricCount || 0) > 0;
    if (measureStore && hasReadings) {
      try {
        const { observations, legacy } = observationsFromReport(report);
        measureStore.addObservations(userId, observations, legacy);
      } catch (err) {
        console.warn(`[bulk-import] Could not record observations for ${filename}:`, err.message);
      }
    }

    if (readFailed) {
      unreadable.push({
        file: filename,
        id: report.id,
        reason: analysis.parseWarning || "No lab metrics recognized"
      });
    } else {
      imported.push({
        file: filename,
        id: report.id,
        metricCount: (analysis.readingCount || 0) + (analysis.metricCount || 0)
      });
    }
  }

  return {
    folderPath: resolvedPath,
    totalScanned: pdfFiles.length,
    totalImported: imported.length,
    totalSkipped: skipped.length,
    totalUnreadable: unreadable.length,
    imported,
    skipped,
    unreadable
  };
}
