/**
 * Parameterized SQL query builder.
 * BUG: Directly interpolates filter values, table/column names, and ORDER BY into raw SQL!
 */
export function buildSelectQuery({ table, filters = {}, orderBy, limit = 50 }) {
  const clauses = Object.entries(filters).map(([k, v]) => `${k} = '${v}'`);
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  const order = orderBy ? ` ORDER BY ${orderBy}` : "";
  return {
    sql: `SELECT * FROM ${table}${where}${order} LIMIT ${limit}`,
    params: [],
  };
}
