// Node's test runner needs file extensions; plugin source uses bundler-style extensionless imports.
import { register } from "node:module";

register("./test-resolve-hooks.mjs", import.meta.url);
