import { randomUUID } from "node:crypto";
import { emptyCriteria, type Criteria } from "@carscope/core";
import type { SavedSearch } from "@carscope/collector";
import { allRows, getRow, type Db, type SqlRow } from "../db/index.ts";
import { readCriteria } from "./criteria-json.ts";

interface SubmissionRow extends SqlRow {
  id: string;
  name: string;
  criteria: string;
}

const COLUMNS = "id, name, criteria";

export class SubmissionRepository {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  list(): SavedSearch[] {
    return allRows<SubmissionRow>(
      this.#db.prepare(`SELECT ${COLUMNS} FROM search_submissions ORDER BY created_at, rowid`),
    ).map(toSubmission);
  }

  count(): number {
    const row = getRow<SqlRow & { n: number }>(this.#db.prepare("SELECT COUNT(*) AS n FROM search_submissions"));
    return row?.n ?? 0;
  }

  add(name: string, criteria: Criteria): SavedSearch {
    const id = randomUUID();
    this.#db.prepare("INSERT INTO search_submissions (id, name, criteria, created_at) VALUES (?,?,?,?)")
      .run(id, name, JSON.stringify(criteria), new Date().toISOString());
    return { id, name, criteria };
  }

  /** Removes and returns in one statement, so two callers cannot both get it. */
  take(id: string): SavedSearch | null {
    const row = getRow<SubmissionRow>(
      this.#db.prepare(`DELETE FROM search_submissions WHERE id = ? RETURNING ${COLUMNS}`),
      id,
    );
    return row === undefined ? null : toSubmission(row);
  }
}

function toSubmission(row: SubmissionRow): SavedSearch {
  return { id: row.id, name: row.name, criteria: readCriteria(row.criteria) ?? emptyCriteria() };
}
