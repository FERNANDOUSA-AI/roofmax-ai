import { DatabaseSync } from "node:sqlite";

function normalizeArg(value) {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  return value;
}

function normalizeArgs(args) {
  return args.map(normalizeArg);
}

export function makeFakeD1() {
  const db = new DatabaseSync(":memory:");

  function prepare(sql) {
    const statement = {
      _sql: sql,
      _args: [],

      bind(...args) {
        statement._args = normalizeArgs(args);
        return statement;
      },

      async run(...args) {
        const boundArgs =
          args.length > 0 ? normalizeArgs(args) : statement._args;
        const result = db.prepare(sql).run(...boundArgs);
        return {
          success: true,
          meta: {
            changes: Number(result.changes),
            last_row_id: Number(result.lastInsertRowid),
          },
        };
      },

      async all(...args) {
        const boundArgs =
          args.length > 0 ? normalizeArgs(args) : statement._args;
        const rows = db.prepare(sql).all(...boundArgs);
        return {
          results: rows,
          success: true,
          meta: {},
        };
      },

      async first(...args) {
        const boundArgs =
          args.length > 0 ? normalizeArgs(args) : statement._args;
        const row = db.prepare(sql).get(...boundArgs);
        return row ?? null;
      },

      async raw(...args) {
        const boundArgs =
          args.length > 0 ? normalizeArgs(args) : statement._args;
        const rows = db.prepare(sql).all(...boundArgs);
        return rows.map((row) => Object.values(row));
      },
    };

    return statement;
  }

  return {
    prepare,

    async batch(statements) {
      const results = [];
      for (const statement of statements) {
        results.push(await statement.run());
      }
      return results;
    },

    async exec(sql) {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },

    __exec(sql) {
      db.exec(sql);
    },
  };
}