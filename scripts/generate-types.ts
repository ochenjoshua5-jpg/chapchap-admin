/**
 * Generate TypeScript types for the public schema from the *migration-built* database.
 *
 * We never invent columns: run this against a disposable database built from the
 * mobile migrations (001..019) or against a Supabase project you own, then commit
 * the output. It is a small introspector instead of the hosted CLI so it runs with
 * no cloud credentials.
 *
 *   DATABASE_URL=postgresql://... npm run db:types            # write src/lib/database.types.ts
 *   DATABASE_URL=postgresql://... npm run db:types -- --check # fail if out of date
 */
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "pg";

type Column = { table_schema: string; table_name: string; column_name: string; data_type: string; udt_name: string; is_nullable: "YES" | "NO"; column_default: string | null; is_identity: "YES" | "NO"; is_generated: "YES" | "NO"; ordinal_position: number };
type Routine = { routine_name: string; args: string; args_typed: string; returns: string };

const TS: Record<string, string> = {
  uuid: "string", text: "string", varchar: "string", bpchar: "string", citext: "string", name: "string",
  int2: "number", int4: "number", int8: "number", float4: "number", float8: "number", numeric: "number",
  bool: "boolean", timestamptz: "string", timestamp: "string", date: "string", time: "string", timetz: "string",
  json: "Json", jsonb: "Json", bytea: "string", inet: "string", interval: "string",
};

function tsType(column: Column): string {
  if (column.data_type === "ARRAY") {
    const base = column.udt_name.replace(/^_/, "");
    return `${TS[base] ?? "Json"}[]`;
  }
  if (column.data_type === "USER-DEFINED") {
    if (column.udt_name === "vector") return "number[]";
    return "string";
  }
  return TS[column.udt_name] ?? "Json";
}

function objectType(columns: Column[], optional: (c: Column) => boolean): string {
  return columns
    .map((c) => `        ${JSON.stringify(c.column_name)}${optional(c) ? "?" : ""}: ${tsType(c)};`)
    .join("\n");
}

async function main() {
  const url = process.env.DATABASE_URL ?? process.env.SUPABASE_DB_URL;
  if (!url) throw new Error("Set DATABASE_URL to a disposable/migration-built database or your own Supabase project");
  const client = new Client({ connectionString: url, application_name: "chapchap-typegen" });
  await client.connect();
  try {
    const { rows: columns } = await client.query<Column>(
      `select c.table_schema,c.table_name,c.column_name,c.data_type,c.udt_name,c.is_nullable,
              c.column_default,c.is_identity,c.is_generated,c.ordinal_position
         from information_schema.columns c
         join information_schema.tables t using (table_schema,table_name)
        where c.table_schema='public' and t.table_type='BASE TABLE'
        order by c.table_schema,c.table_name,c.ordinal_position`);
    const { rows: views } = await client.query<{ table_name: string }>(
      `select table_name from information_schema.views where table_schema='public' order by table_name`);
    const { rows: viewColumns } = await client.query<Column>(
      `select v.table_name,c.column_name,c.data_type,c.udt_name,c.is_nullable,c.ordinal_position,
              null::text as table_schema,null::text as column_default,'NO' as is_identity,'NO' as is_generated
         from information_schema.views v
         join information_schema.columns c using (table_schema,table_name)
        where v.table_schema='public' order by v.table_name,c.ordinal_position`);
    const { rows: routines } = await client.query<Routine>(
      `select p.proname routine_name,
              pg_get_function_identity_arguments(p.oid) args,
              (select coalesce('{'||string_agg(format('%I',a.argname)||': '||
                 case when a.argtype::regtype::text like '%[]' then
                   (case when btrim(a.argtype::regtype::text,'[]') in ('integer','bigint','smallint','numeric','real','double precision') then 'number' when btrim(a.argtype::regtype::text,'[]')='boolean' then 'boolean' else 'string' end)||'[]'
                 when a.argtype::regtype::text in ('integer','bigint','smallint','numeric','real','double precision') then 'number'
                 when a.argtype::regtype::text='boolean' then 'boolean'
                 when a.argtype::regtype::text in ('json','jsonb') then 'Json'
                 when a.argtype::regtype::text='void' then 'undefined'
                 else 'string' end,'; ')||'}' ,'Record<PropertyKey, never>')
                from unnest(p.proargnames,p.proargtypes::oid[]) as a(argname,argtype)) args_typed,
              case when p.proretset then 'setof ' else '' end ||
              case when t.typname is null then 'void' when t.typnamespace='public'::regnamespace then t.typname
                   else format_type(p.prorettype,null) end returns
         from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         left join pg_type t on t.oid=p.prorettype
        where n.nspname='public' and p.prokind='f' and p.proname like 'chapchap\_%'
        order by p.proname,pg_get_function_identity_arguments(p.oid)`);

    const tables = [...new Set(columns.map((c) => c.table_name))];
    const body = tables
      .map((name) => {
        const cols = columns.filter((c) => c.table_name === name);
        const defaults = (c: Column) => c.is_nullable === "YES" || c.column_default !== null || c.is_identity === "YES" || c.is_generated === "YES";
        return `      ${JSON.stringify(name)}: {\n        Row: {\n${objectType(cols, () => false)}\n        };\n        Insert: {\n${objectType(cols, defaults)}\n        };\n        Update: {\n${objectType(cols, () => true)}\n        };\n      };`;
      })
      .join("\n");
    const viewBody = views
      .map(({ table_name }) => {
        const cols = viewColumns.filter((c) => c.table_name === table_name);
        return `      ${JSON.stringify(table_name)}: {\n        Row: {\n${objectType(cols, () => false)}\n        };\n      };`;
      })
      .join("\n");
    const fns = [...routines
        .reduce((byName, r) => {
          const prev = byName.get(r.routine_name);
          // Overloads share one key here because callers bind arguments by name/position per call.
          if (!prev || r.args.length > prev.args.length) byName.set(r.routine_name, r);
          return byName;
        }, new Map<string, Routine>())
        .values()]
      .map(
        (r) =>
          `      ${JSON.stringify(r.routine_name)}: {\n        Args: ${r.args_typed};\n        Returns: ${
            r.returns.startsWith("setof ") || r.returns.endsWith("[]")
              ? "Json[]"
              : r.returns === "void"
                ? "undefined"
                : (TS[r.returns] ?? "Json")
          };\n      };`,
      )
      .join("\n");

    const out = `// Generated by scripts/generate-types.ts — do not edit by hand.
// Source: public schema of a database built from the mobile migrations (001-019).
// Regenerate: DATABASE_URL=postgresql://... npm run db:types
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
${body}
    };
    Views: {
${viewBody}
    };
    Functions: {
${fns}
    };
    Enums: Record<string, string>;
    CompositeTypes: Record<string, Record<string, unknown>>;
  };
};

type PublicSchema = Database["public"];
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"];
`;

    const target = new URL("../src/lib/database.types.ts", import.meta.url);
    const check = process.argv.includes("--check");
    if (check) {
      const current = await readFile(target, "utf8").catch(() => "");
      if (current !== out) {
        console.error("database.types.ts is stale; rerun npm run db:types");
        process.exitCode = 1;
      } else console.log(`types up to date (${tables.length} tables, ${views.length} views, ${routines.length} functions)`);
    } else {
      await writeFile(target, out);
      console.log(`wrote src/lib/database.types.ts (${tables.length} tables, ${views.length} views, ${routines.length} functions)`);
    }
  } finally {
    await client.end();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
