// Copies the generated IDL and its types into the SDK so clients build without Rust.
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("packages/sdk/src/idl", { recursive: true });
copyFileSync("target/idl/dex.json", "packages/sdk/src/idl/dex.json");
copyFileSync("target/types/dex.ts", "packages/sdk/src/idl/dex.ts");
