/**
 * CLI table formatting utilities
 * Creates aligned, colored tables for terminal output
 */

import chalk from 'chalk';

/**
 * Column definition for table formatting
 */
export interface ColumnDef {
  /** Column header text */
  header: string;
  /** Key to access in row data */
  key: string;
  /** Minimum width (defaults to header length) */
  minWidth?: number;
  /** Maximum width (truncates with ...) */
  maxWidth?: number;
  /** Text alignment */
  align?: 'left' | 'right' | 'center';
  /** Optional formatter function */
  format?: (value: unknown) => string;
  /** Optional color function */
  color?: (value: unknown) => string;
}

/**
 * Truncate string to max length with ellipsis
 */
function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) {
    return str;
  }
  return str.slice(0, maxLength - 1) + '…';
}

/**
 * Pad string to target length with alignment
 */
function padString(str: string, length: number, align: 'left' | 'right' | 'center' = 'left'): string {
  if (str.length >= length) {
    return str;
  }
  const padding = length - str.length;
  switch (align) {
    case 'right':
      return ' '.repeat(padding) + str;
    case 'center': {
      const left = Math.floor(padding / 2);
      const right = padding - left;
      return ' '.repeat(left) + str + ' '.repeat(right);
    }
    default:
      return str + ' '.repeat(padding);
  }
}

/**
 * Format a value as string
 */
function formatValue(value: unknown, formatter?: (value: unknown) => string): string {
  if (formatter) {
    return formatter(value);
  }
  if (value === null || value === undefined) {
    return '-';
  }
  if (value instanceof Date) {
    return value.toLocaleDateString();
  }
  return String(value);
}

/**
 * Calculate column widths based on data
 */
function calculateWidths(columns: ColumnDef[], rows: Record<string, unknown>[]): number[] {
  return columns.map((col) => {
    // Start with header width or minWidth
    let width = Math.max(col.header.length, col.minWidth ?? 0);

    // Check all row values
    for (const row of rows) {
      const value = formatValue(row[col.key], col.format);
      width = Math.max(width, value.length);
    }

    // Apply maxWidth if set
    if (col.maxWidth && width > col.maxWidth) {
      width = col.maxWidth;
    }

    return width;
  });
}

/**
 * Format data as an aligned table
 *
 * @param columns - Column definitions
 * @param rows - Row data
 * @returns Formatted table string
 */
export function formatTable(columns: ColumnDef[], rows: Record<string, unknown>[]): string {
  if (rows.length === 0) {
    return '';
  }

  const widths = calculateWidths(columns, rows);
  const lines: string[] = [];
  const columnGap = '  '; // 2 spaces between columns

  // Header row
  const headerCells = columns.map((col, i) => {
    return chalk.bold(padString(col.header, widths[i], col.align));
  });
  lines.push(headerCells.join(columnGap));

  // Separator
  const separatorCells = widths.map((w) => chalk.gray('─'.repeat(w)));
  lines.push(separatorCells.join(columnGap));

  // Data rows
  for (const row of rows) {
    const cells = columns.map((col, i) => {
      let value = formatValue(row[col.key], col.format);

      // Truncate if needed
      if (col.maxWidth && value.length > col.maxWidth) {
        value = truncate(value, col.maxWidth);
      }

      // Pad to width
      value = padString(value, widths[i], col.align);

      // Apply color if specified
      if (col.color) {
        value = col.color(row[col.key]);
        // Re-pad after coloring (chalk adds hidden chars)
        value = padString(value, widths[i], col.align);
      }

      return value;
    });
    lines.push(cells.join(columnGap));
  }

  return lines.join('\n');
}

/**
 * Format a status value with appropriate color
 */
export function formatStatus(status: string): string {
  switch (status) {
    case 'active':
      return chalk.green(status);
    case 'archived':
      return chalk.gray(status);
    case 'paused':
      return chalk.yellow(status);
    case 'running':
      return chalk.cyan(status);
    case 'pending':
      return chalk.yellow(status);
    case 'success':
    case 'done':
      return chalk.green(status);
    case 'failed':
    case 'error':
      return chalk.red(status);
    case 'cancelled':
      return chalk.gray(status);
    default:
      return status;
  }
}

/**
 * Format a date for display
 */
export function formatDate(value: unknown): string {
  if (!value) {
    return '-';
  }
  const date = new Date(value as string);
  if (isNaN(date.getTime())) {
    return '-';
  }
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Format a relative time (e.g., "2 hours ago")
 */
export function formatRelativeTime(value: unknown): string {
  if (!value) {
    return '-';
  }
  const date = new Date(value as string);
  if (isNaN(date.getTime())) {
    return '-';
  }

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 30) {
    return formatDate(value);
  }
  if (diffDays > 0) {
    return `${diffDays}d ago`;
  }
  if (diffHours > 0) {
    return `${diffHours}h ago`;
  }
  if (diffMins > 0) {
    return `${diffMins}m ago`;
  }
  return 'just now';
}
