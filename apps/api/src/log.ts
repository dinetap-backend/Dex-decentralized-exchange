type Fields = Record<string, unknown>;
const write = (level: string, msg: string, fields: Fields = {}) =>
  console.log(
    JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }, (_, v) =>
      v instanceof Error ? { message: v.message, stack: v.stack } : typeof v === "bigint" ? v.toString() : v,
    ),
  );
export const log = {
  info: (msg: string, fields?: Fields) => write("info", msg, fields),
  warn: (msg: string, fields?: Fields) => write("warn", msg, fields),
  error: (msg: string, fields?: Fields) => write("error", msg, fields),
};
