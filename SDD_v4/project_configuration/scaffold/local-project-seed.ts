import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function seedLocalImplementation(
  path: string,
  requirementId: string,
  requirementText: string,
  attempt: number,
): Promise<void> {
  await mkdir(join(path, ".sdd"), { recursive: true });
  const specification = await readFile(join(path, "spec.md"), "utf8").catch(() => "");
  const fixtureContext = `${requirementText}\n${specification}`.toLowerCase();
  if (/formulario/.test(fixtureContext) && /sqlite/.test(fixtureContext)) {
    const example = join(import.meta.dirname, "templates/formulario-sqlite");
    await mkdir(join(path, "tests"), { recursive: true });
    for (const file of ["app.py", "app.js", "index.html", "README.md", "test-results.md"]) {
      await copyFile(join(example, file), join(path, file));
    }
    await copyFile(join(example, "verification", "test_app.py.tpl"), join(path, "tests", "test_app.py"));
    if (path.toLowerCase().includes("fallo")) {
      await writeFile(join(path, "tests", "test_missing_deliverable.py"),
        "from pathlib import Path\nimport unittest\n\n"
        + "class MissingDeliverableTest(unittest.TestCase):\n"
        + "    def test_missing_deliverable(self):\n"
        + "        self.assertTrue(Path('missing.py').is_file())\n");
    }
  }
  if (requirementText.toLowerCase().includes("calculadora")) {
    await mkdir(join(path, "src"), { recursive: true });
    await writeFile(join(path, "package.json"), JSON.stringify({
      name: "sdd-calculadora-local",
      version: "1.0.0",
      private: true,
      type: "module",
      scripts: { test: "node .sdd/calculator.test.mjs" },
    }, null, 2) + "\n");
    await writeFile(join(path, "src", "calculator.mjs"), `export function calculate(operation, left, right) {
  const a = Number(left);
  const b = Number(right);
  const unary = operation === "sqrt" || operation === "sin" || operation === "cos";
  if (!Number.isFinite(a) || (!unary && !Number.isFinite(b))) {
    throw new Error("Operandos numéricos obligatorios");
  }
  switch (operation) {
    case "add": return a + b;
    case "subtract": return a - b;
    case "multiply": return a * b;
    case "divide":
      if (b === 0) throw new Error("División por cero");
      return a / b;
    case "power": return a ** b;
    case "sqrt":
      if (a < 0) throw new Error("Raíz negativa");
      return Math.sqrt(a);
    case "sin": return Math.sin(a);
    case "cos": return Math.cos(a);
    default: throw new Error("Operación no soportada");
  }
}
`);
    await writeFile(join(path, "index.html"), `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Calculadora científica</title></head>
<body><main><h1>Calculadora científica</h1>
<label>Operando A <input id="left" type="number"></label>
<label>Operación <select id="operation">
<option value="add">Suma</option><option value="subtract">Resta</option>
<option value="multiply">Multiplicación</option><option value="divide">División</option>
<option value="power">Potencia</option><option value="sqrt">Raíz</option>
<option value="sin">Seno</option><option value="cos">Coseno</option>
</select></label><label>Operando B <input id="right" type="number"></label>
<button id="calculate">Calcular</button><output id="result"></output></main>
<script type="module" src="./src/app.mjs"></script></body></html>
`);
    await writeFile(join(path, "src", "app.mjs"), `import { calculate } from "./calculator.mjs";
document.querySelector("#calculate").addEventListener("click", () => {
  const result = document.querySelector("#result");
  try {
    result.value = String(calculate(
      document.querySelector("#operation").value,
      document.querySelector("#left").value,
      document.querySelector("#right").value,
    ));
  } catch (error) {
    result.value = error.message;
  }
});
`);
    await writeFile(join(path, ".sdd", "calculator.test.mjs"), `import assert from "node:assert/strict";
import { calculate } from "../src/calculator.mjs";
assert.equal(calculate("add", 2, 3), 5);
assert.equal(calculate("subtract", 7, 2), 5);
assert.equal(calculate("multiply", 4, 3), 12);
assert.equal(calculate("divide", 8, 2), 4);
assert.equal(calculate("power", 2, 3), 8);
assert.equal(calculate("sqrt", 9), 3);
assert.ok(Math.abs(calculate("sin", 0) - 0) < 1e-12);
assert.throws(() => calculate("divide", 1, 0), /División por cero/);
assert.throws(() => calculate("sqrt", -1), /Raíz negativa/);
console.log("# tests 3");
console.log("# pass 3");
console.log("# fail 0");
console.log("# skipped 0");
console.log("Node tests: ran=3, passed=3, failures=0, skipped=0");
`);
  }
  await writeFile(
    join(path, ".sdd", "implementation.md"),
    `# Implementación local\n\nRequirement: ${requirementId}\nAttempt: ${attempt}\n\n${requirementText}\n`,
    "utf8",
  );
}
