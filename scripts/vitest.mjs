// Ejecuta Vitest con la letra de unidad en mayúscula.
// En Windows, si la carpeta se abre como "d:\..." (p. ej. desde VS Code), Vitest carga dos
// copias de su runner (una con "d:" y otra con "D:") y todas las suites fallan con
// "Cannot read properties of undefined (reading 'config')".
import { spawnSync } from "node:child_process";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const bin = `${cwd}/node_modules/vitest/vitest.mjs`;
const { status } = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(status ?? 1);
