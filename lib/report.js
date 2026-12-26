// SPDX-License-Identifier: Apache-2.0
import { parseResult } from './arguments.js';
import { redact } from './runner.js';

const CLEAN_STATUSES = new Set(['complete', 'success', 'skipped']);
const KNOWN_TERMINAL_STATES = new Set(['complete', 'skipped', 'partial', 'failed']);

/**
 * Settle an OCR-managed `review` or `scan` execution outcome.
 *
 * Since OCR 1.13.12, partial operational failures exit non-zero while still
 * writing a complete JSON report (findings, warnings, manifest, analysis) to
 * stdout. Preserve that structured report while refusing to disguise a
 * non-zero exit or unknown manifest state as a clean pass.
 */
export function settleManagedReport(operation, outcome, { preview = false } = {}) {
  if (outcome.exitCode === 0) {
    return parseResult(operation, outcome.stdout, { preview });
  }
  if (!preview && outcome.stdout.trim()) {
    let data;
    try {
      data = parseResult(operation, outcome.stdout, { preview: false });
    } catch {
      data = null;
    }
    if (data) {
      const preserved = {
        ...data,
        failed: true,
        exit_code: outcome.exitCode,
        ...(outcome.signal ? { signal: outcome.signal } : {}),
        ...(outcome.stderr ? { stderr: outcome.stderr } : {}),
      };
      // Never allow a non-zero exit to present a top-level clean status.
      if (CLEAN_STATUSES.has(preserved.status)) {
        preserved.upstream_status = preserved.status;
        preserved.status = 'failed';
      }
      return preserved;
    }
  }
  const details = outcome.stderr || redact(outcome.stdout).slice(-4000);
  throw new Error(`OCR failed (exit ${outcome.exitCode}, signal ${outcome.signal || 'none'}): ${details}`);
}

/** Determine the effective outcome of a settled review/scan report. */
export function effectiveReportStatus(report, { preview = false } = {}) {
  if (preview) return 'preview';
  if (report.failed) return 'failed';
  const manifest = report.manifest;
  const terminalState = manifest?.terminal_state;
  const knownManifest = !manifest || (
    manifest.schema_version === 'ocr.run-manifest/v1' &&
    KNOWN_TERMINAL_STATES.has(terminalState)
  );
  if (!knownManifest) return 'unknown';
  return report.review_status || terminalState || report.status || 'unknown';
}

export function isCleanReportStatus(status) {
  return status === 'preview' || CLEAN_STATUSES.has(status);
}

export function renderDelegatePreviewText(data) {
  const lines = [
    `OCR preview (${data.mode}): ${data.reviewable_count ?? data.reviewable_files.length} reviewable / ${data.total_files ?? (data.reviewable_files.length + (data.excluded_files?.length || 0))} total`,
  ];
  const scopeParts = [];
  if (data.from) scopeParts.push(`from=${data.from}`);
  if (data.to) scopeParts.push(`to=${data.to}`);
  if (data.commit) scopeParts.push(`commit=${data.commit}`);
  if (data.merge_base) scopeParts.push(`merge_base=${data.merge_base}`);
  if (scopeParts.length) lines.push(`Scope: ${scopeParts.join(' ')}`);
  if (data.total_insertions !== undefined || data.total_deletions !== undefined) {
    lines.push(`Changes: +${data.total_insertions ?? 0} / -${data.total_deletions ?? 0}`);
  }
  if (data.reviewable_files.length > 0) {
    lines.push('', 'Reviewable files:');
    for (const file of data.reviewable_files) {
      lines.push(`- [${file.status}] ${file.path} (+${file.insertions ?? 0}/-${file.deletions ?? 0})`);
    }
  }
  if (Array.isArray(data.excluded_files) && data.excluded_files.length > 0) {
    lines.push('', 'Excluded files:');
    for (const file of data.excluded_files) {
      lines.push(`- [${file.status}] ${file.path} (${file.exclude_reason || 'excluded'})`);
    }
  }
  return lines.join('\n');
}

export function renderManagedReportText(operation, report, { preview = false } = {}) {
  const label = operation === 'scan' ? 'OCR scan' : 'OCR review';
  if (preview) {
    const entries = report.files || report.entries || [];
    const lines = [`${label} preview: ${report.reviewable_count} file(s) selected`];
    for (const entry of entries) {
      lines.push(entry.will_review ? `- ${entry.path}` : `- ${entry.path} (excluded: ${entry.exclude_reason || 'excluded'})`);
    }
    return lines.join('\n');
  }

  const outcome = effectiveReportStatus(report);
  const lines = [`${label}: ${outcome}`];
  if (report.message) lines.push(report.message);
  if (report.failed && report.exit_code !== undefined) {
    lines.push(`Exit code: ${report.exit_code}${report.signal ? ` (signal ${report.signal})` : ''}`);
  }
  const terminalState = report.manifest?.terminal_state;
  if (terminalState && terminalState !== outcome) lines.push(`Manifest: ${terminalState}`);
  if (report.session_id) lines.push(`Session: ${report.session_id}`);
  const cov = report.manifest?.coverage;
  if (Array.isArray(cov?.selected) && Array.isArray(cov?.completed)) {
    const failedCount = Array.isArray(cov.failed) ? cov.failed.length : 0;
    lines.push(`Coverage: ${cov.completed.length}/${cov.selected.length}${failedCount ? ` (${failedCount} failed)` : ''}`);
  } else if (report.summary?.files_reviewed !== undefined) {
    lines.push(`Files reviewed: ${report.summary.files_reviewed}`);
  }
  const analysisStatus = report.analysis_meta?.execution_status;
  if (analysisStatus) lines.push(`Analysis: ${analysisStatus}`);
  for (const warning of report.warnings || []) {
    lines.push(`Warning: ${warning.message || JSON.stringify(warning)}`);
  }
  const comments = Array.isArray(report.comments) ? report.comments : [];
  if (comments.length > 0) {
    lines.push('', `Findings (${comments.length}):`);
    for (const item of comments) {
      const loc = item.start_line ? `${item.path}:${item.start_line}` : item.path;
      const sev = item.severity ? `[${item.severity}] ` : '';
      lines.push(`- ${loc} ${sev}${item.content}`);
    }
  }
  if (report.analysis) {
    lines.push('', 'Analysis report:', report.analysis);
  }
  if (report.stderr) {
    lines.push('', `Stderr: ${report.stderr}`);
  }
  return lines.join('\n');
}
